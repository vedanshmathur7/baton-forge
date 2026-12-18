import { isOpen } from './graph.js';

// Did the handover actually land? Compares a published plan with what the graph shows now.
//   done     the issue is closed
//   active   the new owner touched it after the handover
//   waiting  nothing from the new owner yet
export function handoverProgress(g, plan, publishedAt) {
  const since = new Date(publishedAt).getTime();
  const items = (plan.assignments || []).map((a) => {
    const node = g.node(a.nodeId);
    const touched = g
      .outEdges(a.toId || '')
      .filter((e) => e.dst === a.nodeId && e.rel !== 'ASSIGNED' && e.rel !== 'MENTIONED' && e.lastAt && new Date(e.lastAt).getTime() > since);
    const state = node?.type === 'issue' && !isOpen(node) ? 'done' : touched.length ? 'active' : 'waiting';
    return { itemId: a.itemId, nodeId: a.nodeId, kind: a.kind, key: a.key, title: a.title, url: node?.props?.url, owner: a.toName || 'Unassigned', state };
  });
  const order = { waiting: 0, active: 1, done: 2 };
  return {
    total: items.length,
    landed: items.filter((i) => i.state !== 'waiting').length,
    items: items.sort((x, y) => order[x.state] - order[y.state]),
  };
}
