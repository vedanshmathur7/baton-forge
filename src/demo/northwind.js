// Deterministic demo graph for "Northwind Labs", a fictional 7-person product team.
// Used by the "Load demo team" button so judges see a rich graph on an empty site, and by tests.
// The story: Priya (billing lead) goes on leave; she holds most of the billing context.

import { DAY } from '../engine/graph.js';

const PEOPLE = [
  ['priya', 'Priya Sharma', 'Billing lead'],
  ['arjun', 'Arjun Mehta', 'Backend engineer'],
  ['meera', 'Meera Iyer', 'Customer success lead'],
  ['rahul', 'Rahul Verma', 'Engineering manager'],
  ['sara', 'Sara Khan', 'Frontend engineer'],
  ['dev', 'Dev Patel', 'QA & release'],
  ['lena', 'Lena Fischer', 'Backend engineer (new joiner)'],
];

// key, summary, type, status, statusCategory, assignee, priority, dueInDays, epic, components, labels
const ISSUES = [
  ['NW-1', 'Billing v2 migration', 'Epic', 'In Progress', 'indeterminate', 'priya', 'High', 40, null, ['billing'], []],
  ['NW-2', 'Move invoice generation to the new ledger', 'Story', 'In Progress', 'indeterminate', 'priya', 'High', 5, 'NW-1', ['billing'], []],
  ['NW-3', 'Payment retry fails for 3-D Secure cards', 'Bug', 'In Progress', 'indeterminate', 'priya', 'Highest', -2, 'NW-1', ['billing', 'checkout'], ['customer-escalation']],
  ['NW-4', 'Dual-write period: reconcile old and new ledgers', 'Story', 'To Do', 'new', 'priya', 'High', 12, 'NW-1', ['billing'], []],
  ['NW-5', 'Decommission legacy billing cron jobs', 'Task', 'To Do', 'new', 'priya', 'Medium', 30, 'NW-1', ['billing'], ['tech-debt']],
  ['NW-6', 'Proration rules for mid-cycle plan changes', 'Story', 'In Review', 'indeterminate', 'arjun', 'High', 9, 'NW-1', ['billing'], []],
  ['NW-7', 'Ledger export for finance (CSV)', 'Story', 'Done', 'done', 'arjun', 'Medium', null, 'NW-1', ['billing'], []],
  ['NW-8', 'Tax rounding differs between ledgers', 'Bug', 'To Do', 'new', 'priya', 'High', 3, 'NW-1', ['billing'], ['customer-escalation']],
  ['NW-9', 'Refund flow on the new ledger', 'Story', 'To Do', 'new', 'lena', 'Medium', 21, 'NW-1', ['billing'], []],
  ['NW-10', 'Checkout redesign', 'Epic', 'In Progress', 'indeterminate', 'sara', 'High', 25, null, ['checkout'], []],
  ['NW-11', 'New address form with autocomplete', 'Story', 'In Progress', 'indeterminate', 'sara', 'Medium', 6, 'NW-10', ['checkout'], []],
  ['NW-12', 'Show saved cards on checkout', 'Story', 'To Do', 'new', 'priya', 'Medium', 14, 'NW-10', ['checkout', 'billing'], []],
  ['NW-13', 'Checkout A/B test analysis', 'Task', 'To Do', 'new', 'sara', 'Low', 20, 'NW-10', ['checkout'], []],
  ['NW-14', 'Auth: rotate session signing keys', 'Task', 'In Progress', 'indeterminate', 'sara', 'High', 4, null, ['auth'], ['security']],
  ['NW-15', 'Auth: SSO for enterprise customers', 'Story', 'To Do', 'new', 'sara', 'High', 35, null, ['auth'], []],
  ['NW-16', 'Release 4.2', 'Release', 'Done', 'done', 'priya', 'Medium', null, null, [], ['release']],
  ['NW-17', 'Release 4.3', 'Release', 'Done', 'done', 'priya', 'Medium', null, null, [], ['release']],
  ['NW-18', 'Release 4.4', 'Release', 'Done', 'done', 'dev', 'Medium', null, null, [], ['release']],
  ['NW-19', 'Release 4.5', 'Release', 'In Progress', 'indeterminate', 'priya', 'High', 2, null, [], ['release']],
  ['NW-20', 'Customer ACME: double charge on renewal', 'Bug', 'Waiting for support', 'indeterminate', 'meera', 'Highest', 1, null, ['billing'], ['customer-escalation']],
  ['NW-21', 'Notification emails for failed payments', 'Story', 'In Progress', 'indeterminate', 'arjun', 'Medium', 10, null, ['notifications', 'billing'], []],
  ['NW-22', 'Email templates: localisation', 'Task', 'To Do', 'new', 'lena', 'Low', 28, null, ['notifications'], []],
  ['NW-23', 'Flaky test: checkout e2e', 'Bug', 'To Do', 'new', 'dev', 'Medium', 7, null, ['checkout'], ['tech-debt']],
  ['NW-24', 'Q1 pricing change rollout', 'Task', 'To Do', 'new', 'rahul', 'High', 18, null, ['billing'], []],
  ['NW-25', 'Vendor contract: payment gateway renewal', 'Task', 'Pending approval', 'indeterminate', 'rahul', 'High', 8, null, ['billing'], []],
];

