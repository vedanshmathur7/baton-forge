// In-memory view over the context graph (nodes + edges) used by every engine function.
// Node ids:  person:<accountId> · issue:<KEY> · page:<id> · component:<PROJ>/<name>
//            label:<name> · space:<key> · project:<KEY>
// Edge rels: person→issue  ASSIGNED REPORTED COMMENTED MENTIONED TRANSITIONED APPROVER
//            person→page   AUTHORED EDITED
//            issue→issue   IN_EPIC          issue→component HAS_COMPONENT
//            issue→label   HAS_LABEL        page→space IN_SPACE    page→issue LINKS

export const DAY = 24 * 60 * 60 * 1000;

// Activity edges a person can have on work items, and how much each one says about context.
export const ACTIVITY_WEIGHT = {
  ASSIGNED: 3,
  TRANSITIONED: 2,
  COMMENTED: 1.5,
  REPORTED: 1,
  AUTHORED: 3,
  EDITED: 1.5,
  APPROVER: 1,
  MENTIONED: 0.5,
};

export class Graph {
  constructor({ nodes = [], edges = [] } = {}) {
    this.nodes = new Map(nodes.map((n) => [n.id, n]));
    this.out = new Map();
    this.in = new Map();
    for (const e of edges) this.addEdge(e);
  }

  addEdge(e) {
    if (!this.out.has(e.src)) this.out.set(e.src, []);
    if (!this.in.has(e.dst)) this.in.set(e.dst, []);
    this.out.get(e.src).push(e);
    this.in.get(e.dst).push(e);
  }

  node(id) {
    return this.nodes.get(id);
  }

  outEdges(id, rel) {
    const list = this.out.get(id) || [];
    return rel ? list.filter((e) => rel === e.rel || (Array.isArray(rel) && rel.includes(e.rel))) : list;
  }

  inEdges(id, rel) {
    const list = this.in.get(id) || [];
    return rel ? list.filter((e) => rel === e.rel || (Array.isArray(rel) && rel.includes(e.rel))) : list;
  }

  // Humans only: app users and automation bots never own work or get suggested.
  people() {
    return [...this.nodes.values()].filter((n) => isHuman(n));
  }

  ofType(type) {
    return [...this.nodes.values()].filter((n) => n.type === type);
  }

  // Epic, siblings in the same epic, components and labels of an issue.
  issueNeighbourhood(issueId) {
    const epicEdge = this.outEdges(issueId, 'IN_EPIC')[0];
    const epicId = epicEdge?.dst || (this.inEdges(issueId, 'IN_EPIC').length ? issueId : null);
    const siblings = epicId ? this.inEdges(epicId, 'IN_EPIC').map((e) => e.src) : [];
    const tags = this.outEdges(issueId, ['HAS_COMPONENT', 'HAS_LABEL']).map((e) => e.dst);
    const tagged = new Set();
    for (const t of tags) for (const e of this.inEdges(t, ['HAS_COMPONENT', 'HAS_LABEL'])) tagged.add(e.src);
    tagged.delete(issueId);
    return {
      epicId,
      close: new Set([issueId, ...(epicId ? [epicId] : []), ...siblings]),
      familiar: tagged,
      tags,
    };
  }
}

const BOT_NAME = /\b(bot|automation|integration|system)\b/i;
export const isHuman = (n) => Boolean(n) && n.type === 'person' && !n.props?.bot && !BOT_NAME.test(n.label || '');

export const isOpen = (issue) => issue && issue.type === 'issue' && issue.props?.statusCategory !== 'done';

export const daysBetween = (a, b) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / DAY;

export const name = (g, id) => g.node(id)?.label || id.split(':').slice(1).join(':');
