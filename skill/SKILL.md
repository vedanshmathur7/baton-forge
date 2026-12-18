---
name: baton-handover
description: Use Baton's MCP tools to answer "who holds what" questions in Jira and Confluence. Covers handover packs when someone leaves or goes on leave, who knows a topic, and bus-factor risk. Use when the user asks what someone is working on, who should pick up their work, who knows about X, or where knowledge sits with one person.
---

# Baton: context handover for Jira and Confluence

Baton keeps a permission-aware context graph of who works on what in your Atlassian site. It exposes five MCP tools. Every answer is filtered by the calling user's own Jira/Confluence permissions.

## Tools
| Tool | Use it when | Input |
|---|---|---|
| `baton-get-handover` | Someone is leaving, going on leave, or changing teams; "what is X holding?" | `person`: name, accountId or `me` |
| `baton-who-knows` | "Who knows about billing / NW-12 / the auth component?" | `topic`: issue key, epic, component, label or free text |
| `baton-bus-factor` | "Where are we exposed if someone leaves?" | `project` (optional): Jira project key |
| `baton-fire-drill` | "What breaks if X leaves tomorrow?", "Whose absence would hurt us most?" | `person` (optional): leave empty for the whole team |
| `baton-person-context` | "What does X work on and own?" | `person` |

## How to answer well
1. **Call the tool, never guess.** Baton's data is fresher than anything in your context.
2. **Lead with the answer.** Then give a short list, citing issue keys and page titles with their URLs.
3. **Explain successors in plain words.** Use the reasons Baton returns ("worked on 9 related items · same team"), plus the confidence label.
4. **Respect what's hidden.** If `hiddenBecauseOfPermissions` > 0, mention that some items are hidden. Never try to reveal them.
5. **Don't change anything yourself.** Baton's MCP tools are read-only. To reassign work, send the user to **Jira → Apps → Baton → Start a handover**, where they review and publish.
6. **If the graph is still building,** the tool says so. Ask the user to retry in a minute.

## Example prompts
- "Priya is going on leave tomorrow. What is she holding, and who should take each piece?"
- "Who knows the most about the ledger migration?"
- "What would stall if Sara left tomorrow, and who should we train now?"
- "Show our top bus-factor risks in project NW."

## Setup (Claude Code)
```bash
claude mcp add --transport http baton https://mcp.atlassian.com/forge/c8b2b867-afed-44c1-a193-44070c4b8c31
# then run /mcp inside Claude Code to sign in with your Atlassian account
```
A site admin must first enable **Admin → Apps → Connected apps → Baton → Tools → Expose tools to MCP-compatible apps**.
