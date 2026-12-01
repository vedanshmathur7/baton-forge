# Baton: Privacy Policy

_Last updated: 2 December 2026_

Baton is a Forge app for Jira and Confluence. It runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It sends no data to servers outside Atlassian.

## What Baton stores
To build its context graph, Baton stores the following inside your site's own Forge storage (Forge SQL and Forge Key-Value Store):

- **People:** Atlassian account IDs, display names and avatar URLs of users who appear on Jira issues or Confluence pages.
- **Work items:**
  - Jira: issue keys, summaries, status, priority, due dates, components, labels and epic links.
  - Confluence: page IDs, titles and last-updated dates.
- **Activity links:** who is assigned to, reported, commented on, was mentioned in, or transitioned an issue. Who authored or edited a page. Counts and latest timestamps only. Comment and page bodies are not stored, except a short excerpt (≤200 characters) of a comment that mentions someone and is still waiting for a reply.
- **Handovers:** the handover plans you publish, and an audit log of the changes Baton made (who, what, when).

## How it is used
The data is used only to show handover packs, successor suggestions, bus-factor insights and Rovo/MCP answers to users of your site.

Every read is permission-filtered as the current user: people only see issues and pages they can already open in Jira or Confluence.

## Where it lives and for how long
- **Location:** data stays in Atlassian-hosted Forge storage for your installation.
- **Refresh:** it is refreshed by an hourly sync.
- **Deletion:** it is deleted when the app is uninstalled.

Baton does not sell or share data with third parties, and does not use external AI services. AI answers come from Atlassian Rovo.

## Contact
Questions or deletion requests: open an issue at https://github.com/vedanshmathur7/baton-forge/issues
