import { DAY, isOpen, name, daysBetween, isHuman } from './graph.js';
import { rankSuccessors } from './successor.js';

const ago = (d) => (d >= 365 ? `${Math.floor(d / 365)}y+` : d >= 60 ? `${Math.floor(d / 30)}mo+` : `${Math.ceil(d)}d`);

const PRIORITY = { Highest: 5, High: 4, Medium: 3, Low: 2, Lowest: 1 };

// Builds the full handover pack for one person. Every item carries `reasons` so the UI and the
// Rovo agent can explain why it is there.
// away: people who are themselves away (active handovers); never suggested as successors.
export function buildHandover(g, personId, { now = Date.now(), withSuccessors = true, teammates, away = [] } = {}) {
  const person = g.node(personId);
  if (!person) throw new Error(`Unknown person ${personId}`);

  const sections = {
    openWork: openWork(g, personId, now),
    hiddenCommitments: hiddenCommitments(g, personId, now),
    knowledge: knowledge(g, personId, now),
    recurringDuties: recurringDuties(g, personId),
    collaborators: collaborators(g, personId, now),
  };

  if (withSuccessors) {
    for (const key of ['openWork', 'hiddenCommitments', 'knowledge']) {
      for (const item of sections[key]) {
        item.successors = rankSuccessors(g, item.nodeId, personId, { now, teammates, exclude: away });
      }
    }
    for (const duty of sections.recurringDuties) {
      duty.successors = duty.sampleNodeId ? rankSuccessors(g, duty.sampleNodeId, personId, { now, teammates, exclude: away }) : [];
    }
    balance([...sections.openWork, ...sections.hiddenCommitments, ...sections.knowledge, ...sections.recurringDuties]);
  }

  return {
    person: { id: personId, name: person.label, avatar: person.props?.avatar },
    teams: teammates ? teammates.size : null,
    generatedAt: new Date(now).toISOString(),
    counts: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v.length])),
    sections,
  };
}

function issueItem(g, edge, kind, reasons, urgency) {
  const n = g.node(edge.dst);
  return {
    id: `${kind}:${n.id}`,
    kind,
    nodeId: n.id,
    key: n.props?.key,
    title: n.props?.summary || n.label,
    status: n.props?.status,
    url: n.props?.url,
    reasons,
    urgency,
  };
}

function openWork(g, personId, now) {
  return g
    .outEdges(personId, 'ASSIGNED')
    .filter((e) => isOpen(g.node(e.dst)))
    .map((e) => {
      const n = g.node(e.dst);
      const reasons = ['assigned'];
      let urgency = PRIORITY[n.props?.priority] || 3;
      if (n.props?.due) {
        const days = (new Date(n.props.due).getTime() - now) / DAY;
        if (days < 0) {
          reasons.push(`overdue ${ago(-days)}`);
          urgency += 4;
        } else if (days <= 7) {
          reasons.push(`due in ${Math.ceil(days)}d`);
          urgency += 3;
        }
      }
      const comments = g.outEdges(personId, 'COMMENTED').find((c) => c.dst === e.dst);
      if (comments && comments.lastAt && daysBetween(comments.lastAt, now) <= 14) {
        reasons.push(`${comments.weight || 1} comment${(comments.weight || 1) > 1 ? 's' : ''} in last 14 days`);
        urgency += 1;
      }
      if (n.props?.status) reasons.push(n.props.status);
      return issueItem(g, e, 'open', reasons, urgency);
    })
    .sort((a, b) => b.urgency - a.urgency);
}

// Things that are not assigned to them but where someone is waiting on them.
function hiddenCommitments(g, personId, now) {
  const items = [];
  for (const e of g.outEdges(personId, 'MENTIONED')) {
    const n = g.node(e.dst);
    if (!isOpen(n) || !e.props?.unanswered) continue;
    if (e.props.by && !isHuman(g.node(e.props.by))) continue; // a bot pinging them is not a person waiting
    const who = e.props.by ? name(g, e.props.by) : 'someone';
    const ago = e.lastAt ? `${Math.round(daysBetween(e.lastAt, now))}d ago` : '';
    items.push(issueItem(g, e, 'waiting', [`${who} asked them ${ago}`.trim(), 'no reply yet'], 6));
  }
  for (const e of g.outEdges(personId, 'APPROVER')) {
    const n = g.node(e.dst);
    if (!isOpen(n) || !e.props?.pending) continue;
    items.push(issueItem(g, e, 'approval', ['pending approval'], 7));
  }
  return items.sort((a, b) => b.urgency - a.urgency);
}

