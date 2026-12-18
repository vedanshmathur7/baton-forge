import { ACTIVITY_WEIGHT, DAY, name, isHuman } from './graph.js';

// Activity of every person on a set of items, weighted by edge type.
export function activityBy(g, itemIds, since) {
  const per = new Map();
  for (const id of itemIds) {
    for (const e of g.inEdges(id)) {
      if (!isHuman(g.node(e.src))) continue;
      if (since && e.lastAt && new Date(e.lastAt).getTime() < since) continue;
      const w = (ACTIVITY_WEIGHT[e.rel] || 0) * (e.weight || 1);
      if (!w) continue;
      const cur = per.get(e.src) || { score: 0, items: new Set(), rels: {} };
      cur.score += w;
      cur.items.add(id);
      cur.rels[e.rel] = (cur.rels[e.rel] || 0) + (e.weight || 1);
      per.set(e.src, cur);
    }
  }
  return per;
}

// Someone "knows" an area when they did a meaningful part of its recent activity: at least
// 3 points (about two comments) and 10% of the total. The radar and the fire drill share this rule.
export const knowsArea = (p, total) => p.score >= 3 && p.score / total >= 0.1;

// Areas of work: every epic (with its issues) and every component.
export function listAreas(g, project) {
  const areas = [];
  const inProject = (issueId) => !project || g.node(issueId)?.props?.project === project;
  for (const epic of g.ofType('issue').filter((n) => g.inEdges(n.id, 'IN_EPIC').length && inProject(n.id))) {
    const items = [epic.id, ...g.inEdges(epic.id, 'IN_EPIC').map((e) => e.src)];
    areas.push({ id: epic.id, kind: 'epic', label: epic.props?.summary || epic.label, items });
  }
  for (const c of g.ofType('component')) {
    const items = g.inEdges(c.id, 'HAS_COMPONENT').map((e) => e.src).filter(inProject);
    if (items.length) areas.push({ id: c.id, kind: 'component', label: c.label, items });
  }
  return areas;
}

// Bus factor per epic and component: how much of the recent activity comes from one person.
export function busFactor(g, { now = Date.now(), project, minActivity = 5 } = {}) {
  const since = now - 90 * DAY;
  const areas = listAreas(g, project);

  return areas
    .map((a) => {
      const per = activityBy(g, a.items, since);
      const total = [...per.values()].reduce((s, p) => s + p.score, 0);
      const ranked = [...per.entries()].sort((x, y) => y[1].score - x[1].score);
      if (!ranked.length || total < minActivity) return null;
      const [topId, top] = ranked[0];
      const share = top.score / total;
      return {
        id: a.id,
        kind: a.kind,
        label: a.label,
        items: a.items.length,
        people: ranked.length,
        top: { personId: topId, name: name(g, topId), share: Math.round(share * 100) / 100 },
        backup: ranked[1] && knowsArea(ranked[1][1], total) ? { personId: ranked[1][0], name: name(g, ranked[1][0]) } : null,
        risk: share >= 0.7 ? 'high' : share >= 0.5 ? 'medium' : 'low',
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.top.share - a.top.share);
}

// Resolve a free-form topic to graph nodes: issue key, epic/component/label name, or text match.
export function resolveTopic(g, topic) {
  const t = topic.trim().toLowerCase();
  const exact = [...g.nodes.values()].filter(
    (n) => n.props?.key?.toLowerCase() === t || n.label?.toLowerCase() === t,
  );
  if (exact.length) return exact.map((n) => n.id);
  const words = t.split(/\W+/).filter((w) => w.length > 2);
  return [...g.nodes.values()]
    .filter((n) => ['issue', 'page', 'component', 'label'].includes(n.type))
    .map((n) => {
      const hay = `${n.label || ''} ${n.props?.summary || ''} ${n.props?.title || ''}`.toLowerCase();
      return { id: n.id, hits: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.hits > 0 && x.hits >= Math.ceil(words.length / 2))
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 25)
    .map((x) => x.id);
}

// Who has the most context on a topic. Expands tags/epics to the issues under them.
export function whoKnows(g, topic, { now = Date.now(), limit = 5 } = {}) {
  const seeds = resolveTopic(g, topic);
  const items = new Set();
  for (const id of seeds) {
    const n = g.node(id);
    items.add(id);
    if (n?.type === 'component' || n?.type === 'label') {
      for (const e of g.inEdges(id, ['HAS_COMPONENT', 'HAS_LABEL'])) items.add(e.src);
    }
    for (const e of g.inEdges(id, 'IN_EPIC')) items.add(e.src);
  }
  const per = activityBy(g, items, now - 365 * DAY);
  const ranked = [...per.entries()]
    .filter(([id]) => g.node(id)?.props?.active !== false)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit);
  return {
    topic,
    matched: seeds.slice(0, 10).map((id) => ({ id, title: g.node(id)?.props?.summary || g.node(id)?.props?.title || name(g, id) })),
    people: ranked.map(([id, p]) => ({
      personId: id,
      name: name(g, id),
      score: Math.round(p.score * 10) / 10,
      evidence: Object.entries(p.rels)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([rel, n]) => `${n}× ${rel.toLowerCase()}`),
      items: [...p.items].slice(0, 5),
    })),
  };
}

// The context graph around one person: their strongest links, for the agent and the UI.
export function personContext(g, personId, { now = Date.now() } = {}) {
  const p = g.node(personId);
  const work = g
    .outEdges(personId)
    .map((e) => ({ e, n: g.node(e.dst) }))
    .filter(({ n }) => n)
    .sort((a, b) => (ACTIVITY_WEIGHT[b.e.rel] || 0) * (b.e.weight || 1) - (ACTIVITY_WEIGHT[a.e.rel] || 0) * (a.e.weight || 1))
    .slice(0, 15)
    .map(({ e, n }) => ({ rel: e.rel, id: n.id, title: n.props?.summary || n.props?.title || n.label, url: n.props?.url }));
  const areas = busFactor(g, { now, minActivity: 1 }).filter((a) => a.top.personId === personId);
  return { person: { id: personId, name: p?.label }, work, ownsAreas: areas.map((a) => ({ label: a.label, share: a.top.share, risk: a.risk })) };
}
