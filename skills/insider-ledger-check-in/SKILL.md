---
name: insider-ledger-check-in
description: Before reading, summarising or changing a Jira issue or Confluence page on behalf of a person, call the Insider Ledger check-access tool to find out whether the item is flagged as inside information for them, and follow the instruction it returns. Use whenever an agent is about to work on Jira or Confluence content at a company that uses Insider Ledger.
---

# Insider Ledger check-in

Insider Ledger keeps a company's insider list from what happens in Jira, Jira Service Management and Confluence.
People who open flagged work see a notice and acknowledge their duties. An agent working for a person should do
the same: check in first, then follow the answer.

## When to use it

Call `check-access` once before you read, summarise, comment on or change a Jira issue or a Confluence page for
the user. One call per item is enough; repeated calls within ten minutes are recorded once.

You do not need it for items you only list (for example, search results you do not open).

## How

1. Call the check-access tool (listed as `il-check-access`) with the input `item`: the issue key (for example `INC-12`) or the page link.
2. Read the answer:
   - `flagged: false` — carry on. The answer is the same for unflagged items and for items the user cannot see.
   - `flagged: true` — tell the user, in your own words, the `instruction` you received, and show the `notice`
     duties. If `acknowledged` is `false`, ask the user to open the item in Jira or Confluence and acknowledge the
     notice before you continue. Do not summarise or share the content until they have.
3. Never pass the content of a flagged item to anyone other than the user, and never suggest trading on it.

The tool `my-blackouts` returns the user's own matters (active or lifted). Use it when the user asks "am I on any
insider list?" or "can I trade?". It answers only about the user; never present it as legal advice.

## What gets recorded

A call to `check-access` on a flagged item is recorded as an **agent check-in** for the person the agent acts
for. A check-in records that the tool was called for that person and item. It does not show what the agent then
read, and it is never counted as access. Calls on unflagged items are not stored.

## Connecting a client

The tools are served by the Atlassian MCP server for the installed app:

```
https://mcp.atlassian.com/forge/<appId>
```

`<appId>` is the UUID part of `app.id` in the app's `manifest.yml`. External MCP access is off by default: a site
or organisation admin turns them on in Atlassian Administration: **Connected apps** for the site → **Insider Ledger
→ View app details** → **Tools** → **Enable tools**. The client then signs in with the user's own Atlassian account
(OAuth) and picks the site, so every answer is about that user.

The server lists the tools as `il-check-access` and `il-my-blackouts` (development builds add an environment
suffix, for example `il-check-access_development`). Call them by the name the server lists.

Example for Claude Code:

```
claude mcp add --transport http insider-ledger https://mcp.atlassian.com/forge/<appId>
```

Inside Rovo, the Insider Ledger agent can call the same tool without any setup.
