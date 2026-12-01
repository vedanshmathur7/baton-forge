import { ACTIVITY_WEIGHT, DAY, isOpen, name } from './graph.js';

// Explainable successor ranking.
//   score = 0.40·overlap  (worked on this item / its epic)
//         + 0.25·coactivity (worked alongside the departing person recently)
//         + 0.20·familiarity (same components / labels)
//         − 0.15·load (open work already assigned)
// Every factor is normalised to 0..1 across the candidate pool, so the score is comparable
// between items and the top reasons can be shown in the UI.
export const WEIGHTS = { overlap: 0.4, coactivity: 0.25, familiarity: 0.2, load: 0.15, team: 0.1 };

function activityOn(g, personId, issueIds, since) {
  let total = 0;
  let count = 0;
  for (const e of g.outEdges(personId)) {
    if (!issueIds.has(e.dst)) continue;
    if (since && e.lastAt && new Date(e.lastAt).getTime() < since) continue;
    total += (ACTIVITY_WEIGHT[e.rel] || 0) * (e.weight || 1);
    count += 1;
  }
  return { total, count };
}

function openLoad(g, personId) {
  return g.outEdges(personId, 'ASSIGNED').filter((e) => isOpen(g.node(e.dst))).length;
}

function sharedWork(g, a, b, since) {
  const touched = new Set(
    g.outEdges(a).filter((e) => !since || !e.lastAt || new Date(e.lastAt).getTime() >= since).map((e) => e.dst),
  );
  const shared = new Set();
  for (const e of g.outEdges(b)) if (touched.has(e.dst)) shared.add(e.dst);
  return shared.size;
}

const norm = (v, max) => (max > 0 ? v / max : 0);

// Context set for any item: issues use their epic + tags; pages use the issues they link to
// and the other pages in the same space.
export function contextFor(g, nodeId) {
  const node = g.node(nodeId);
  if (node?.type === 'page') {
    const linked = g.outEdges(nodeId, 'LINKS').map((e) => e.dst);
    const space = g.outEdges(nodeId, 'IN_SPACE')[0]?.dst;
    const spacePages = space ? g.inEdges(space, 'IN_SPACE').map((e) => e.src) : [];
    return { close: new Set([nodeId, ...linked]), familiar: new Set(spacePages) };
  }
  const { close, familiar } = g.issueNeighbourhood(nodeId);
  return { close, familiar };
}

// teammates: people in the departing person's Atlassian teams (from Teamwork Graph), if known.
export function rankSuccessors(g, nodeId, departingId, { now = Date.now(), exclude = [], limit = 3, teammates } = {}) {
  const since = now - 90 * DAY;
  const { close, familiar } = contextFor(g, nodeId);
  const skip = new Set([departingId, ...exclude]);

  const raw = g
    .people()
    .filter((p) => !skip.has(p.id) && p.props?.active !== false)
    .map((p) => {
      const o = activityOn(g, p.id, close);
      const f = activityOn(g, p.id, familiar);
      return {
        personId: p.id,
        overlap: o.total,
        overlapCount: o.count,
        familiarity: f.total,
        familiarCount: f.count,
        coactivity: sharedWork(g, departingId, p.id, since),
        load: openLoad(g, p.id),
        sameTeam: Boolean(teammates?.has(p.id)),
      };
    });

  const max = (k) => Math.max(0, ...raw.map((r) => r[k]));
  const mx = { overlap: max('overlap'), familiarity: max('familiarity'), coactivity: max('coactivity'), load: max('load') };

  const ranked = raw
    .map((r) => {
      const parts = {
        overlap: norm(r.overlap, mx.overlap),
        coactivity: norm(r.coactivity, mx.coactivity),
        familiarity: norm(r.familiarity, mx.familiarity),
        load: norm(r.load, mx.load),
      };
      const score =
        WEIGHTS.overlap * parts.overlap +
        WEIGHTS.coactivity * parts.coactivity +
        WEIGHTS.familiarity * parts.familiarity -
        WEIGHTS.load * parts.load +
        (r.sameTeam ? WEIGHTS.team : 0);
      return { ...r, parts, score: Math.round(score * 100) / 100, name: name(g, r.personId) };
    })
    .filter((r) => r.overlap + r.familiarity + r.coactivity > 0 || r.sameTeam)
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit).map((r, i) => ({
    personId: r.personId,
    name: r.name,
    score: r.score,
    confidence: confidence(r, ranked[i + 1]),
    reasons: reasons(r),
  }));
}

function confidence(top, next) {
  const gap = top.score - (next?.score ?? 0);
  if (top.score >= 0.5 && gap >= 0.15) return 'high';
  if (top.score >= 0.3) return 'medium';
  return 'low';
}

function reasons(r) {
  const out = [];
  if (r.overlapCount) out.push({ factor: r.parts.overlap * WEIGHTS.overlap, text: `worked on ${r.overlapCount} related item${r.overlapCount > 1 ? 's' : ''}` });
  if (r.coactivity) out.push({ factor: r.parts.coactivity * WEIGHTS.coactivity, text: `shared ${r.coactivity} item${r.coactivity > 1 ? 's' : ''} with them in the last 90 days` });
  if (r.familiarCount) out.push({ factor: r.parts.familiarity * WEIGHTS.familiarity, text: `knows the same components/labels (${r.familiarCount})` });
  if (r.sameTeam) out.push({ factor: WEIGHTS.team, text: 'same team' });
  if (r.load <= 2) out.push({ factor: (1 - r.parts.load) * WEIGHTS.load * 0.5, text: 'light workload' });
  return out.sort((a, b) => b.factor - a.factor).slice(0, 2).map((x) => x.text);
}
