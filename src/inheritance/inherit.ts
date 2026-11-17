// Flag inheritance (F6): an issue linked to a matter's root, a sub-task of the root, or a clone of the
// root joins the matter. Only one hop from the root is automatic, so a hub issue cannot pull dozens of
// people onto a list by accident (decision DEC-22). See workspace/plan/04_feature_specs.md F6.

import { backfillIssue } from '../capture/backfillIssue';
import { countItems, findLiveItem, insertInheritedItem, type LiveItem } from '../db/repo';
import { record } from '../ledger/service';
import { getChangelog, getIssue, setIssueProperty } from '../platform/jira';
import { FLAG_PROPERTY } from '../matter/constants';
import { nowIso, ulid } from '../util/ids';

export const MAX_ITEMS_PER_MATTER = 50;

export interface Relation {
  /** Issue IDs on each side; one of them may be a flagged root. */
  a: string;
  b: string;
  via: 'link' | 'subtask' | 'clone';
  actor: string | null;
  linkId?: string;
  occurredAt: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const str = (v: unknown) => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null);

/** Pure: reads the relations a Jira event creates. */
export function relationsFromEvent(event: unknown, now: string): Relation[] {
  if (!isObj(event)) return [];
  const type = str(event.eventType);
  if (type === 'avi:jira:created:issuelink') {
    const a = str(event.sourceIssueId);
    const b = str(event.destinationIssueId);
    return a && b ? [{ a, b, via: 'link', actor: null, linkId: str(event.id) ?? undefined, occurredAt: now }] : [];
  }
  if (type === 'avi:jira:created:issue') {
    const issue = isObj(event.issue) ? event.issue : null;
    const id = str(issue?.id);
    if (!id) return [];
    const fields = isObj(issue?.fields) ? (issue!.fields as Obj) : {};
    const actor = str(event.atlassianId);
    const out: Relation[] = [];
    const parent = isObj(fields.parent) ? str(fields.parent.id) : null;
    const issuetype = isObj(fields.issuetype) ? fields.issuetype : null;
    if (parent && issuetype?.subtask === true) out.push({ a: parent, b: id, via: 'subtask', actor, occurredAt: now });
    const cloned = isObj(event.clonedFrom) ? str(event.clonedFrom.id) : null;
    if (cloned) out.push({ a: cloned, b: id, via: 'clone', actor, occurredAt: now });
    return out;
  }
  return [];
}

/** Finds who created a link from the changelog of either issue (the link event has no actor). */
async function linkAuthor(issueIds: string[], since: string): Promise<string | null> {
  for (const id of issueIds) {
    try {
      const history = await getChangelog('app', id);
      const hit = [...history]
        .reverse()
        .find((h) => h.created && new Date(h.created).toISOString() >= since && h.items.some((i) => i.field === 'Link'));
      if (hit?.author?.accountId) return hit.author.accountId;
    } catch {
      /* best effort: the entry then says the author is unknown */
    }
  }
  return null;
}

export async function applyRelation(rel: Relation): Promise<'inherited' | 'skipped'> {
  const [sideA, sideB] = await Promise.all([findLiveItem('jira', rel.a), findLiveItem('jira', rel.b)]);
  // The flagged side must be a root; the other side must not be in a live matter (matters are never merged).
  let root: LiveItem | null = null;
  let otherId: string | null = null;
  if (sideA && sideA.origin === 'root' && !sideB) {
    root = sideA;
    otherId = rel.b;
  } else if (sideB && sideB.origin === 'root' && !sideA && rel.via === 'link') {
    root = sideB;
    otherId = rel.a;
  }
  if (!root || !otherId || root.status !== 'open') {
    if ((sideA && !sideB) || (sideB && !sideA)) console.log('inherit: not automatic (not a root, or matter not open)', rel.via);
    return 'skipped';
  }
  if ((await countItems(root.matter_id)) >= MAX_ITEMS_PER_MATTER) {
    console.log('inherit: matter is at the item limit', root.matter_id);
    return 'skipped';
  }

  const issue = await getIssue('app', otherId);
  const since = new Date(Date.parse(rel.occurredAt) - 10 * 60_000).toISOString();
  const actor = rel.actor ?? (rel.via === 'link' ? await linkAuthor([rel.a, rel.b], since) : null);
  const itemId = ulid();
  const inserted = await insertInheritedItem({
    id: itemId,
    matter_id: root.matter_id,
    external_id: issue.id,
    item_key: issue.key,
    title: issue.fields.summary ?? null,
    inherited_from: root.item_id,
    inherited_via: rel.via,
    added_by: actor,
    added_at: nowIso(),
  });
  if (inserted === 'duplicate') return 'skipped';

  await record(root.matter_id, {
    type: 'ITEM_INHERITED',
    occurred_at: rel.occurredAt,
    time_basis: 'event',
    actor,
    item_id: itemId,
    payload: {
      from_item: root.item_key ?? root.item_id,
      key: issue.key,
      title: issue.fields.summary ?? null,
      via: rel.via,
      link_author_known: actor !== null,
    },
    source: rel.via === 'link' ? 'avi:jira:created:issuelink' : 'avi:jira:created:issue',
  });
  await setIssueProperty(issue.id, FLAG_PROPERTY, { matterId: root.matter_id, state: 'inherited' });
  await backfillIssue(root.matter_id, itemId, issue, []);
  console.log('inherit: added', issue.key, 'to', root.codename, 'via', rel.via);
  return 'inherited';
}
