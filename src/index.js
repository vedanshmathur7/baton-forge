import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { Graph } from './engine/graph.js';
import { buildHandover } from './engine/handover.js';
import { busFactor, whoKnows, personContext } from './engine/insights.js';
import { fireDrill, teamResilience } from './engine/drill.js';
import { handoverProgress } from './engine/progress.js';
import { buildDemoGraph } from './demo/northwind.js';
import { reportablePeople, erasePerson, awayPeople, runMigrations, loadGraph, upsertNodes, replaceEdgesForMany, clearDemo, graphStats, listHandovers, getHandover } from './store/db.js';
import { filterHandover, viewerFilter } from './store/permissions.js';
import { runSync, STATUS_KEY } from './sync/run.js';
import { publishHandover, askToPair } from './services/publish.js';
import { probe as twgProbe, teammatesOf } from './twg/client.js';
import api, { route, privacy } from '@forge/api';


const syncQueue = new Queue({ key: 'baton-sync' });
const migrationQueue = new Queue({ key: 'baton-migrations' });

const graph = async () => new Graph(await loadGraph());

// ── Install / upgrade: run schema migrations asynchronously ─────────────
export const enqueueMigrations = async () => {
  await migrationQueue.push([{ body: { at: Date.now() } }]);
  await syncQueue.push([{ body: { days: 180 }, delayInSeconds: 60 }]);
};

// Forge SQL is per installation (Jira and Confluence each have their own database), so every
// installation keeps its own graph fresh. The hourly trigger just queues the long-running sync.
export const scheduledSync = async () => {
  await reportPersonalData().catch((e) => console.warn('[baton:privacy] report failed', String(e.message || e)));
  const status = (await kvs.get(STATUS_KEY)) || {};
  if (status.state === 'running' && Date.now() - new Date(status.updatedAt || 0).getTime() < 15 * 60_000) return;
  await syncQueue.push([{ body: { days: 180 } }]);
};

export const migrate = async () => {
  const deadline = Date.now() + 60_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await runMigrations();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw lastError;
};

// Personal data reporting: Atlassian tells us which accounts were closed; we erase them.
async function reportPersonalData() {
  // Daily is plenty for account closures, and keeps metered SQL usage low.
  const last = await kvs.get('privacy-last');
  if (last && Date.now() - new Date(last).getTime() < 23 * 3600_000) return;
  await kvs.set('privacy-last', new Date().toISOString());
  await runMigrations();
  const people = await reportablePeople();
  let closed = 0;
  for (let i = 0; i < people.length; i += 90) {
    const updates = await privacy.reportPersonalData(people.slice(i, i + 90));
    for (const u of updates || []) {
      if (u.status === 'closed') {
        await erasePerson(u.accountId);
        closed += 1;
      }
    }
  }
  console.log('[baton:privacy] reported', people.length, 'accounts, erased', closed);
}

// ── Async graph sync ───────────────────────────────────────────────────
export const syncWorker = async (event) => {
  await runSync(event?.body || {});
};

// ── UI resolvers ───────────────────────────────────────────────────────
const ui = new Resolver();

ui.define('status', async () => {
  await runMigrations(); // cheap no-op once applied; covers installs where the trigger was missed
  const [stats, sync, handovers] = await Promise.all([graphStats(), kvs.get(STATUS_KEY), listHandovers()]);
  return { stats, sync: sync || { state: 'never' }, handovers };
});

ui.define('startSync', async ({ payload }) => {
  await kvs.set(STATUS_KEY, { state: 'queued', issues: 0, pages: 0, updatedAt: new Date().toISOString() });
  const { jobId } = await syncQueue.push([{ body: { projects: payload?.projects || [], days: payload?.days || 180, full: true } }]);
  return { jobId };
});

ui.define('loadDemo', async () => {
  await runMigrations();
  const { nodes, edges } = buildDemoGraph();
  await upsertNodes(nodes);
  const byItem = new Map();
  for (const e of edges) {
    const item = e.src.startsWith('person:') ? e.dst : e.src;
    if (!byItem.has(item)) byItem.set(item, []);
    byItem.get(item).push(e);
  }
  await replaceEdgesForMany([...byItem.entries()].map(([itemId, edges]) => ({ itemId, edges })));
  return graphStats();
});

// Runs the Teamwork Graph capability probe once per user (results in forge logs).
ui.define('twgProbe', async ({ context }) => {
  const key = `twg-probe-${context.accountId}`;
  if (await kvs.get(key)) return { skipped: true };
  const out = await twgProbe(context.accountId);
  await kvs.set(key, { at: new Date().toISOString() });
  return { ok: true, keys: Object.keys(out) };
});

