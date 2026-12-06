// Backfill at flag time: people who already touched the issue before it was flagged had access.
// Reporter, assignee, commenters and editors, each at the time of their earliest action.
// See workspace/plan/04_feature_specs.md F2 ("Already involved at flag time").

import type { JiraChangelog, JiraComment, JiraIssue, JiraUserRef } from '../platform/jira';

export interface BackfillCandidate {
  accountId: string;
  basis: 'reporter' | 'assignee' | 'commenter' | 'editor';
  at: string;
  sourceId: string;
}

const isPerson = (u: JiraUserRef | null | undefined): u is JiraUserRef =>
  Boolean(u && u.accountId && (u.accountType === undefined || u.accountType === 'atlassian'));

const iso = (t: string) => new Date(t).toISOString();

/**
 * Earliest action per person, excluding the given accounts. The assignee has no reliable "assigned at"
 * time in the issue fields, so it uses the changelog when available and the issue creation time otherwise.
 */
export function backfillCandidates(
  issue: JiraIssue,
  comments: JiraComment[],
  changelog: JiraChangelog[],
  exclude: string[],
): BackfillCandidate[] {
  const found: BackfillCandidate[] = [];
  const created = issue.fields.created ? iso(issue.fields.created) : null;

  if (created && isPerson(issue.fields.reporter)) {
    found.push({ accountId: issue.fields.reporter.accountId, basis: 'reporter', at: created, sourceId: `issue:${issue.id}` });
  }
  for (const c of comments) {
    if (isPerson(c.author)) found.push({ accountId: c.author.accountId, basis: 'commenter', at: iso(c.created), sourceId: `comment:${c.id}` });
  }
  for (const h of changelog) {
    if (isPerson(h.author)) found.push({ accountId: h.author.accountId, basis: 'editor', at: iso(h.created), sourceId: `changelog:${h.id}` });
  }
  if (isPerson(issue.fields.assignee)) {
    const who = issue.fields.assignee.accountId;
    // The first change that made this person the assignee. A change that names nobody (older payloads) is used only
    // when no change names them; with no change at all they were assigned when the issue was created.
    const toThem = changelog.filter((h) => h.items.some((i) => i.field === 'assignee' && i.to === who));
    const unnamed = changelog.filter((h) => h.items.some((i) => i.field === 'assignee' && (i.to === undefined || i.to === null)));
    const assignChange = [...(toThem.length ? toThem : unnamed)].sort((a, b) => (iso(a.created) < iso(b.created) ? -1 : 1))[0];
    const at = assignChange ? iso(assignChange.created) : created;
    if (at) found.push({ accountId: issue.fields.assignee.accountId, basis: 'assignee', at, sourceId: assignChange ? `changelog:${assignChange.id}` : `issue:${issue.id}` });
  }

  const earliest = new Map<string, BackfillCandidate>();
  for (const c of found) {
    if (exclude.includes(c.accountId)) continue;
    const prev = earliest.get(c.accountId);
    if (!prev || c.at < prev.at) earliest.set(c.accountId, c);
  }
  return [...earliest.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