// [person, issue, rel, count, daysAgo, props?]
const ACTIVITY = [
  // Priya: everywhere in billing
  ['priya', 'NW-1', 'COMMENTED', 6, 2], ['priya', 'NW-2', 'COMMENTED', 4, 1], ['priya', 'NW-3', 'COMMENTED', 5, 1],
  ['priya', 'NW-4', 'COMMENTED', 2, 6], ['priya', 'NW-6', 'COMMENTED', 3, 3], ['priya', 'NW-7', 'COMMENTED', 2, 30],
  ['priya', 'NW-8', 'COMMENTED', 2, 4], ['priya', 'NW-21', 'COMMENTED', 1, 9],
  ['priya', 'NW-2', 'TRANSITIONED', 2, 3], ['priya', 'NW-3', 'TRANSITIONED', 1, 5], ['priya', 'NW-7', 'TRANSITIONED', 2, 31],
  ['priya', 'NW-16', 'TRANSITIONED', 4, 70], ['priya', 'NW-17', 'TRANSITIONED', 4, 40], ['priya', 'NW-18', 'TRANSITIONED', 3, 20],
  ['priya', 'NW-19', 'TRANSITIONED', 2, 2],
  ['priya', 'NW-1', 'REPORTED', 1, 80], ['priya', 'NW-3', 'REPORTED', 1, 15], ['priya', 'NW-8', 'REPORTED', 1, 10],
  // Hidden commitments: people waiting on Priya
  ['priya', 'NW-20', 'MENTIONED', 1, 3, { unanswered: true, by: 'meera', excerpt: 'Priya, can you confirm whether the renewal hit both ledgers?' }],
  ['priya', 'NW-6', 'MENTIONED', 1, 2, { unanswered: true, by: 'arjun', excerpt: 'Which proration rule did finance sign off on?' }],
  ['priya', 'NW-24', 'MENTIONED', 1, 5, { unanswered: true, by: 'rahul', excerpt: 'Need your estimate for the pricing migration before Friday.' }],
  ['priya', 'NW-25', 'APPROVER', 1, 4, { pending: true }],
  // Arjun: second-strongest in billing
  ['arjun', 'NW-1', 'COMMENTED', 2, 4], ['arjun', 'NW-2', 'COMMENTED', 2, 2], ['arjun', 'NW-3', 'COMMENTED', 1, 3],
  ['arjun', 'NW-6', 'COMMENTED', 4, 1], ['arjun', 'NW-7', 'TRANSITIONED', 2, 30], ['arjun', 'NW-6', 'TRANSITIONED', 2, 2],
  ['arjun', 'NW-21', 'COMMENTED', 3, 2], ['arjun', 'NW-21', 'TRANSITIONED', 1, 5], ['arjun', 'NW-8', 'COMMENTED', 1, 3],
  // Lena: new, little context
  ['lena', 'NW-9', 'COMMENTED', 1, 6], ['lena', 'NW-22', 'COMMENTED', 1, 8], ['lena', 'NW-4', 'COMMENTED', 1, 7],
  // Meera: customer side of billing
  ['meera', 'NW-20', 'COMMENTED', 5, 1], ['meera', 'NW-20', 'REPORTED', 1, 6], ['meera', 'NW-3', 'COMMENTED', 2, 4],
  ['meera', 'NW-8', 'REPORTED', 0, 10],
  // Sara: owns auth and checkout
  ['sara', 'NW-10', 'COMMENTED', 4, 2], ['sara', 'NW-11', 'COMMENTED', 3, 1], ['sara', 'NW-11', 'TRANSITIONED', 2, 3],
  ['sara', 'NW-14', 'COMMENTED', 4, 1], ['sara', 'NW-14', 'TRANSITIONED', 2, 2], ['sara', 'NW-15', 'COMMENTED', 3, 6],
  ['sara', 'NW-12', 'COMMENTED', 2, 5], ['sara', 'NW-13', 'COMMENTED', 1, 9],
  // Dev: releases and tests
  ['dev', 'NW-18', 'TRANSITIONED', 1, 20], ['dev', 'NW-19', 'COMMENTED', 2, 1], ['dev', 'NW-23', 'COMMENTED', 2, 3],
  ['dev', 'NW-16', 'COMMENTED', 1, 70], ['dev', 'NW-17', 'COMMENTED', 1, 40], ['dev', 'NW-11', 'COMMENTED', 1, 4],
  // Rahul: manager
  ['rahul', 'NW-24', 'COMMENTED', 2, 5], ['rahul', 'NW-25', 'COMMENTED', 2, 4], ['rahul', 'NW-1', 'COMMENTED', 1, 12],
];

