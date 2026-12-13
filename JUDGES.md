# Trying Insider Ledger

About ten minutes. Everything below works on a **Free** Jira site with one user. Confluence and Rovo are optional
and add the parts marked as such.

## 1. Install (1 minute)

1. Open the Jira installation link (in the entry, or under **Install** in the README) and choose your site. You
   need to be a site admin.
2. To try Confluence pages too, open the Confluence link, choose the same site, tick **Confluence** and install.

## 2. Try a sample incident (2 minutes)

1. In Jira, open **Apps → Insider Ledger**. As a Jira admin you become the first compliance officer.
2. Pick a project you can see and click **Try a sample incident**.

   The app creates six issues in that project: a ransomware incident, two sub-tasks (disclosure, forensics),
   two linked tasks (credentials, card schemes) and an ordinary bug. It flags the incident in your name and
   replays a scripted morning through the same rules as real work: **20 simulated people**, from the
   engineers on call to legal, finance, the board and three outside firms, reach the incident by mentions,
   assignments, phone calls and links. Two open it with nobody bringing them in, an AI agent checks in for
   two people, and a contractor loses access. The register fills in over about a minute. Every simulated
   person is marked "(simulated)", and the matter carries a "Sample" tag.

   Prefer to do each step yourself? Click **Create the issues only**, then flag the incident from the
   suggestion card.

The matter opens on the spread map with a **Getting started** line: what to try next, with one button for it. Steps
tick themselves off from the record (your acknowledgment, the exposure measurement, the seal) or from what you
have looked at.

## 3. Your own access, recorded live (1 minute)

1. Click the **Open ENG-…** button on the Getting started line (or open the sample incident yourself).
2. A notice appears: the item is flagged as inside information, with your duties. Click **Acknowledge**.
   (Clicked **Later**? The **Insider Ledger** panel on the right of the issue offers **Read and acknowledge**.)
3. The panel now shows your status, the counts and **Open the register**. It appears only on flagged issues.
4. In the console your own row ("You") is **Active**, with the time and how it was seen: "page" (the app's
   check when the issue opened) and, a little later, "page + event" (Jira's own view event).

To see a second real person captured, invite another account of yours and open the incident in a private window.

## 4. Things to try on the matter (4 minutes)

| Where | What to do | What you should see |
|---|---|---|
| Register | Click **Review** on the line about **Kai Moreno** and **Omar Haddad** | Nobody brought them in. Omar opened the incident four times in ten minutes, so his card is the stronger one. The app asks a question, never an accusation; you answer **Explained** or **Keep open**, and both go on the record. |
| Register | **Add a simulated person**: type a name, choose "is mentioned in a comment by…" and pick someone | They appear as Notified, brought in by that person. Choose "opens the incident" instead and they show as brought in by "Nobody". |
| Spread | Press **Play the spread** on the map, then drag to any moment; click a person (or Tab to them and press Enter) | The incident reaching people over time: one row per person, a line from whoever brought them in, the running count of recorded access above. Clicking a person lights up how it reached them, hand-off by hand-off with each reason, and asks the record, citing the entries behind the answer. |
| Spread | Under **Check trades against this record**, paste `Lee Park, <a time after Lee opened>` and `Kai Moreno, <a time before Kai opened>` (UTC), then **Check the trades** | Each trade gets a plain answer (had recorded access before it, told but not opened, access came later, no record) with the record rows it used. Nothing you paste is stored. |
| Exposure | Open the tab (it measures each time; the record gets an entry only when a figure changes) | How many people *could* open the work, how many of them are on the list, and who has no record, with real and simulated people counted apart and one line that reconciles with the Register's count. On a real matter, **Copy the names** or **Ask the project admin to remove them** (a Jira task that lists them as plain text, so nobody on it is alerted). |
| Record | Pick an entry and click **Change it**, then **Change it and rewrite every hash** | A copy is changed and verified; the stored record is not touched. The first test breaks the chain at that entry. The second keeps the chain consistent, so only the seal catches it: after sealing, the result says the last hash no longer matches the seal read from Jira. |
| Register | **+ Add someone outside Atlassian**: type a name, firm and role, choose who told them and why | They join as brought in by that person, with access from the time they were told (outside counsel and auditors have no Jira account). Click **Record written acknowledgment** and they become Active. Their work phone fills the export's phone column. |
| Any issue of yours | Link it to the sample incident | It joins the matter; people who worked on it are added from its history. |
| Any issue of yours | **••• → Insider Ledger** | Flag it as a real matter from the issue itself; a codename is suggested. Real matters never contain simulated people. |
| A Confluence page (optional) | Flag it from the console with its link, then open it | The notice appears on the page, and an **Inside information** byline shows your status. |
| Register | **Take someone off the list**, **Take an item out** or **Change when it was identified**, each with a reason | The correction is a new entry on the Record tab; nothing is edited or deleted. |
| Setup | Choose a project under **Sealed records** (one only you can see) | Each matter gets a record issue there: a daily anchor of its record while it is open, and its three files once sealed, so the list outlives the app. The **Settings history** lists every change with who made it. |

## 5. Close, seal, export, verify (2 minutes)

1. On the matter, open **Close and export**.
2. **Record the announcement**: keep the suggested time, type a reference (for example `RNS-TEST`), confirm.
   (Or **Not announcing it?** → **Close without an announcement**, with a reason: for a matter that turned out not
   to be inside information. The reason goes on the record and into the export.)
3. Review each person's end time (each defaults to the announcement; a detected loss of access shows as a note
   with **Use that time**), answer for each channel the app cannot see (**Not used** or **Used: everyone told is on
   the list**) and **Sign off**, then **Confirm end times and seal**. In a few seconds the matter is sealed.