// Pages they wrote or mostly maintain. A page where they made most of the edits is knowledge
// that only they hold.
function knowledge(g, personId, now) {
  const byPage = new Map();
  for (const e of g.outEdges(personId, ['AUTHORED', 'EDITED'])) {
    const cur = byPage.get(e.dst) || { authored: false, edits: 0 };
    if (e.rel === 'AUTHORED') cur.authored = true;
    if (e.rel === 'EDITED') cur.edits += e.weight || 1;
    byPage.set(e.dst, cur);
  }
  const items = [];
  for (const [pageId, mine] of byPage) {
    const page = g.node(pageId);
    if (!page) continue;
    const total = g.inEdges(pageId, 'EDITED').reduce((s, e) => s + (e.weight || 1), 0) || mine.edits || 1;
    const share = mine.edits / total;
    if (!mine.authored && share < 0.5) continue;
    const reasons = [];
    if (mine.authored) reasons.push('author');
    reasons.push(`${Math.round(share * 100)}% of edits`);
    const sole = share >= 0.8;
    if (sole) reasons.push('only maintainer');
    const stale = page.props?.updated && daysBetween(page.props.updated, now) > 180;
    if (stale) reasons.push('stale (>6 months)');
    items.push({
      id: `knowledge:${pageId}`,
      kind: 'knowledge',
      nodeId: pageId,
      title: page.props?.title || page.label,
      url: page.props?.url,
      reasons,
      sole,
      stale: Boolean(stale),
      urgency: (sole ? 5 : 2) + (stale ? 1 : 0),
    });
  }
  return items.sort((a, b) => b.urgency - a.urgency);
}

// Patterns in workflow transitions: "always moves Release issues", "triages label=billing".
function recurringDuties(g, personId) {
  const buckets = new Map();
  const bucketKeys = (issueId) => {
    const n = g.node(issueId);
    const keys = [];
    if (n?.props?.issueType) keys.push({ key: `type:${n.props.issueType}`, label: `${n.props.issueType} issues` });
    for (const e of g.outEdges(issueId, ['HAS_LABEL', 'HAS_COMPONENT'])) {
      keys.push({ key: e.dst, label: `${e.rel === 'HAS_LABEL' ? 'label' : 'component'} “${name(g, e.dst)}”` });
    }
    return keys;
  };

  for (const e of g.ofType('issue').flatMap((n) => g.inEdges(n.id, 'TRANSITIONED'))) {
    for (const b of bucketKeys(e.dst)) {
      const cur = buckets.get(b.key) || { label: b.label, total: 0, mine: 0, sample: null };
      cur.total += e.weight || 1;
      if (e.src === personId) {
        cur.mine += e.weight || 1;
        cur.sample = cur.sample || e.dst;
      }
      buckets.set(b.key, cur);
    }
  }

  // Same transitions seen through two lenses (issue type and its label) are one duty.
  const seen = new Set();
  return [...buckets.entries()]
    .filter(([, b]) => b.mine >= 3 && b.mine / b.total >= 0.6)
    .filter(([, b]) => {
      const sig = `${b.mine}/${b.total}`;
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    })
    .map(([key, b]) => ({
      id: `duty:${key}`,
      kind: 'duty',
      nodeId: key,
      sampleNodeId: b.sample,
      title: `Moves ${b.label} through the workflow`,
      reasons: [`${b.mine} of ${b.total} transitions`, `${Math.round((b.mine / b.total) * 100)}% done by them`],
      urgency: 4,
      count: b.mine,
    }))
    .sort((a, b) => b.count - a.count);
}

function collaborators(g, personId, now) {
  const since = now - 90 * DAY;
  const mine = new Set(
    g.outEdges(personId).filter((e) => !e.lastAt || new Date(e.lastAt).getTime() >= since).map((e) => e.dst),
  );
  const counts = new Map();
  for (const item of mine) {
    for (const e of g.inEdges(item)) {
      if (e.src === personId || !isHuman(g.node(e.src))) continue;
      counts.set(e.src, (counts.get(e.src) || new Set()).add(item));
    }
  }
  return [...counts.entries()]
    .map(([id, items]) => ({ id: `collab:${id}`, kind: 'person', nodeId: id, title: name(g, id), reasons: [`${items.size} shared items`], shared: items.size }))
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 6);
}

// Spread work: nobody should inherit most of a handover just because they are everyone's top
// match. Most urgent items keep their best match; once someone holds their share, a close
// runner-up (within 0.15) takes the item instead, and the UI says why.
export function balance(items, { share = 0.4, margin = 0.15 } = {}) {
  const cap = Math.max(3, Math.ceil(items.length * share));
  const load = new Map();
  for (const item of [...items].sort((a, b) => (b.urgency || 0) - (a.urgency || 0))) {
    const [top, ...rest] = item.successors || [];
    if (!top) continue;
    let pick = top;
    if ((load.get(top.personId) || 0) >= cap) {
      const alt = rest.find((s) => top.score - s.score <= margin && (load.get(s.personId) || 0) < cap);
      if (alt) {
        pick = { ...alt, reasons: [...alt.reasons.slice(0, 1), `balances workload (${top.name} already has ${load.get(top.personId)})`] };
        item.successors = [pick, ...item.successors.filter((s) => s.personId !== alt.personId)];
      }
    }
    load.set(pick.personId, (load.get(pick.personId) || 0) + 1);
  }
  return items;
}
