# Insider Ledger privacy policy

Last updated: 6 December 2026

Insider Ledger is an Atlassian Forge app. It helps a company keep a list of the people who had access to work it
has flagged as inside information. This page says what the app stores, where, who can see it, and for how long.

## Where the data lives

Everything the app stores stays in Atlassian's Forge platform, in the app's storage for your Atlassian site. The
app makes no outbound calls: it sends nothing to the developer or to any other service, and it uses no external
servers, analytics or trackers. The developer of Insider Ledger cannot read your app's data.

The data's location follows Forge's data residency for your site.

## What it stores

Only about work that an officer has flagged as inside information, and the people around it:

- **Flagged work:** the matter's codename and description, and each flagged Jira issue or Confluence page (its ID,
  key and title).
- **People outside Atlassian an officer adds** (for example outside counsel or auditors): the name, firm, role and
  work phone the officer types. Name and firm are part of the record; the work phone is kept only for the export.
- **People on a list:** Atlassian account IDs and display names; when each person was notified, first opened the
  work, acknowledged the notice and stopped having access; who brought them in, and the reason that person typed.
- **Reminders and tasks:** when an officer sends a reminder, Jira emails the person; the app records who was reminded
  and when. When an officer raises a task about people who can open the work without being on the list, Jira keeps
  the task (with those names) like any other issue; the app records only the task key and how many people it named.
- **Evidence of opens:** the time and how an open was seen (the app's check when the page opened, or Jira's and
  Confluence's own view events), and check-ins by AI agents acting for a person.
- **The record:** every change above as an entry in a hash-chained ledger, and the seal written when a matter
  closes. The seal is also copied to the flagged issue or page (a property and a comment).
- **Settings:** the list of compliance officers, the rules that suggest candidates, the company name and address an
  officer types for export headers, and the app's switches, with a history of every change.
- **Sample incidents:** simulated people, marked as simulated, only on sample incidents.

## What it reads but does not keep, and the one exception

About work that is not flagged, the app keeps nothing, with one exception: **suggestions**.

- **Suggestions.** When an issue is created, or its summary, priority, type, labels or components change, the app
  reads those fields and runs its suggestion rules. If the rules match, it keeps a suggestion until an officer
  flags the issue or dismisses the suggestion: the issue's ID and key, which rules matched (for example "Summary
  mentions 'breach'"), a score, and the officer's decision and note. If the rules do not match, nothing is kept.
  An officer sees a suggestion only for an issue they can open themselves.
- **Opens.** When unflagged work opens, the app's in-page check does not call the app at all. Jira's and
  Confluence's view events still reach the app, which checks whether the item is flagged and discards the event
  without storing anything.
- **Confluence pages.** Only while at least one matter is open, the app reads the text of a page when it is
  created or edited, to see whether it links to a flagged issue. A page that does not link to one is not kept.
  Other issue edits (description, status, assignee and so on) never reach the app.

## Who can see it

- **Compliance officers** see the lists, the record and the exports. A Jira administrator becomes the first officer
  when they open the app; officers add others.
- **Everyone else** sees only their own status: the notice on flagged work, and their own matters.
- **Rovo agent and MCP tools.** If Rovo or MCP is enabled on your site, the agent answers officers from the record,
  and anyone else only about themselves. Over MCP, a person can only ever get their own status.
- **The developer** sees only Forge's operational logs and metrics. The app's logs contain no names, account IDs,
  emails, codenames or issue keys.

## How long it is kept

The ledger is append-only: entries are never changed or deleted while the app is installed; corrections are new
entries. Exports you download (CSV, JSON, HTML) are yours to keep and protect. Uninstalling the app deletes its
storage under Forge's rules, so export what you need first. If an officer chooses a project for sealed records, each
matter gets a record issue in that project: while it is open, a daily comment holds the record's entry count and
last hash (no names); when it is sealed, its three files are attached. Jira keeps that issue like any other.
Settings changes (officers, company details, switches) are recorded with who made them and when.

## Your choices

The company using the app decides what goes on its insider lists and answers requests from the people on them. To
correct an entry, an officer adds a correction; to stop recording, an officer closes the matter or the app is
uninstalled.

## Contact

Questions about privacy: open an issue in the project's repository (please do not include personal details or
anything about flagged work), or use the contact details on the app's Marketplace listing.

Insider Ledger is a record-keeping aid. It does not give legal advice.
