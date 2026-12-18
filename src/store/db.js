import { sql, migrationRunner } from '@forge/sql';
import { kvs } from '@forge/kvs';

// The context graph lives in Forge SQL (hosted by Atlassian, no data leaves the platform).
// nodes: one row per person / issue / page / component / label / space
// edges: typed, weighted relationships with the time of the latest activity
const MIGRATIONS = [
  [
    'v001_nodes',
    `CREATE TABLE IF NOT EXISTS nodes (
      id VARCHAR(191) NOT NULL PRIMARY KEY,
      type VARCHAR(32) NOT NULL,
      label VARCHAR(512),
      props JSON,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      KEY idx_nodes_type (type)
    )`,
  ],
  [
    'v002_edges',
    `CREATE TABLE IF NOT EXISTS edges (
      src VARCHAR(191) NOT NULL,
      dst VARCHAR(191) NOT NULL,
      rel VARCHAR(32) NOT NULL,
      weight DOUBLE NOT NULL DEFAULT 1,
      last_at DATETIME NULL,
      props JSON,
      PRIMARY KEY (src, dst, rel),
      KEY idx_edges_dst (dst, rel),
      KEY idx_edges_rel (rel)
    )`,
  ],
  [
    'v003_handovers',
    `CREATE TABLE IF NOT EXISTS handovers (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      person_id VARCHAR(191) NOT NULL,
      reason VARCHAR(32) NOT NULL,
      start_date DATE NULL,
      end_date DATE NULL,
      status VARCHAR(16) NOT NULL,
      plan JSON,
      result JSON,
      created_by VARCHAR(128) NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      KEY idx_handovers_person (person_id)
    )`,
  ],
  [
    'v004_audit',
    `CREATE TABLE IF NOT EXISTS audit_log (
      id BIGINT NOT NULL AUTO_RANDOM PRIMARY KEY,
      handover_id VARCHAR(64) NOT NULL,
      action VARCHAR(32) NOT NULL,
      item_id VARCHAR(191),
      from_id VARCHAR(191),
      to_id VARCHAR(191),
      actor VARCHAR(128) NOT NULL,
      at DATETIME DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audit_handover (handover_id)
    )`,
  ],
];

// Forge SQL requests are metered: only touch the migration runner when the schema changed.
const SCHEMA_KEY = 'schema-version';
export async function runMigrations({ force = false } = {}) {
  if (!force && (await kvs.get(SCHEMA_KEY)) === MIGRATIONS.length) return [];
  const result = await applyMigrations();
  await kvs.set(SCHEMA_KEY, MIGRATIONS.length);
  return result;
}

async function applyMigrations() {
  let runner = migrationRunner;
  for (const [name, ddl] of MIGRATIONS) runner = runner.enqueue(name, ddl);
  await runner.run();
  return migrationRunner.list();
}

const toSqlDate = (iso) => (iso ? new Date(iso).toISOString().slice(0, 19).replace('T', ' ') : null);
const fromRow = (r) => (typeof r === 'string' ? JSON.parse(r) : r);

const CHUNK = 100;
const chunks = (arr, n = CHUNK) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// One multi-row statement per 100 nodes (was one request per node).
export async function upsertNodes(nodes) {
  const unique = [...new Map(nodes.map((n) => [n.id, n])).values()];
  for (const part of chunks(unique)) {
    await sql
      .prepare(
        `INSERT INTO nodes (id, type, label, props) VALUES ${part.map(() => '(?, ?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE type = VALUES(type), label = VALUES(label), props = VALUES(props), updated_at = CURRENT_TIMESTAMP`,
      )
      .bindParams(...part.flatMap((n) => [n.id, n.type, n.label ?? null, JSON.stringify(n.props ?? {})]))
      .execute();
  }
}

// Replace the edges of many items at once: one DELETE per 100 items, one INSERT per 100 edges.
export async function replaceEdgesForMany(items) {
  for (const part of chunks(items)) {
    const ids = part.map((i) => i.itemId);
    const ph = ids.map(() => '?').join(', ');
    await sql.prepare(`DELETE FROM edges WHERE (src LIKE 'person:%' AND dst IN (${ph})) OR src IN (${ph})`).bindParams(...ids, ...ids).execute();
  }
  const edges = items.flatMap((i) => i.edges);
  for (const part of chunks(edges)) {
    await sql
      .prepare(
        `INSERT INTO edges (src, dst, rel, weight, last_at, props) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE weight = weight + VALUES(weight), last_at = GREATEST(COALESCE(last_at, VALUES(last_at)), COALESCE(VALUES(last_at), last_at)), props = VALUES(props)`,
      )
      .bindParams(...part.flatMap((e) => [e.src, e.dst, e.rel, e.weight ?? 1, toSqlDate(e.lastAt), e.props ? JSON.stringify(e.props) : null]))
      .execute();
  }
}

// Sync is idempotent per item: all edges pointing at the item (and its own outgoing tag edges)
// are replaced with the freshly collected set.
export async function replaceEdgesFor(itemId, edges) {
  return replaceEdgesForMany([{ itemId, edges }]);
}

export async function clearDemo() {
  await sql.executeRaw(`DELETE FROM edges WHERE src LIKE '%demo-%' OR dst LIKE '%demo-%' OR src LIKE 'issue:NW-%' OR dst LIKE 'issue:NW-%'`);
  await sql.executeRaw(`DELETE FROM nodes WHERE JSON_EXTRACT(props, '$.demo') = true OR id LIKE '%demo-%' OR id LIKE 'issue:NW-%'`);
}

