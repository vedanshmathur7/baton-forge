<div align="center">

# Baton

**Hand over work and knowledge, so nothing gets dropped.**

An Atlassian Forge app for Jira and Confluence: handover packs, explainable successors, fire drills, a Bus-Factor Radar, a Rovo agent and MCP tools.

<img src="docs/media/baton-teaser.gif" alt="Baton demo" width="860">

▶ **Demo video:** [youtu.be/3dEhKEpP03I](https://youtu.be/3dEhKEpP03I) · Built for **Codegeist 2026** · Category: **Apps for Business Teams**

`Atlassian Forge` · `Rovo agent + actions` · `rovo:mcp` · `Teamwork Graph` · `Forge SQL` · `Runs on Atlassian`

</div>

---

## The problem
Priya goes on leave tomorrow. She has 8 open issues, and 4 people are waiting on her reply. She wrote the only runbook for payment retries, and every release goes through her.

When she's gone, that context goes too. Tickets stall, questions go unanswered, and "only Priya knew that" turns into an incident. Every team on Jira and Confluence lives this, and nobody sees it coming.

## What Baton does
| | |
|---|---|
| **Bus-Factor Radar** | Shows which epics and components depend on one person, and who the backup is. Fix it *before* anyone leaves. |
| **Fire drill** | *"What breaks if Sara is gone tomorrow?"* Shows which areas would have nobody left who knows them, who to train as backup and why, and the open issue to pair on. One click asks the backup in a Jira comment. The team gets one number: how many areas survive losing any one person. |
| **Handover wizard** | Pick who and why. Baton finds everything they hold: **open work** (by urgency), **people waiting on them** (unanswered @mentions, pending approvals), **knowledge only they hold** (sole-maintainer and stale pages), **recurring duties** (learned from workflow history) and **who to ask**. Every item says *why* it's there. |
| **Explainable successors** | Each item gets a suggested owner with a confidence label and plain reasons ("worked on 9 related items · same team"). It uses a **Teamwork Graph** team boost, never suggests people who are away, balances near-ties, and warns when one person would inherit too much. |
| **One-click publish** | Reassigns issues, tells everyone who was waiting who's picking up, and writes a **Confluence handover page**. Changes are made as you and audit-logged. |
| **Handover tracker** | After publishing, see what each new owner has actually picked up, from their Jira and Confluence activity. It doubles as a catch-up for the person coming back. |
| **Rovo agent "Baton"** | *"What is Priya handing over to me?"* · *"Who knows the ledger?"* · *"Whose absence would hurt us most?"* Answers cite issues and pages. |
| **MCP tools** | The same five tools work in Claude, Cursor or any MCP client, with an open-source [`skill/SKILL.md`](skill/SKILL.md). |

<p align="center"><img src="docs/media/fire-drill.jpg" width="98%"></p>
<p align="center"><img src="docs/media/review.jpg" width="49%"> <img src="docs/media/waiting.jpg" width="49%"></p>

## How it works
<p align="center"><img src="docs/media/architecture.jpg" width="860"></p>

- **Context graph in Forge SQL.**
  - Nodes: people, issues, pages, components, labels.
  - Edges: typed and weighted (assigned, commented, mentioned, transitioned, authored, edited), with a last-activity timestamp.
  - It is built by an hourly sync in each installation. A deterministic engine does the ranking; Rovo only writes language.
- **Runs on Atlassian.** No external servers and no data egress. Forge reports the app as eligible for the Runs on Atlassian program.
- **Permission-aware.** The graph is built `asApp`, and every read is filtered `asUser`. People only see issues and pages they can already open, and the UI says when items were hidden.
- **Privacy.** Hourly personal-data reporting erases closed accounts from the graph and the audit trail. See [PRIVACY.md](PRIVACY.md).

### Forge modules used
`jira:globalPage` · `jira:dashboardGadget` · `rovo:agent` · `action` ×5 · `rovo:mcp` · `sql` · `consumer` (async sync) · `scheduledTrigger` (hourly sync + privacy reporting) · `trigger` (install/upgrade migrations). APIs: Jira REST, Confluence REST v2, **Teamwork Graph** (`atlassianUserInTeams`, `atlassianTeamMembers`).

## Try it
1. Install Baton with the installation link (Jira **and** Confluence).
   If the site picker says "No options", your site has only one of the two: add Confluence (free), or remove `&product=confluence` from the link to install on Jira only.
2. Open **Jira → Apps → Baton**. On an empty site, click **Load demo team** (Northwind Labs, 7 people). On a real site, click **Scan this site**. It also syncs hourly.
3. Click **Run a fire drill** to see who the team depends on most. Pick *Sara Khan (demo)* if it opens on someone else. Then **Start a handover** → *Priya Sharma* → review → choose successors → **Publish** → **See who has what**.
4. In **Rovo**, pick the **Baton** agent and ask *"Where is our bus-factor risk?"*
5. MCP (optional): an admin enables **Admin → Apps → Connected apps → baton → Tools** on both installs. Then:
   ```bash
   claude mcp add --transport http baton https://mcp.atlassian.com/forge/c8b2b867-afed-44c1-a193-44070c4b8c31
   ```

## Develop
```bash
npm install
npm test                 # 18 engine tests on the demo graph
forge deploy -e development
forge install -e development --product jira --site <site>.atlassian.net
forge install -e development --product confluence --site <site>.atlassian.net
```

```
src/engine/     graph model, handover pack, successor ranking, balancing, bus factor, fire drill, progress, who-knows (pure, tested)
src/sync/       Jira + Confluence → graph (comments, mentions, changelog, page versions, links)
src/store/      Forge SQL schema/migrations, permission filter, privacy erasure
src/twg/        Teamwork Graph client (teams, team members)
src/services/   publish: reassign, hand-off comments, Confluence page, audit
src/frontend/   UI Kit: home + radar + 4-step wizard, dashboard gadget
prompts/        Rovo agent prompt
skill/          SKILL.md for external agents using the MCP tools
```

MIT © 2026 Vedansh Mathur