// id, title, space, updatedDaysAgo, [[person, rel, count]], linked issues
const PAGES = [
  ['p1', 'Billing v2: architecture decision record', 'ENG', 12, [['priya', 'AUTHORED', 1], ['priya', 'EDITED', 14], ['arjun', 'EDITED', 1]], ['NW-1', 'NW-4']],
  ['p2', 'Runbook: payment retries and 3-D Secure', 'ENG', 210, [['priya', 'AUTHORED', 1], ['priya', 'EDITED', 9]], ['NW-3']],
  ['p3', 'Release checklist', 'ENG', 20, [['priya', 'AUTHORED', 1], ['priya', 'EDITED', 6], ['dev', 'EDITED', 4]], ['NW-19']],
  ['p4', 'Ledger reconciliation queries', 'ENG', 30, [['priya', 'EDITED', 7], ['arjun', 'EDITED', 2], ['arjun', 'AUTHORED', 1]], ['NW-4']],
  ['p5', 'Checkout redesign: research notes', 'PROD', 15, [['sara', 'AUTHORED', 1], ['sara', 'EDITED', 8]], ['NW-10']],
  ['p6', 'Auth: key rotation procedure', 'ENG', 60, [['sara', 'AUTHORED', 1], ['sara', 'EDITED', 5]], ['NW-14']],
  ['p7', 'Support macros for billing issues', 'CS', 45, [['meera', 'AUTHORED', 1], ['meera', 'EDITED', 4], ['priya', 'EDITED', 1]], ['NW-20']],
];

export function buildDemoGraph(now = Date.now()) {
  const iso = (daysAgo) => new Date(now - daysAgo * DAY).toISOString();
  const nodes = [];
  const edges = [];
  const pid = (p) => `person:demo-${p}`;

  for (const [id, label, title] of PEOPLE) nodes.push({ id: pid(id), type: 'person', label, props: { title, demo: true } });

  const tags = new Map();
  for (const [key, summary, issueType, status, statusCategory, assignee, priority, due, epic, components, labels] of ISSUES) {
    const id = `issue:${key}`;
    nodes.push({
      id,
      type: 'issue',
      label: `${key} ${summary}`,
      props: { key, summary, issueType, status, statusCategory, priority, project: 'NW', due: due == null ? null : new Date(now + due * DAY).toISOString(), demo: true },
    });
    if (assignee) edges.push({ src: pid(assignee), dst: id, rel: 'ASSIGNED', weight: 1, lastAt: iso(3) });
    if (epic) edges.push({ src: id, dst: `issue:${epic}`, rel: 'IN_EPIC', weight: 1 });
    for (const c of components) {
      tags.set(`component:NW/${c}`, { type: 'component', label: c });
      edges.push({ src: id, dst: `component:NW/${c}`, rel: 'HAS_COMPONENT', weight: 1 });
    }
    for (const l of labels) {
      tags.set(`label:${l}`, { type: 'label', label: l });
      edges.push({ src: id, dst: `label:${l}`, rel: 'HAS_LABEL', weight: 1 });
    }
  }
  for (const [id, t] of tags) nodes.push({ id, ...t, props: {} });

  for (const [p, key, rel, count, daysAgo, props] of ACTIVITY) {
    if (!count && rel !== 'MENTIONED') continue;
    const e = { src: pid(p), dst: `issue:${key}`, rel, weight: count || 1, lastAt: iso(daysAgo) };
    if (props) e.props = props.by ? { ...props, by: pid(props.by) } : props;
    edges.push(e);
  }

  const spaces = new Set();
  for (const [id, title, space, updated, contributors, links] of PAGES) {
    const pageId = `page:demo-${id}`;
    spaces.add(space);
    nodes.push({ id: pageId, type: 'page', label: title, props: { title, space, updated: iso(updated), demo: true } });
    edges.push({ src: pageId, dst: `space:${space}`, rel: 'IN_SPACE', weight: 1 });
    for (const [p, rel, count] of contributors) edges.push({ src: pid(p), dst: pageId, rel, weight: count, lastAt: iso(updated) });
    for (const k of links) edges.push({ src: pageId, dst: `issue:${k}`, rel: 'LINKS', weight: 1 });
  }
  for (const s of spaces) nodes.push({ id: `space:${s}`, type: 'space', label: s, props: {} });

  return { nodes, edges };
}