ui.define('clearDemo', async () => {
  await clearDemo();
  return graphStats();
});

ui.define('people', async () => {
  const g = await graph();
  return g
    .people() // humans only
    .map((p) => ({ id: p.id, name: p.label, title: p.props?.title, demo: Boolean(p.props?.demo), activity: g.outEdges(p.id).length }))
    .filter((p) => p.activity > 0)
    .sort((a, b) => b.activity - a.activity);
});

ui.define('handover', async ({ payload }) => {
  const g = await graph();
  const isDemo = payload.personId.includes('demo-');
  const teammates = isDemo ? null : await teammatesOf(payload.personId.replace(/^person:/, ''));
  const away = (await awayPeople()).filter((id) => id !== payload.personId);
  return filterHandover(buildHandover(g, payload.personId, { teammates: teammates || undefined, away }));
});

// Confluence spaces the current user can write the handover page into.
ui.define('spaces', async () => {
  const res = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/spaces?type=global&status=current&limit=50&sort=name`, { headers: { Accept: 'application/json' } })
    .catch(() => null); // Jira-only site
  if (!res?.ok) return [];
  return ((await res.json()).results || []).map((s) => ({ id: s.id, key: s.key, name: s.name }));
});

ui.define('publish', async ({ payload, context }) => {
  const g = await graph();
  const handover = await filterHandover(buildHandover(g, payload.plan.personId, { withSuccessors: false }));
  return publishHandover(payload.plan, handover, context.accountId);
});

ui.define('busFactor', async ({ payload }) => {
  const g = await graph();
  const areas = busFactor(g, { project: payload?.project });
  const can = await viewerFilter(areas.map((a) => a.id));
  return areas.filter((a) => can(a.id));
});

// Runs a fire drill and keeps only what the viewer may see.
async function drillFor(g, personId) {
  const teammates = personId.includes('demo-') ? null : await teammatesOf(personId.replace(/^person:/, ''));
  const away = (await awayPeople()).filter((id) => id !== personId);
  const d = fireDrill(g, personId, { away, teammates: teammates || undefined });
  const lists = ['soleDocs', 'openWork', 'waiting'];
  const can = await viewerFilter([...d.areas.flatMap((a) => [a.id, a.pairOn?.nodeId]), ...lists.flatMap((k) => d[k].map((i) => i.nodeId))].filter(Boolean));
  d.areas = d.areas.filter((a) => can(a.id)).map((a) => (a.pairOn && !can(a.pairOn.nodeId) ? { ...a, pairOn: null } : a));
  for (const k of lists) d[k] = d[k].filter((i) => can(i.nodeId));
  return d;
}

ui.define('resilience', async () => {
  const r = teamResilience(await graph());
  return { areas: r.areas, safe: r.safe, people: r.people.map(({ areaIds, ...p }) => p) };
});

ui.define('fireDrill', async ({ payload }) => drillFor(await graph(), payload.personId));

ui.define('askToPair', async ({ payload, context }) => askToPair(payload, context.accountId));

// What happened to a published handover since: done, being worked on, or still waiting.
ui.define('progress', async ({ payload }) => {
  const h = await getHandover(payload.id);
  if (!h?.plan?.assignments) return null;
  const p = handoverProgress(await graph(), h.plan, h.createdAt);
  const can = await viewerFilter(p.items.map((i) => i.nodeId).filter(Boolean));
  const items = p.items.filter((i) => !i.nodeId || can(i.nodeId));
  return {
    personName: h.plan.personName,
    demo: h.person_id.includes('demo-'),
    total: items.length,
    landed: items.filter((i) => i.state !== 'waiting').length,
    items,
    pageUrl: h.result?.page?.url,
  };
});

export const resolver = ui.getDefinitions();

// ── Rovo actions (also exposed as MCP tools) ───────────────────────────
// Inputs come from the agent / MCP client; identity always comes from context.accountId.

function findPerson(g, query, accountId) {
  const q = String(query || '').trim().toLowerCase();
  if (!q || ['me', 'myself', 'i'].includes(q)) return g.node(`person:${accountId}`);
  return (
    g.node(`person:${query}`) ||
    g.people().find((p) => p.label?.toLowerCase() === q) ||
    g.people().find((p) => p.label?.toLowerCase().includes(q))
  );
}

const compact = (items, n = 8) =>
  items.slice(0, n).map((i) => ({
    item: i.key ? `${i.key} ${i.title}` : i.title,
    url: i.url,
    why: i.reasons?.join('; '),
    suggestedSuccessor: i.successors?.[0] ? `${i.successors[0].name} (${i.successors[0].confidence}: ${i.successors[0].reasons.join(', ')})` : undefined,
  }));

async function actionGraph(name, payload) {
  await runMigrations();
  const g = await graph();
  console.log(`[baton:action] ${name}`, JSON.stringify({ input: { ...payload, context: undefined }, nodes: g.nodes.size, people: g.people().length }));
  if (!g.people().length) {
    const status = (await kvs.get(STATUS_KEY)) || {};
    if (!['queued', 'running'].includes(status.state)) {
      await kvs.set(STATUS_KEY, { state: 'queued', updatedAt: new Date().toISOString() });
      await syncQueue.push([{ body: { days: 180 } }]);
    }
    return { g, empty: { note: 'Baton is still mapping this site (first scan takes 1–2 minutes). Please ask again shortly.' } };
  }
  return { g };
}

export const getHandoverAction = async (payload) => {
  const { g, empty } = await actionGraph('get-handover', payload);
  if (empty) return empty;
  const p = findPerson(g, payload.person, payload.context?.accountId);
  if (!p) return { error: `No person matching "${payload.person}" in Baton's graph. Ask an admin to run a sync, or load the demo team.` };
  const h = await filterHandover(buildHandover(g, p.id));
  return {
    person: h.person.name,
    counts: h.counts,
    openWork: compact(h.sections.openWork),
    peopleWaitingOnThem: compact(h.sections.hiddenCommitments),
    knowledgeTheyHold: compact(h.sections.knowledge),
    recurringDuties: compact(h.sections.recurringDuties),
    whoToAsk: h.sections.collaborators.map((c) => `${c.title} (${c.reasons[0]})`),
    hiddenBecauseOfPermissions: h.hiddenForPermissions,
  };
};

export const whoKnowsAction = async (payload) => {
  const { g, empty } = await actionGraph('who-knows', payload);
  if (empty) return empty;
  const r = whoKnows(g, payload.topic);
  const can = await viewerFilter(r.matched.map((m) => m.id));
  r.matched = r.matched.filter((m) => can(m.id));
  if (!r.matched.length) return { topic: payload.topic, people: [], note: 'Nothing in the graph matches this topic (or you cannot see it).' };
  return r;
};

export const busFactorAction = async (payload) => {
  const { g, empty } = await actionGraph('bus-factor', payload);
  if (empty) return empty;
  const areas = busFactor(g, { project: payload.project || undefined });
  const can = await viewerFilter(areas.map((a) => a.id));
  return areas
    .filter((a) => can(a.id))
    .slice(0, 10)
    .map((a) => ({ area: `${a.kind}: ${a.label}`, risk: a.risk, mostlyHeldBy: `${a.top.name} (${Math.round(a.top.share * 100)}% of activity)`, backup: a.backup?.name || 'nobody' }));
};

export const personContextAction = async (payload) => {
  const { g, empty } = await actionGraph('person-context', payload);
  if (empty) return empty;
  const p = findPerson(g, payload.person, payload.context?.accountId);
  if (!p) return { error: `No person matching "${payload.person}".` };
  const c = personContext(g, p.id);
  const can = await viewerFilter(c.work.map((w) => w.id));
  c.work = c.work.filter((w) => can(w.id));
  return c;
};

export const fireDrillAction = async (payload) => {
  const { g, empty } = await actionGraph('fire-drill', payload);
  if (empty) return empty;
  const team = teamResilience(g);
  const summary = { areasMapped: team.areas, areasThatSurviveAnyOnePersonLeaving: team.safe };
  if (!payload.person) {
    return { ...summary, whoseAbsenceHurtsMost: team.people.slice(0, 5).map((p) => ({ person: p.name, areasLeftWithNobody: p.stalls, areasTheyKnow: p.areas })) };
  }
  const p = findPerson(g, payload.person, payload.context?.accountId);
  if (!p) return { error: `No person matching "${payload.person}" in Baton's graph.` };
  const d = await drillFor(g, p.id);
  const meaning = { stalls: 'nobody left who knows it', fragile: 'only one person left who knows it', covered: 'covered' };
  return {
    ...summary,
    person: d.person.name,
    areas: d.areas.slice(0, 10).map((a) => ({
      area: `${a.kind}: ${a.label}`,
      ifTheyLeave: meaning[a.state],
      stillKnownBy: a.left,
      alreadyAway: a.alsoAway.length ? a.alsoAway : undefined,
      backupToBuildNow: a.backup ? `${a.backup.name} (${a.backup.reasons.join(', ')})` : undefined,
      pairOn: a.pairOn ? `${a.pairOn.key} ${a.pairOn.title}` : undefined,
      url: a.pairOn?.url,
    })),
    pagesOnlyTheyMaintain: d.soleDocs.map((k) => k.title),
    openWork: d.openWork.length,
    peopleWaitingOnThem: d.waiting.length,
  };
};