4. Open the sample incident in Jira: an internal comment from Insider Ledger carries the seal and mentions you.
   That copy lives outside the app.
5. Back in **Close and export**: **Verify the stored record** runs three checks (chain, seal, evidence).
6. **Open export and verify** → **Prepare the three files**: the insider list as CSV (columns of the EU
   template), the evidence file (JSON) and a printable summary.
7. In the same box, click **Use this matter's record**, paste the seal from the Jira comment, click **Verify**.
   Then **Tamper test 1** (edit one row: check 1 fails) and **Tamper test 2** (edit one row and recompute every
   later hash: check 1 passes, check 2 fails against the seal kept in Jira).

The file `tools/verify.html` in the repository runs the same three checks offline in any browser.

## 6. Optional: Rovo and MCP

**Rovo agent (needs Rovo on the site).** Open Rovo chat, choose the **Insider Ledger** agent and ask:

- "Who brought Lee Park in on Kestrel, and why?" (use your sample matter's codename)
- "Who had recorded access to Kestrel before 15:00 UTC today?"
- "Can I work on ENG-8?" (any issue key; the answer is only about you)

It answers only from the record and cites the rows it used. Without Rovo, the **Ask the record** box on the
Spread tab gives the same answers.

**MCP tools (needs an admin switch).** In Atlassian Administration open **Connected apps** for your site, choose
**Insider Ledger → View app details**, and under **Tools** ("Expose tools to MCP-compatible apps") click
**Enable tools**. Until this is on, the sign-in screen says your account "isn't associated with a supported site".
Then add `https://mcp.atlassian.com/forge/<appId>` to an MCP client (for example
`claude mcp add --transport http insider-ledger https://mcp.atlassian.com/forge/<appId>`), sign in, pick your site
and accept. The tools appear as `il-check-access` and `il-my-blackouts`. A call to `il-check-access` on a flagged
item shows up in the register as an **agent check-in**; it is never counted as access. See
`skills/insider-ledger-check-in/SKILL.md`.

## What is real and what is simulated

- **Real:** you, anyone you invite, every issue and page, every open, notice, acknowledgment, link, mention and
  assignment, the hash chain, the seal and its copy in Jira, the export files.
- **Simulated:** the 20 named people of the sample incident (invented roles), its scripted times, and on its
  Exposure tab the members of its project roles. They are written through the same code path as real events,
  marked as simulated on every screen and in every export, and allowed only on sample incidents.

## What the app cannot see

Conversations outside Jira and Confluence (email, chat, calls), downloads, screenshots, exports, other apps and
reads through Rovo's built-in search. "Had access" means the app saw the person open the work or found them in
its history; it does not show what anyone read or understood. The list is a record-keeping aid that a person
reviews. Insider Ledger does not give legal advice.

## What needs more than a Free site

| Feature | Needs |
|---|---|
| Everything above except section 6 | Nothing more: Free Jira, one user |
| Confluence pages | The app installed in Confluence too |
| Rovo agent | Rovo on the site |
| MCP tools | An admin turning the tools on (Rovo chat itself is not needed) |
| Applying restrictions (the app lists who to remove; it does not change permissions) | Not in this build |
