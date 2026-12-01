# Baton: context handover for Jira and Confluence

When someone goes on leave, leaves, or changes teams, their context leaves with them. Baton passes it on.

- **Handover wizard** (Jira → Apps → Baton). It finds everything a person holds:
  - open work
  - people waiting on a reply
  - pages only they maintain
  - recurring duties
  - who to ask

  It then suggests a successor for each item and explains why. Publishing reassigns the work, tells the people who are waiting, and writes a Confluence handover page.
- **Bus-Factor Radar**: areas where most of the work comes from one person (page + dashboard gadget).
- **Rovo agent "Baton"** and **MCP tools**: `get-handover`, `who-knows`, `bus-factor`, `person-context`. They're available in Rovo chat and in any MCP client.

## How it works
Baton builds a **context graph** in Forge SQL.
- People, issues, pages, components and labels are nodes.
- Typed, weighted edges come from assignments, comments, @mentions, workflow transitions and page edits.

Data never leaves Atlassian. The graph is built `asApp`, and every read is filtered `asUser`.

## Develop
```bash
npm install
npm test               # engine tests on the demo graph
forge register         # once, after forge login
forge deploy && forge install --product jira --site <site>.atlassian.net
forge install --product confluence --site <site>.atlassian.net   # for page context
```
On an empty site, open Baton and click **Load demo team**.
