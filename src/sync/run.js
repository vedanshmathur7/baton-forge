import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { searchIssues, collectIssue } from './jira.js';
import { recentPages, collectPage } from './confluence.js';
import { upsertNodes, replaceEdgesFor } from '../store/db.js';

// Builds/refreshes the context graph. Runs in the async consumer (up to 15 minutes).
// Progress is written to KVS so the UI can show "Scanned 214 issues and 31 pages…".

export const STATUS_KEY = 'sync-status';

async function siteUrl() {
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`);
  return res.ok ? (await res.json()).baseUrl : undefined;
}

async function progress(patch) {
  const cur = (await kvs.get(STATUS_KEY)) || {};
  await kvs.set(STATUS_KEY, { ...cur, ...patch, updatedAt: new Date().toISOString() });
}

export async function runSync({ projects = [], days = 180 } = {}) {
  await progress({ state: 'running', issues: 0, pages: 0, error: null, startedAt: new Date().toISOString() });
  try {
    const base = await siteUrl();
    const scope = projects.length ? `project in (${projects.map((p) => `"${p}"`).join(',')}) AND ` : '';
    const jql = `${scope}updated >= -${days}d ORDER BY updated DESC`;

    const keys = new Set();
    let issues = 0;
    for await (const issue of searchIssues(jql)) {
      const { itemId, nodes, edges } = await collectIssue(issue, base);
      await upsertNodes(nodes);
      await replaceEdgesFor(itemId, edges);
      keys.add(issue.key);
      if (++issues % 20 === 0) await progress({ issues });
    }
    await progress({ issues });

    let pages = 0;
    const pagePeople = new Set();
    for await (const page of recentPages()) {
      const { itemId, nodes, edges } = await collectPage(page, base, keys);
      await upsertNodes(nodes);
      await replaceEdgesFor(itemId, edges);
      for (const e of edges) if (e.src.startsWith('person:')) pagePeople.add(e.src.slice(7));
      if (++pages % 10 === 0) await progress({ pages });
    }

    // Confluence only gives accountIds: resolve names so people show up properly.
    for (const accountId of pagePeople) {
      const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
      if (!res.ok) continue;
      const u = await res.json();
      await upsertNodes([{ id: `person:${accountId}`, type: 'person', label: u.displayName, props: { avatar: u.avatarUrls?.['48x48'], active: u.active !== false, bot: Boolean(u.accountType && u.accountType !== 'atlassian') } }]);
    }
    await progress({ state: 'done', issues, pages, finishedAt: new Date().toISOString() });
  } catch (e) {
    console.error('sync failed', e);
    await progress({ state: 'error', error: String(e.message || e) });
    throw e;
  }
}
