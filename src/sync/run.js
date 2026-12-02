import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { searchIssues, collectIssue } from './jira.js';
import { recentPages, collectPage } from './confluence.js';
import { upsertNodes, replaceEdgesForMany } from '../store/db.js';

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

const LAST_FULL_KEY = 'sync-last-success';

// Incremental by default: only issues/pages changed since the last successful sync (with a
// 15-minute overlap). A full rescan happens on the first run or when someone clicks Rescan.
// Writes are batched (see store/db.js), so an hourly sync with no changes costs ~0 SQL requests.
export async function runSync({ projects = [], days = 180, full = false } = {}) {
  const startedAt = new Date();
  const last = full ? null : await kvs.get(LAST_FULL_KEY);
  const sinceMin = last ? Math.ceil((startedAt.getTime() - new Date(last).getTime()) / 60000) + 15 : null;
  await progress({ state: 'running', mode: sinceMin ? 'incremental' : 'full', issues: 0, pages: 0, error: null, startedAt: startedAt.toISOString() });
  try {
    const base = await siteUrl();
    const scope = projects.length ? `project in (${projects.map((p) => `"${p}"`).join(',')}) AND ` : '';
    const window = sinceMin ? `-${sinceMin}m` : `-${days}d`;
    const jql = `${scope}updated >= ${window} ORDER BY updated DESC`;

    const keys = new Set();
    let issues = 0;
    let batch = { nodes: [], items: [] };
    const flush = async () => {
      if (!batch.items.length) return;
      await upsertNodes(batch.nodes);
      await replaceEdgesForMany(batch.items);
      batch = { nodes: [], items: [] };
    };
    for await (const issue of searchIssues(jql)) {
      const { itemId, nodes, edges } = await collectIssue(issue, base);
      batch.nodes.push(...nodes);
      batch.items.push({ itemId, edges });
      keys.add(issue.key);
      if (++issues % 50 === 0) {
        await flush();
        await progress({ issues });
      }
    }
    await flush();
    await progress({ issues });

    let pages = 0;
    const pagePeople = new Set();
    const cutoff = sinceMin ? startedAt.getTime() - sinceMin * 60000 : 0;
    for await (const page of recentPages()) {
      // Pages come newest-first: stop at the first one older than the incremental window.
      if (cutoff && page.version?.createdAt && new Date(page.version.createdAt).getTime() < cutoff) break;
      const { itemId, nodes, edges } = await collectPage(page, base, sinceMin ? null : keys);
      batch.nodes.push(...nodes);
      batch.items.push({ itemId, edges });
      for (const e of edges) if (e.src.startsWith('person:')) pagePeople.add(e.src.slice(7));
      if (++pages % 50 === 0) {
        await flush();
        await progress({ pages });
      }
    }
    await flush();

    // Confluence only gives accountIds: resolve names so people show up properly (one batch).
    const people = [];
    for (const accountId of pagePeople) {
      const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
      if (!res.ok) continue;
      const u = await res.json();
      people.push({ id: `person:${accountId}`, type: 'person', label: u.displayName, props: { avatar: u.avatarUrls?.['48x48'], active: u.active !== false, bot: Boolean(u.accountType && u.accountType !== 'atlassian') } });
    }
    if (people.length) await upsertNodes(people);
    await kvs.set(LAST_FULL_KEY, startedAt.toISOString());
    await progress({ state: 'done', issues, pages, finishedAt: new Date().toISOString() });
  } catch (e) {
    console.error('sync failed', e);
    await progress({ state: 'error', error: String(e.message || e) });
    throw e;
  }
}
