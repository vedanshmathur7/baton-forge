import api, { route } from '@forge/api';

// The graph is built asApp, so reads are filtered asUser: a viewer only sees issues and pages
// they can open themselves. Demo nodes are always visible.

const isDemo = (id) => id.includes('demo-') || id.startsWith('issue:NW-');

async function visibleIssueKeys(keys) {
  const visible = new Set();
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql: `key in (${chunk.map((k) => `"${k}"`).join(',')})`, fields: ['summary'], maxResults: 100 }),
    });
    if (!res.ok) {
      console.warn('[baton:perm] jira check failed', res.status, (await res.text()).slice(0, 300));
      continue;
    }
    for (const is of (await res.json()).issues || []) visible.add(is.key);
  }
  return visible;
}

async function visiblePageIds(ids) {
  const visible = new Set();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages?id=${chunk.join(',')}&limit=50`, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      console.warn('[baton:perm] confluence check failed', res.status, (await res.text()).slice(0, 300));
      continue;
    }
    const results = (await res.json()).results || [];
    if (results.length < chunk.length) {
      const got = new Set(results.map((p) => String(p.id)));
      console.warn('[baton:perm] confluence returned', results.length, 'of', chunk.length, 'missing:', chunk.filter((id) => !got.has(id)).join(','));
    }
    for (const p of results) visible.add(String(p.id));
  }
  return visible;
}

// Returns a predicate (nodeId) => boolean for the current user.
export async function viewerFilter(nodeIds) {
  const issueKeys = [...new Set(nodeIds.filter((id) => id.startsWith('issue:') && !isDemo(id)).map((id) => id.slice(6)))];
  const pageIds = [...new Set(nodeIds.filter((id) => id.startsWith('page:') && !isDemo(id)).map((id) => id.slice(5)))];
  const [keys, pages] = await Promise.all([
    issueKeys.length ? visibleIssueKeys(issueKeys) : new Set(),
    pageIds.length ? visiblePageIds(pageIds) : new Set(),
  ]);
  return (id) => {
    if (isDemo(id)) return true;
    if (id.startsWith('issue:')) return keys.has(id.slice(6));
    if (id.startsWith('page:')) return pages.has(id.slice(5));
    return true;
  };
}

// Removes items the viewer cannot see from a handover pack.
export async function filterHandover(h) {
  const ids = Object.values(h.sections).flat().map((i) => i.nodeId).filter(Boolean);
  const can = await viewerFilter(ids);
  let hidden = 0;
  for (const k of Object.keys(h.sections)) {
    const before = h.sections[k].length;
    h.sections[k] = h.sections[k].filter((i) => !i.nodeId || !(i.nodeId.startsWith('issue:') || i.nodeId.startsWith('page:')) || can(i.nodeId));
    hidden += before - h.sections[k].length;
  }
  h.hiddenForPermissions = hidden;
  return h;
}
