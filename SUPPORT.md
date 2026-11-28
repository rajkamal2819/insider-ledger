# Getting help with Insider Ledger

- **Try it first:** [JUDGES.md](JUDGES.md) walks through the demo in about ten minutes, and the app's **How it works**
  panel explains the three steps (flag, record, seal).
- **Something not working, or a question:** open an issue in this repository. Say what you did, what you expected
  and what happened, and which Atlassian apps your site has (Jira, Jira Service Management, Confluence, Rovo).
- **Please never post** real names, account IDs, screenshots of a register, or anything about work your company has
  flagged. Describe the problem with a demo matter instead: its people are simulated.
- **Security problems:** see [SECURITY.md](SECURITY.md) for private reporting.
- **Privacy:** see [PRIVACY.md](PRIVACY.md).

## Common questions

**Who can use the console?** Compliance officers. A Jira administrator becomes the first officer by opening
**Apps → Insider Ledger**; officers add others in **Setup**. Everyone else sees only their own status.

**Nothing happens when someone opens a flagged issue.** The notice appears the first time each person opens it. If
they chose **Later**, the **Insider Ledger** panel on the issue offers **Read and acknowledge**. Opens are recorded
either way.

**The exposure numbers look small.** They count people who *could* open the work through Jira permissions. On a demo
matter, the scenario's simulated project-role members are added and labelled.

**Rovo or MCP is missing.** Both are optional. Rovo needs Rovo on the site; the MCP tools need an administrator to
enable them under **Connected apps**. Without them, the **Ask the record** box on the Spread tab gives the same
answers.

**How do I remove the app's data?** Export what you need from **Close and export**, then uninstall the app.
Uninstalling deletes its storage under Forge's rules.
