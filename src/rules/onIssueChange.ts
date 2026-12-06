// Runs the suggestion rules when an issue is created, or updated in a field the rules read.
// For an issue that matches, it keeps a suggestion (the key, which rules matched, a score) until an officer
// flags or dismisses it. It stores nothing for issues that do not match, or that are already in a matter.

import { findLiveItem } from '../db/repo';
import { insertSuggestion, latestSuggestion } from '../db/suggestions';
import { nowIso } from '../util/ids';
import { evaluate, factsFromIssue } from './suggest';

/** The fields the rules read. An update to any other field cannot change a suggestion. */
export const RULE_FIELDS = ['summary', 'priority', 'issuetype', 'labels', 'components'] as const;

/**
 * Pure: whether an issue event can change what the rules say. A new issue always can; an update only when
 * its changelog touches a rule field. The manifest filters the same way, so most updates never reach the app;
 * this check holds if the filter lets one through.
 */
export function ruleFieldsTouched(event: unknown): boolean {
  const e = (event ?? {}) as { eventType?: string; changelog?: { items?: { field?: unknown; fieldId?: unknown }[] } };
  if (e.eventType === 'avi:jira:created:issue') return true;
  if (e.eventType !== 'avi:jira:updated:issue') return false;
  const fields: readonly string[] = RULE_FIELDS;
  return (e.changelog?.items ?? []).some((i) => {
    const id = typeof i.fieldId === 'string' ? i.fieldId.toLowerCase() : '';
    const name = typeof i.field === 'string' ? i.field.toLowerCase() : '';
    return fields.includes(id) || fields.includes(name) || name === 'component';
  });
}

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
