import { DAY, isOpen, name } from './graph.js';
import { activityBy, knowsArea, listAreas } from './insights.js';
import { buildHandover } from './handover.js';
import { rankSuccessors } from './successor.js';

// Fire drill: "what breaks if this person is gone tomorrow?", answered before it happens.
const MIN_ACTIVITY = 5;

// Every active area with the people who know it, strongest first.
function coverage(g, now) {
  const since = now - 90 * DAY;
  return listAreas(g)
    .map((a) => {
      const per = activityBy(g, a.items, since);
      const total = [...per.values()].reduce((s, p) => s + p.score, 0);
      if (total < MIN_ACTIVITY) return null;
      const knowers = [...per.entries()]
        .filter(([, p]) => knowsArea(p, total))
        .map(([id, p]) => ({ personId: id, name: name(g, id), share: Math.round((p.score / total) * 100) / 100 }))
        .sort((x, y) => y.share - x.share);
      return knowers.length ? { ...a, knowers } : null;
    })
    .filter(Boolean);
}

// Team view: how many areas survive any one person leaving, and whose absence hurts most.
export function teamResilience(g, { now = Date.now() } = {}) {
  const areas = coverage(g, now);
  const safe = areas.filter((a) => a.knowers.length >= 2).length;
  const people = new Map();
  for (const a of areas) {
    for (const k of a.knowers) {
      const cur = people.get(k.personId) || { personId: k.personId, name: k.name, areas: 0, stalls: 0, areaIds: [] };
      cur.areas += 1;
      cur.areaIds.push(a.id);
      if (a.knowers.length === 1) cur.stalls += 1;
      people.set(k.personId, cur);
    }
  }
  return {
    areas: areas.length,
    safe,
    people: [...people.values()].sort((x, y) => y.stalls - x.stalls || y.areas - x.areas),
  };
}

// The drill itself. Each affected area gets the backup to build now and the open issue to pair on.
export function fireDrill(g, personId, { now = Date.now(), away = [], teammates } = {}) {
  const person = g.node(personId);
  if (!person) throw new Error(`Unknown person ${personId}`);
  const gone = new Set([personId, ...away]);

  const areas = coverage(g, now)
    .filter((a) => a.knowers.some((k) => k.personId === personId))
    .map((a) => {
      const left = a.knowers.filter((k) => !gone.has(k.personId));
      const state = left.length === 0 ? 'stalls' : left.length === 1 ? 'fragile' : 'covered';
      const open = a.items.filter((id) => isOpen(g.node(id)) && g.node(id).props?.issueType !== 'Epic');
      const theirs = open.filter((id) => g.outEdges(personId, 'ASSIGNED').some((e) => e.dst === id));
      const pairOn = (theirs.length ? theirs : open).sort((x, y) => due(g, x) - due(g, y))[0] || null;
      // A backup is someone new: people who already know the area are not extra cover.
      const exclude = [...away, ...left.map((k) => k.personId)];
      const backup = state === 'covered' ? null : rankSuccessors(g, pairOn || a.items[0], personId, { now, exclude, teammates, limit: 1 })[0] || null;
      const issue = pairOn && g.node(pairOn);
      return {
        id: a.id,
        kind: a.kind,
        label: a.label,
        share: a.knowers.find((k) => k.personId === personId).share,
        state,
        left: left.map((k) => k.name),
        alsoAway: a.knowers.filter((k) => k.personId !== personId && gone.has(k.personId)).map((k) => k.name),
        backup: backup && { personId: backup.personId, name: backup.name, reasons: backup.reasons },
        pairOn: issue ? { nodeId: pairOn, key: issue.props?.key, title: issue.props?.summary || issue.label, url: issue.props?.url } : null,
      };
    })
    .sort((x, y) => ORDER[x.state] - ORDER[y.state] || y.share - x.share);

  const { sections } = buildHandover(g, personId, { now, withSuccessors: false });
  return {
    person: { id: personId, name: person.label },
    areas,
    soleDocs: sections.knowledge.filter((k) => k.sole),
    openWork: sections.openWork,
    waiting: sections.hiddenCommitments,
    duties: sections.recurringDuties,
  };
}

const ORDER = { stalls: 0, fragile: 1, covered: 2 };
const due = (g, id) => {
  const d = g.node(id)?.props?.due;
  return d ? new Date(d).getTime() : Infinity;
};
