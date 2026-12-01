import api, { route } from '@forge/api';

// Turns Jira issues (+ comments + changelog) into graph nodes and edges.
// Runs asApp inside the async sync worker; results are filtered per viewer at read time
// (see src/store/permissions.js), so nobody sees work they could not open in Jira.

const FIELDS = ['summary', 'status', 'assignee', 'reporter', 'priority', 'duedate', 'updated', 'components', 'labels', 'parent', 'issuetype', 'project', 'comment'];

export async function* searchIssues(jql, { pageSize = 100, max = 2000 } = {}) {
  let nextPageToken;
  let seen = 0;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql, fields: FIELDS, maxResults: pageSize, nextPageToken }),
    });
    if (!res.ok) throw new Error(`Jira search failed: ${res.status} ${await res.text()}`);
    const data = await res.json();
    for (const issue of data.issues || []) {
      yield issue;
      if (++seen >= max) return;
    }
    nextPageToken = data.isLast ? undefined : data.nextPageToken;
  } while (nextPageToken);
}

async function changelog(key) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/changelog?maxResults=100`);
  if (!res.ok) return [];
  return (await res.json()).values || [];
}

function mentionsIn(adf, out = new Set()) {
  if (!adf || typeof adf !== 'object') return out;
  if (adf.type === 'mention' && adf.attrs?.id) out.add(adf.attrs.id);
  for (const c of adf.content || []) mentionsIn(c, out);
  return out;
}

function adfText(adf, out = []) {
  if (!adf || typeof adf !== 'object') return out;
  if (adf.type === 'text' && adf.text) out.push(adf.text);
  for (const c of adf.content || []) adfText(c, out);
  return out;
}

const person = (u) => (u?.accountId ? { id: `person:${u.accountId}`, type: 'person', label: u.displayName, props: { avatar: u.avatarUrls?.['48x48'], active: u.active !== false, bot: Boolean(u.accountType && u.accountType !== 'atlassian') } } : null);

// Returns { nodes, edgesByItem } for one issue.
export async function collectIssue(issue, siteUrl) {
  const f = issue.fields;
  const id = `issue:${issue.key}`;
  const nodes = [];
  const edges = [];
  const addPerson = (u) => {
    const p = person(u);
    if (p) nodes.push(p);
    return p?.id;
  };

  nodes.push({
    id,
    type: 'issue',
    label: `${issue.key} ${f.summary}`,
    props: {
      key: issue.key,
      summary: f.summary,
      issueType: f.issuetype?.name,
      status: f.status?.name,
      statusCategory: f.status?.statusCategory?.key,
      priority: f.priority?.name,
      due: f.duedate ? new Date(f.duedate).toISOString() : null,
      updated: f.updated,
      project: f.project?.key,
      url: siteUrl ? `${siteUrl}/browse/${issue.key}` : undefined,
    },
  });

  const assignee = addPerson(f.assignee);
  if (assignee) edges.push({ src: assignee, dst: id, rel: 'ASSIGNED', weight: 1, lastAt: f.updated });
  const reporter = addPerson(f.reporter);
  if (reporter) edges.push({ src: reporter, dst: id, rel: 'REPORTED', weight: 1, lastAt: f.created || f.updated });

  if (f.parent && (f.parent.fields?.issuetype?.name === 'Epic' || f.parent.fields?.issuetype?.hierarchyLevel === 1)) {
    edges.push({ src: id, dst: `issue:${f.parent.key}`, rel: 'IN_EPIC', weight: 1 });
  }
  for (const c of f.components || []) {
    const cid = `component:${f.project?.key}/${c.name}`;
    nodes.push({ id: cid, type: 'component', label: c.name, props: { project: f.project?.key } });
    edges.push({ src: id, dst: cid, rel: 'HAS_COMPONENT', weight: 1 });
  }
  for (const l of f.labels || []) {
    nodes.push({ id: `label:${l}`, type: 'label', label: l, props: {} });
    edges.push({ src: id, dst: `label:${l}`, rel: 'HAS_LABEL', weight: 1 });
  }

  // Comments → COMMENTED (count + latest) and MENTIONED (with "unanswered" detection).
  const comments = (f.comment?.comments || []).slice().sort((a, b) => a.created.localeCompare(b.created));
  const commented = new Map();
  const lastCommentBy = new Map();
  for (const c of comments) {
    const author = addPerson(c.author);
    if (!author) continue;
    const cur = commented.get(author) || { n: 0, last: c.created };
    commented.set(author, { n: cur.n + 1, last: c.created });
    lastCommentBy.set(author, c.created);
  }
  for (const [src, v] of commented) edges.push({ src, dst: id, rel: 'COMMENTED', weight: v.n, lastAt: v.last });

  const mentions = new Map();
  for (const c of comments) {
    const by = c.author?.accountId ? `person:${c.author.accountId}` : null;
    for (const acc of mentionsIn(c.body)) {
      const target = `person:${acc}`;
      if (target === by) continue;
      mentions.set(target, { at: c.created, by, excerpt: adfText(c.body).join(' ').slice(0, 200) });
    }
  }
  for (const [target, m] of mentions) {
    const replied = (lastCommentBy.get(target) || '') > m.at;
    edges.push({ src: target, dst: id, rel: 'MENTIONED', weight: 1, lastAt: m.at, props: { unanswered: !replied, by: m.by, excerpt: m.excerpt } });
  }

  // Changelog → TRANSITIONED (who moves this issue through the workflow).
  const moves = new Map();
  for (const h of await changelog(issue.key)) {
    if (!h.items?.some((i) => i.field === 'status')) continue;
    const who = addPerson(h.author);
    if (!who) continue;
    const cur = moves.get(who) || { n: 0, last: h.created };
    moves.set(who, { n: cur.n + 1, last: h.created > cur.last ? h.created : cur.last });
  }
  for (const [src, v] of moves) edges.push({ src, dst: id, rel: 'TRANSITIONED', weight: v.n, lastAt: v.last });

  return { itemId: id, nodes, edges };
}
