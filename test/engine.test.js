import test from 'node:test';
import assert from 'node:assert/strict';
import { Graph } from '../src/engine/graph.js';
import { buildHandover } from '../src/engine/handover.js';
import { busFactor, whoKnows, personContext } from '../src/engine/insights.js';
import { rankSuccessors } from '../src/engine/successor.js';
import { buildDemoGraph } from '../src/demo/northwind.js';

const NOW = Date.parse('2026-12-10T10:00:00Z');
const g = new Graph(buildDemoGraph(NOW));
const PRIYA = 'person:demo-priya';

test('handover finds Priya’s open work, most urgent first', () => {
  const h = buildHandover(g, PRIYA, { now: NOW });
  const keys = h.sections.openWork.map((i) => i.key);
  assert.ok(keys.includes('NW-3') && keys.includes('NW-19'));
  assert.ok(!keys.includes('NW-16'), 'done issues are not handed over');
  assert.equal(h.sections.openWork[0].key, 'NW-3', 'overdue Highest bug comes first');
  assert.ok(h.sections.openWork[0].reasons.some((r) => r.startsWith('overdue')));
});

test('hidden commitments include unanswered mentions and the pending approval', () => {
  const h = buildHandover(g, PRIYA, { now: NOW });
  const kinds = h.sections.hiddenCommitments.map((i) => `${i.kind}:${i.key}`);
  assert.deepEqual(new Set(kinds), new Set(['approval:NW-25', 'waiting:NW-20', 'waiting:NW-6', 'waiting:NW-24']));
});

test('knowledge flags sole-maintainer and stale pages', () => {
  const h = buildHandover(g, PRIYA, { now: NOW });
  const runbook = h.sections.knowledge.find((k) => k.title.startsWith('Runbook'));
  assert.ok(runbook.sole && runbook.stale);
  assert.ok(!h.sections.knowledge.some((k) => k.title.startsWith('Support macros')), 'minor edits are not knowledge');
});

test('recurring duty: Priya runs releases', () => {
  const h = buildHandover(g, PRIYA, { now: NOW });
  assert.ok(h.sections.recurringDuties.some((d) => d.title.includes('Release')), JSON.stringify(h.sections.recurringDuties));
});

test('successor for billing work is Arjun, not the departing person or the new joiner', () => {
  const s = rankSuccessors(g, 'issue:NW-2', PRIYA, { now: NOW });
  assert.equal(s[0].name, 'Arjun Mehta');
  assert.ok(s[0].reasons.length >= 1);
  assert.ok(!s.some((x) => x.personId === PRIYA));
});

test('bus factor marks billing as high risk on Priya and auth on Sara', () => {
  const areas = busFactor(g, { now: NOW });
  const billing = areas.find((a) => a.label === 'billing');
  const auth = areas.find((a) => a.label === 'auth');
  assert.equal(billing.top.name, 'Priya Sharma');
  assert.equal(auth.top.name, 'Sara Khan');
  assert.equal(auth.risk, 'high');
});

test('who knows ledger → Priya then Arjun', () => {
  const r = whoKnows(g, 'ledger', { now: NOW });
  assert.deepEqual(r.people.slice(0, 2).map((p) => p.name), ['Priya Sharma', 'Arjun Mehta']);
});

test('person context lists owned areas', () => {
  const c = personContext(g, PRIYA, { now: NOW });
  assert.ok(c.work.length > 5);
  assert.ok(c.ownsAreas.length >= 1);
});

test('bots never appear as collaborators, successors or people waiting', () => {
  const data = buildDemoGraph(NOW);
  data.nodes.push({ id: 'person:bot', type: 'person', label: 'Automation for Jira', props: { bot: true } });
  data.edges.push({ src: 'person:bot', dst: 'issue:NW-2', rel: 'COMMENTED', weight: 9, lastAt: new Date(NOW).toISOString() });
  data.edges.push({ src: 'person:demo-priya', dst: 'issue:NW-23', rel: 'MENTIONED', weight: 1, lastAt: new Date(NOW).toISOString(), props: { unanswered: true, by: 'person:bot' } });
  const g2 = new Graph(data);
  const h = buildHandover(g2, PRIYA, { now: NOW });
  assert.ok(!h.sections.collaborators.some((c) => c.nodeId === 'person:bot'));
  assert.ok(!h.sections.hiddenCommitments.some((c) => c.key === 'NW-23'));
  assert.ok(!rankSuccessors(g2, 'issue:NW-2', PRIYA, { now: NOW }).some((s) => s.personId === 'person:bot'));
});

test('same-team boost (Teamwork Graph) can promote a teammate and is explained', () => {
  const base = rankSuccessors(g, 'issue:NW-12', PRIYA, { now: NOW });
  const lastName = base[base.length - 1].personId;
  const boosted = rankSuccessors(g, 'issue:NW-12', PRIYA, { now: NOW, teammates: new Set([lastName]) });
  const b = boosted.find((x) => x.personId === lastName);
  assert.ok(b.reasons.includes('same team'));
  assert.ok(b.score > base.find((x) => x.personId === lastName).score);
});

test('very old overdue dates read as years, not hundreds of days', () => {
  const data = buildDemoGraph(NOW);
  data.nodes.find((n) => n.id === 'issue:NW-3').props.due = new Date(NOW - 400 * 864e5).toISOString();
  const h = buildHandover(new Graph(data), PRIYA, { now: NOW });
  assert.ok(h.sections.openWork.find((i) => i.key === 'NW-3').reasons.includes('overdue 1y+'));
});

test('people who are away are never suggested as successors', () => {
  const h = buildHandover(g, PRIYA, { now: NOW, away: ['person:demo-arjun'] });
  const all = h.sections.openWork.flatMap((i) => i.successors.map((s) => s.personId));
  assert.ok(all.length > 0 && !all.includes('person:demo-arjun'));
});

test('balance() hands near-ties to the runner-up once the top match holds their share', async () => {
  const { balance } = await import('../src/engine/handover.js');
  const mk = (n, alt) => ({ id: `i${n}`, urgency: 10 - n, successors: [{ personId: 'a', name: 'Ann', score: 0.6, reasons: ['x'] }, { personId: 'b', name: 'Bob', score: alt, reasons: ['y'] }] });
  const items = [mk(1, 0.55), mk(2, 0.55), mk(3, 0.55), mk(4, 0.55), mk(5, 0.2)];
  balance(items, { share: 0.4 }); // cap = max(3, 2) = 3
  const tops = items.map((i) => i.successors[0].name);
  assert.deepEqual(tops.slice(0, 3), ['Ann', 'Ann', 'Ann']);
  assert.equal(tops[3], 'Bob', 'near-tie goes to the runner-up');
  assert.ok(items[3].successors[0].reasons.some((r) => r.startsWith('balances workload')));
  assert.equal(tops[4], 'Ann', 'a weak runner-up (gap > 0.15) is never forced');
});
