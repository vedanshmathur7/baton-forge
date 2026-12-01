import api, { route } from '@forge/api';

// Confluence pages → page nodes, AUTHORED/EDITED edges (from version history) and LINKS to
// Jira issues mentioned in the page body.

const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;

export async function* recentPages({ max = 300 } = {}) {
  let next = route`/wiki/api/v2/pages?limit=50&sort=-modified-date&body-format=storage`;
  let seen = 0;
  while (next) {
    const res = await api.asApp().requestConfluence(next, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      // Confluence may not be installed for this app; the graph still works with Jira alone.
      console.warn(`Confluence pages fetch failed: ${res.status}`);
      return;
    }
    const data = await res.json();
    for (const p of data.results || []) {
      yield p;
      if (++seen >= max) return;
    }
    const cursor = data._links?.next?.match(/cursor=([^&]+)/)?.[1];
    next = cursor ? route`/wiki/api/v2/pages?limit=50&sort=-modified-date&body-format=storage&cursor=${decodeURIComponent(cursor)}` : null;
  }
}

async function versions(pageId) {
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions?limit=100`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  return (await res.json()).results || [];
}

export async function collectPage(p, siteUrl, knownIssueKeys) {
  const id = `page:${p.id}`;
  const nodes = [
    {
      id,
      type: 'page',
      label: p.title,
      props: {
        title: p.title,
        space: p.spaceId,
        updated: p.version?.createdAt,
        url: siteUrl && p._links?.webui ? `${siteUrl}/wiki${p._links.webui}` : undefined,
      },
    },
    { id: `space:${p.spaceId}`, type: 'space', label: String(p.spaceId), props: {} },
  ];
  const edges = [{ src: id, dst: `space:${p.spaceId}`, rel: 'IN_SPACE', weight: 1 }];

  if (p.authorId) edges.push({ src: `person:${p.authorId}`, dst: id, rel: 'AUTHORED', weight: 1, lastAt: p.createdAt });

  const edits = new Map();
  for (const v of await versions(p.id)) {
    if (!v.authorId) continue;
    const who = `person:${v.authorId}`;
    const cur = edits.get(who) || { n: 0, last: v.createdAt };
    edits.set(who, { n: cur.n + 1, last: v.createdAt > cur.last ? v.createdAt : cur.last });
  }
  for (const [src, v] of edits) edges.push({ src, dst: id, rel: 'EDITED', weight: v.n, lastAt: v.last });

  const body = p.body?.storage?.value || '';
  const keys = new Set(`${p.title} ${body}`.match(ISSUE_KEY) || []);
  for (const k of keys) if (!knownIssueKeys || knownIssueKeys.has(k)) edges.push({ src: id, dst: `issue:${k}`, rel: 'LINKS', weight: 1 });

  return { itemId: id, nodes, edges };
}
