# Security

## Reporting a vulnerability

Please report security problems privately, through **GitHub's private vulnerability reporting** for this
repository (the **Security** tab, then **Report a vulnerability**). Do not open a public issue, and do not include
real personal data or details of flagged work in a report. You will get an acknowledgment, and a fix is released
as a new app version that Forge rolls out to every installation.

## How the app is built to be safe

- **Runs on Atlassian.** Code, storage and processing stay on Atlassian's Forge platform. The app makes no
  outbound calls and holds no keys or secrets.
- **Identity from the platform.** Who is calling always comes from the Forge context on the server, never from
  the browser. Every resolver and action checks the caller's role: compliance officers see lists; everyone else
  sees only their own status.
- **No access by browsing.** Someone who cannot see an issue or page gets the same answer as for unflagged work,
  so the app cannot be used to find out what is flagged.
- **Append-only record.** Each matter's ledger is hash-chained. Verification checks the chain, the seal copied to
  the flagged issue or page outside the app's database, and the evidence digest. An offline verifier
  (`tools/verify.html`) runs the same checks in any browser.
- **No personal data in logs.** Errors are logged without names, account IDs, emails, codenames or issue keys.
- **Almost nothing about unflagged work.** The only thing kept about an item that is not flagged is a suggestion
  (its key, the rules that matched, a score) when it matches the rules, until an officer flags or dismisses it.
  Officers see suggestions only for issues they can open. Issue edits that cannot change a suggestion are
  filtered out before they reach the app, and page text is read only while a matter is open.
- **Developer tools are off in production.** The development endpoints answer only where a development-only
  variable is set, and release builds leave them out of the manifest (`tools/release.mjs`).

## Permissions and why each is needed

| Scope | Used for |
|---|---|
| `storage:app` | Settings: the officers, the suggestion rules, the export header, the sample incidents created. |
| `read:jira-work` | Reading flagged issues, their history (assignees, commenters, changes) for people who had access before the flag, their links and sub-tasks, who can open them, the fields the suggestion rules look at, and the app's own issue property. Jira's view, mention and assignment events. |
| `write:jira-work` | Writing the app's property on flagged issues (so the status panel shows only there), the internal comment that carries the seal, and the issues a sample incident creates. |
| `read:jira-user` | Display names of people on a list, and the administrator check that makes the first compliance officer. |
| `read:confluence-content.summary` | Confluence's page view and page change events. |
| `read:page:confluence` | Reading flagged pages, their versions (authors and editors before the flag) and their links to flagged issues. |
| `write:page:confluence` | Writing the app's property on flagged pages (so the byline shows only there). |
| `write:comment:confluence` | The footer comment that carries the seal on a flagged page. |

The Forge SQL module holds the ledger. The Marketplace build of the app is Jira only and asks for no Confluence
scopes.

## Dependencies

The app depends only on Atlassian's Forge packages and React. `npm audit` reports advisories in packages that the
Forge SDK itself pulls in (for example ProseMirror's paste handling, used by Atlassian's rich-text tooling, which
this app does not use). They are tracked and the Forge packages are updated as Atlassian releases fixes.