// Loads the whole graph. Fine for team-sized sites (thousands of rows); larger sites would load
// a 2-hop neighbourhood instead (see loadNeighbourhood).
export async function loadGraph() {
  const nodes = await sql.executeRaw('SELECT id, type, label, props FROM nodes');
  const edges = await sql.executeRaw('SELECT src, dst, rel, weight, last_at, props FROM edges');
  return {
    nodes: nodes.rows.map((r) => ({ id: r.id, type: r.type, label: r.label, props: fromRow(r.props) || {} })),
    edges: edges.rows.map((r) => ({
      src: r.src,
      dst: r.dst,
      rel: r.rel,
      weight: Number(r.weight),
      lastAt: r.last_at ? new Date(`${r.last_at}Z`.replace(' ', 'T')).toISOString() : null,
      props: r.props ? fromRow(r.props) : undefined,
    })),
  };
}

export async function graphStats() {
  const r = await sql.executeRaw('SELECT type, COUNT(*) AS n FROM nodes GROUP BY type');
  const e = await sql.executeRaw('SELECT COUNT(*) AS n FROM edges');
  return { nodes: Object.fromEntries(r.rows.map((x) => [x.type, Number(x.n)])), edges: Number(e.rows[0]?.n || 0) };
}

export async function saveHandover(h) {
  await sql
    .prepare(
      `INSERT INTO handovers (id, person_id, reason, start_date, end_date, status, plan, result, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), plan = VALUES(plan), result = VALUES(result)`,
    )
    .bindParams(h.id, h.personId, h.reason, h.startDate || null, h.endDate || null, h.status, JSON.stringify(h.plan || {}), JSON.stringify(h.result || {}), h.createdBy)
    .execute();
}

// People whose published handover is still active (no end date, or end date not passed).
export async function awayPeople() {
  const r = await sql.executeRaw(`SELECT DISTINCT person_id FROM handovers WHERE status = 'published' AND (end_date IS NULL OR end_date >= CURRENT_DATE)`);
  return r.rows.map((x) => x.person_id);
}

// Keep the graph in step with a reassignment made by Baton (no need to wait for the next sync).
export async function moveAssignment(issueId, fromId, toId) {
  await sql.prepare(`DELETE FROM edges WHERE src = ? AND dst = ? AND rel = 'ASSIGNED'`).bindParams(fromId, issueId).execute();
  await sql
    .prepare(`INSERT INTO edges (src, dst, rel, weight, last_at) VALUES (?, ?, 'ASSIGNED', 1, ?) ON DUPLICATE KEY UPDATE last_at = VALUES(last_at)`)
    .bindParams(toId, issueId, new Date().toISOString().slice(0, 19).replace('T', ' '))
    .execute();
}

// Personal data reporting (GDPR): real people we hold data about, and erasure of closed accounts.
export async function reportablePeople() {
  const r = await sql.executeRaw(`SELECT id, updated_at FROM nodes WHERE type = 'person' AND id NOT LIKE '%demo-%'`);
  return r.rows.map((x) => ({ accountId: x.id.replace(/^person:/, ''), updatedAt: new Date(`${String(x.updated_at).replace(' ', 'T')}Z`).toISOString() }));
}

export async function erasePerson(accountId) {
  const id = `person:${accountId}`;
  await sql.prepare('DELETE FROM edges WHERE src = ? OR dst = ?').bindParams(id, id).execute();
  await sql.prepare('DELETE FROM nodes WHERE id = ?').bindParams(id).execute();
  // Handover records keep the plan for audit, but drop the closed person's identity from them.
  await sql.prepare(`UPDATE handovers SET person_id = 'person:erased', plan = JSON_OBJECT('erased', true) WHERE person_id = ?`).bindParams(id).execute();
  await sql.prepare(`UPDATE audit_log SET from_id = 'person:erased' WHERE from_id = ?`).bindParams(id).execute();
  await sql.prepare(`UPDATE audit_log SET to_id = 'person:erased' WHERE to_id = ?`).bindParams(id).execute();
}

export async function listHandovers() {
  const r = await sql.executeRaw('SELECT id, person_id, reason, start_date, end_date, status, result, created_at FROM handovers ORDER BY created_at DESC LIMIT 50');
  return r.rows.map((x) => ({ ...x, result: fromRow(x.result) }));
}

export async function getHandover(id) {
  const r = await sql.prepare('SELECT id, person_id, reason, start_date, end_date, plan, result, created_at FROM handovers WHERE id = ?').bindParams(id).execute();
  const x = r.rows[0];
  if (!x) return null;
  return { ...x, plan: fromRow(x.plan), result: fromRow(x.result), createdAt: new Date(`${String(x.created_at).replace(' ', 'T').replace(/Z$/, '')}Z`).toISOString() };
}

export async function audit(handoverId, action, itemId, fromId, toId, actor) {
  await sql
    .prepare('INSERT INTO audit_log (handover_id, action, item_id, from_id, to_id, actor) VALUES (?, ?, ?, ?, ?, ?)')
    .bindParams(handoverId, action, itemId, fromId, toId, actor)
    .execute();
}
