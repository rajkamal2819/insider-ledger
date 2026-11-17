// Backfill one issue's history into a matter (used at flag time and when an issue is inherited).

import { getChangelog, getComments, type JiraIssue } from '../platform/jira';
import { backfillCandidates } from './backfill';
import { recordFirstAccess } from './observe';

export async function backfillIssue(matterId: string, itemId: string, issue: JiraIssue, exclude: string[]): Promise<number> {
  const [comments, changelog] = await Promise.all([getComments('app', issue.id), getChangelog('app', issue.id)]);
  let n = 0;
  for (const c of backfillCandidates(issue, comments, changelog, exclude)) {
    const ok = await recordFirstAccess({
      matterId,
      itemId,
      accountId: c.accountId,
      type: 'ACCESS_BACKFILLED',
      basis: c.basis,
      occurredAt: c.at,
      timeBasis: 'history',
      source: 'backfill',
      actor: null,
      extra: { source_record: c.sourceId, item_key: issue.key },
    });
    if (ok) n++;
  }
  return n;
}
