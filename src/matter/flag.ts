// Flagging a Jira issue as inside information opens a matter (F1). A person always decides; rules only suggest.
// See workspace/plan/02_architecture.md section 5.3 and 04_feature_specs.md F1.

import { backfillIssue } from '../capture/backfillIssue';
import { recordFirstAccess } from '../capture/observe';
import { findLiveItem, insertItem, insertMatter, setMatterRoot } from '../db/repo';
import { acceptOpenFor } from '../db/suggestions';
import { record } from '../ledger/service';
import { getIssue, getIssueRelations, setIssueProperty, type Identity } from '../platform/jira';
import { nowIso, ulid } from '../util/ids';

import { FLAG_PROPERTY } from './constants';
import { applyRelation } from '../inheritance/inherit';
export { FLAG_PROPERTY };

export interface FlagRequest {
  actor: string;
  issue: string;
  codename: string;
  description?: string | null;
  /** 'user' from a resolver (checks the caller can see the issue); 'app' only from trusted lab paths. */
  as: Identity;
  isDemo?: boolean;
}

export type FlagResult =
  | { ok: true; matterId: string; codename: string; itemKey: string; backfilled: number }
  | { ok: false; code: 'already-flagged' | 'codename-taken' | 'invalid'; message: string; matterId?: string };

export function normaliseCodename(raw: string): string | null {
  const c = raw.trim().replace(/\s+/g, ' ');
  if (c.length < 2 || c.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(c)) return null;
  return c.charAt(0).toUpperCase() + c.slice(1);
}

export async function flagIssue(req: FlagRequest): Promise<FlagResult> {
  const codename = normaliseCodename(req.codename);
  if (!codename) return { ok: false, code: 'invalid', message: 'Use a codename of 2–40 letters, numbers, spaces or dashes.' };

  const issue = await getIssue(req.as, req.issue.trim());
  const existing = await findLiveItem('jira', issue.id);
  if (existing) {
    return { ok: false, code: 'already-flagged', message: `${issue.key} is already in ${existing.codename}.`, matterId: existing.matter_id };
  }

  const now = nowIso();
  const matterId = ulid();
  const created = await insertMatter({
    id: matterId,
    codename,
    template: 'eu_uk_insider_list',
    description: req.description?.trim() || null,
    identified_at: now,
    created_by: req.actor,
    created_at: now,
    is_demo: Boolean(req.isDemo),
  });
  if (created === 'duplicate') return { ok: false, code: 'codename-taken', message: `The codename ${codename} is already used.` };

  const itemId = ulid();
  const inserted = await insertItem({
    id: itemId,
    matter_id: matterId,
    product: 'jira',
    kind: 'issue',
    external_id: issue.id,
    item_key: issue.key,
    title: issue.fields.summary ?? null,
    origin: 'root',
    added_by: req.actor,
    added_at: now,
  });
  if (inserted === 'duplicate') {
    return { ok: false, code: 'already-flagged', message: `${issue.key} was flagged by someone else a moment ago.` };
  }
  await setMatterRoot(matterId, itemId);

  await record(matterId, {
    type: 'MATTER_OPENED',
    occurred_at: now,
    time_basis: 'action',
    actor: req.actor,
    payload: { codename, template: 'eu_uk_insider_list', description: req.description?.trim() || null, inherit: true },
    source: 'user-action',
  });
  await record(matterId, {
    type: 'ITEM_FLAGGED',
    occurred_at: now,
    time_basis: 'action',
    actor: req.actor,
    item_id: itemId,
    payload: { product: 'jira', key: issue.key, title: issue.fields.summary ?? null, project: issue.fields.project?.key ?? null },
    source: 'user-action',
  });
  await recordFirstAccess({
    matterId,
    itemId,
    accountId: req.actor,
    type: 'ACCESS_FIRST',
    basis: 'flagged',
    occurredAt: now,
    timeBasis: 'action',
    source: 'user-action',
    actor: req.actor,
    extra: { item_key: issue.key },
  });

  await setIssueProperty(issue.id, FLAG_PROPERTY, { matterId, state: 'flagged' });
  await acceptOpenFor('jira', issue.id, req.actor, now);

  // Backfill as the app: the officer may not see every comment author, but the record should.
  const backfilled = await backfillIssue(matterId, itemId, issue, [req.actor]);

  // Work already linked to the issue at flag time joins too (one hop; authors of old links are unknown).
  const related = await getIssueRelations(issue.id);
  for (const other of related.links) await applyRelation({ a: issue.id, b: other, via: 'link', actor: null, occurredAt: now });
  for (const other of related.subtasks) await applyRelation({ a: issue.id, b: other, via: 'subtask', actor: null, occurredAt: now });

  return { ok: true, matterId, codename, itemKey: issue.key, backfilled };
}
