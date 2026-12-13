# Insider Ledger

**Who knew, and when — answered at the source.**

Insider Ledger is an Atlassian Forge app for compliance teams at listed companies. When an incident, an issue or a
Confluence page is flagged as inside information, it records who opened the work, who brought whom in and why, and
who acknowledged the trading blackout. When the news is made public it seals the list as a hash-chained record that
anyone can check with a single offline HTML file.

Built for Atlassian Codegeist 2026. Runs on Atlassian: no outbound calls, no external services, no keys.

## What it does

| | |
|---|---|
| **Flag** | An officer flags an issue from its ••• menu, or an issue or page from the console, and gives the matter a codename. Plain rules suggest likely candidates (severity, security labels, words such as "ransomware"); a person always decides. |
| **Capture** | Every open of a flagged item is recorded by an in-page check and corroborated by Jira's and Confluence's own view events. People who worked on the item before the flag are added from its history. |
| **Notice and status** | The first time someone opens flagged work, a notice explains their duties; their acknowledgment goes on the record. Someone who was told but has not opened the work can read the notice and acknowledge from the app page. An officer can have Jira email a private reminder to everyone who has not acknowledged (no comment, nobody else is told; at most once a day each). Afterwards a quiet **Insider Ledger** panel on the issue (a byline on a page) shows their status; officers also see the counts and a link to the register. The panel appears only on flagged work: Jira and Confluence decide that from the item's property, without calling the app. |
| **Spread** | Mentions and assignments record who brought whom in. The person who brought someone in is asked, once, why they needed it. Linked issues, sub-tasks and pages that link to the incident join the matter. A spread map draws it over time: one row per person, a line from whoever brought them in, the running count of recorded access, and **Play** to watch it happen. Click a person (or Tab to them and press Enter) to light up how it reached them: each hand-off, when, and the reason given. |
| **Exposure** | How many people *could* open the work against how many are on the list (real and simulated people counted apart), with the exact people to remove. Copy their names, or raise a Jira task for the project admin from the same screen: the names go in as plain text, so nobody on it is alerted. Looking at Exposure adds to the record only when the figures change. An hourly check notes when someone on the list loses access to the work. |
| **Trade look-back** | Paste trades from a surveillance alert (a name and a UTC time per line). For each, the record answers: had recorded access before the trade, told but not opened, access came later, access had ended, or no record, citing the entries it used. Nothing pasted is stored. |
| **Unexplained access** | People who opened flagged work when nobody brought them in are raised as a question, never an accusation. |
| **People outside Atlassian** | Outside counsel, auditors, forensics and PR firms are on real insider lists too. An officer adds them with their firm, role and work phone, who told them, when and why; their access starts when they were told, and the officer records their written acknowledgment. |
| **Record** | Every entry of the hash chain in one plain sentence, newest first. Mistakes are put right by new entries, each with a reason: take someone off the list, take an item out of the matter, or change when the information was identified. A tamper test changes an entry in a copy and shows which check catches it: the chain for a simple edit, the seal in Jira for a full rewrite. |
| **Close and seal** | Record the announcement, or close without one when the matter turns out not to be inside information (the reason goes on the record); review each person's end time; sign off what the app cannot see (email, chat, calls, board papers, data rooms, advisers' systems: each either not used or everyone told is on the list, and anyone missing can still be added until the seal); seal. End times default to the announcement: someone who lost access to the work may still know it, so a detected loss is shown as a note the officer can choose to use. Anyone who first opened the work after the announcement stays in the record and is left off the list. A late view event still gets an end time before sealing. The seal is copied outside the app: an issue property and an internal comment on the root issue that mentions the officer, so Jira's notification email carries a copy too. The three export files can be kept in a Jira issue in a project only compliance can see, automatically at seal or by hand, so the list outlives the app. With that project set, each open matter also gets a daily anchor there (its entry count and last hash, as a comment), so a rewrite is caught before the seal too. |
| **Export and verify** | The insider list as CSV in the columns of the EU template, the full evidence file as JSON, and a printable summary. Verification runs three checks and includes two tamper tests. The list can also be exported as the record stood at any past time ("what did your list say at 11:20?"), stamped with its entry range and last hash so it can be checked against the full record. |
| **Ask the ledger** | A Rovo agent answers "who had recorded access before 15:00?" and "who brought Lee in, and why?" only from the record, citing the rows it used. |
| **Agent check-ins** | AI agents can call `check-access` (Rovo or MCP) before working on an item; the caller only ever learns their own status. |

