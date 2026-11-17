// Runs the suggestion rules when an issue is created or updated.
// Stores nothing for issues that do not match, and nothing for issues already in a matter.

import { findLiveItem } from '../db/repo';
import { insertSuggestion, latestSuggestion } from '../db/suggestions';
import { nowIso } from '../util/ids';
import { evaluate, factsFromIssue } from './suggest';

export async function suggestFromIssue(issue: unknown): Promise<'suggested' | 'skipped'> {
  const id = (issue as { id?: unknown })?.id;
  const key = (issue as { key?: unknown })?.key;
  if (typeof id !== 'string' && typeof id !== 'number') return 'skipped';
  const facts = factsFromIssue(issue);
  if (!facts) return 'skipped';
  const result = evaluate(facts);
  if (!result.suggest) return 'skipped';
  const externalId = String(id);
  if (await findLiveItem('jira', externalId)) return 'skipped';

  const reasons = JSON.stringify(result.reasons);
  const previous = await latestSuggestion('jira', externalId);
  if (previous) {
    if (previous.status === 'open') return 'skipped';
    // Raise again only if a rule matches that did not match when it was last decided.
    const before = new Set((JSON.parse(previous.reasons) as { rule: string }[]).map((r) => r.rule));
    if (result.reasons.every((r) => before.has(r.rule))) return 'skipped';
  }
  await insertSuggestion({
    product: 'jira',
    externalId,
    itemKey: typeof key === 'string' ? key : null,
    reasons,
    score: result.score,
    now: nowIso(),
  });
  return 'suggested';
}