## Install

You need to be an admin of the Atlassian site.

1. **[Install Insider Ledger in Jira](https://developer.atlassian.com/console/install/9b91a600-0f86-477f-92d7-058c5716f515?signature=AYABeGC3nyFrN75WYHwc4hokFXkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB9qSMNLEMwl6otxjHeKUZZAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA%2FBnR4RKsaaDO6UKwIBEIA7w8uibs2lyQQUb1REfULmYIoiA6pkJ3G%2BYC6Rk%2F5J1g9%2BXU2ES0%2Bv0zExYU9YWoB%2FODTglC34QNo7Gm8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFx%2BHaI1dytw%2BkJ%2FomY0hWcAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMsTb8LvKkzrTcm5DgAgEQgDv1%2BxObOfIkpMJ4MHcZzMlP26n4nwYbupRw6%2FPpVmwf3Vw6wxCCwQI5FzV1WB72KWhZotYAOs9fFyA8swAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRFYPFaBScqIZ%2FegPprgs4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzppsXntvg09m7KU0ACARCAO9MgUaSkWNQfZgWCG9UxYM2jQ58MaAGHxiE2z7xNy19hhD24EIg0rggTPbbpbb2mQ5TAhnkzbslYQ8fZAgAAAAAMAAAQAAAAAAAAAAAAAAAAACj%2BsySTV9HJykniN%2BfCfKD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKSf%2FS2eY2pEHp%2Fd6js8oqBFfZF95q0lok0tOtv%2FhtMcf65cFs03s1k2AuY6MxJ%2B8KGAFG3Hmgfv71nPQIXY8lwV08%3D&product=jira)** and choose your site. Jira is required, and everything works
   on a Free Jira site.
2. Optional, to flag Confluence pages: **[connect it to Confluence](https://developer.atlassian.com/console/install/9b91a600-0f86-477f-92d7-058c5716f515?signature=AYABeGC3nyFrN75WYHwc4hokFXkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB9qSMNLEMwl6otxjHeKUZZAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDA%2FBnR4RKsaaDO6UKwIBEIA7w8uibs2lyQQUb1REfULmYIoiA6pkJ3G%2BYC6Rk%2F5J1g9%2BXU2ES0%2Bv0zExYU9YWoB%2FODTglC34QNo7Gm8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFx%2BHaI1dytw%2BkJ%2FomY0hWcAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMsTb8LvKkzrTcm5DgAgEQgDv1%2BxObOfIkpMJ4MHcZzMlP26n4nwYbupRw6%2FPpVmwf3Vw6wxCCwQI5FzV1WB72KWhZotYAOs9fFyA8swAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRFYPFaBScqIZ%2FegPprgs4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzppsXntvg09m7KU0ACARCAO9MgUaSkWNQfZgWCG9UxYM2jQ58MaAGHxiE2z7xNy19hhD24EIg0rggTPbbpbb2mQ5TAhnkzbslYQ8fZAgAAAAAMAAAQAAAAAAAAAAAAAAAAACj%2BsySTV9HJykniN%2BfCfKD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKSf%2FS2eY2pEHp%2Fd6js8oqBFfZF95q0lok0tOtv%2FhtMcf65cFs03s1k2AuY6MxJ%2B8KGAFG3Hmgfv71nPQIXY8lwV08%3D&product=confluence)**, choose the same site, tick
   **Confluence** and install.

These are the app's installation links from Atlassian's developer console. They let a site admin install the app on
their own site; they give no access to anyone else's.

## Try it in one minute

1. Install the app (above).
2. Open **Apps → Insider Ledger**. As a Jira admin you become the first compliance officer.
3. Choose a project and click **Try a sample incident**. The app creates a sample ransomware incident with
   sub-tasks and linked tasks, flags it in your name, and replays a scripted morning through the same rules as real work:
   20 simulated people, from the on-call engineers to legal, finance, the board and three outside firms. The
   register and the spread map fill in over about a minute.
4. Follow **Getting started** on the matter. It ticks itself off from the record: open the incident and
   acknowledge the notice, look at the spread, measure exposure, run the tamper test, seal, verify.

Simulated people and scenario times are labelled on every screen and in every export. Real matters can never
contain simulated people.

The full walk-through, including Rovo and the MCP tools, is in [JUDGES.md](JUDGES.md).

## Agents

- **Rovo agent.** "Insider Ledger" answers who had recorded access, who brought someone in and why, a matter's
  summary, and the caller's own blackouts. It speaks only from ledger rows and cites them. Officers can ask about
  anyone; everyone else only about themselves.
- **MCP tools.** `check-access` and `my-blackouts` are exposed through `rovo:mcp`. Both answer only about the
  caller. [skills/insider-ledger-check-in/SKILL.md](skills/insider-ledger-check-in/SKILL.md) is an open skill
  file that teaches any agent to check in before working on Jira or Confluence content.

## How the record works

Each matter has its own append-only chain in Forge SQL:

```
prev_hash(1) = SHA-256("insider-ledger/v1/" + matter_id)
hash(n)      = SHA-256(prev_hash(n) + "\n" + canonical(entry n))
```

`canonical` is JSON with keys sorted, no whitespace, integers only, `null` for absent values and ISO 8601 times
with milliseconds and `Z`. Entries are never updated or deleted; corrections are new entries. The register on
screen is rebuilt from the chain on every read, so the screen cannot disagree with the record.

Verification has three checks:

1. **Chain:** every hash follows from the entry before it.
2. **Seal:** the last hash equals the seal kept *outside* the app (the Jira comment, the issue property or the
   notification email). Someone who edits a row and recomputes every later hash passes check 1 and fails check 2.
   While a matter is open, daily anchors on its record issue in Jira play the same part: each must match the record.
3. **Evidence:** the raw sightings hash to the digest written into the seal.

`tools/verify.html` runs the same checks offline in any browser. It is built from `src/verifier/core.ts`, the same
code the app uses.

## Privacy, security and support

Nothing leaves Atlassian: the app makes no outbound calls and keeps personal data out of its logs. About work that
is not flagged it keeps only one thing: a suggestion, when an issue matches the rules, until an officer decides.
Edits to fields the rules do not read never reach the app, and Confluence pages are read only while a matter is
open. See [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md) (including why each
permission is needed) and [SUPPORT.md](SUPPORT.md).

## What it cannot see

Conversations outside Jira and Confluence (email, chat, calls), downloads, screenshots, exports, other apps and
reads made through Rovo's built-in search. "Had access" means the app saw the person open the work or found them
in its history; it does not show what anyone read or understood. The list is a record-keeping aid that a person
reviews. Insider Ledger does not give legal advice.

The export follows the columns and formats of Template 1 in Annex I of Commission Implementing Regulation (EU)
2026/1291, the EU format. Complete the personal details from your own records before sending it to a regulator. Fields Atlassian does not hold
(professional phone, national identification number or date of birth) are left blank and named in the header.

## Development

Node 22 and the Forge CLI.

```
npm install
npm test               # Vitest
npx tsc --noEmit       # type check
npm run build:ui       # builds the export/verify frame and tools/verify.html
forge lint
forge deploy -e development
```

`manifest.yml` carries this app's ID. To deploy your own copy, run `forge register` first: it gives the
manifest an ID of your own.

| Path | |
|---|---|
| `src/ledger/` | Canonical form, hashing, append with retry, projection, verification |
| `src/capture/`, `src/attribution/`, `src/inheritance/` | Who opened what, who brought whom in, linked work |
| `src/lifecycle/`, `src/export/`, `src/verifier/` | Disclose, close and seal; export files; the shared verifier |
| `src/ask/` | Rovo actions and `check-access` |
| `src/demo/` | The sample incident: its issues, its simulated people and the scripted morning |
| `src/frontend/` | UI Kit console, the notice, the issue panel and action, the page byline |
| `src/tools-frame/` | The Custom UI page in a `Frame`: downloads and verification |
| `src/lab/` | Development tools, active only where `IL_DEV_TOOLS=1` (never in production) |
| `skills/` | The open skill file for agents |

## Licence

MIT. See [LICENSE](LICENSE). Third-party licences are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
