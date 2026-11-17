// Brought in by, and why (F5). Mentions and assignments on a flagged issue become INTRODUCED entries;
// the introducer is later asked once, per person, why they needed to bring them in.
// See workspace/plan/04_feature_specs.md F5 and 02_architecture.md section 5.4.

import { findLiveItem, insertEvidence } from '../db/repo';
import { createReasonPrompt } from '../db/reasons';
import { record } from '../ledger/service';
import { nowIso, ulid } from '../util/ids';

export interface Introduction {
  issueId: string;
  issueKey: string | null;
  from: string | null;
  to: string;
  via: 'mention' | 'comment-mention' | 'assign';
  sourceId: string;
  occurredAt: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

function eventTime(e: Obj): string {
  const t = e.timestamp;
  const n = typeof t === 'string' && /^\d+$/.test(t) ? Number(t) : typeof t === 'number' ? t : NaN;
  if (Number.isFinite(n)) return new Date(n > 1e12 ? n : n * 1000).toISOString();
  return nowIso();
}

/** Pure: turns a Jira mention or assignment event into introductions. */
export function introductionsFromEvent(event: unknown): Introduction[] {
  if (!isObj(event)) return [];
  const type = str(event.eventType);
  const issue = isObj(event.issue) ? event.issue : null;
  const issueId = str(issue?.id);
  if (!type || !issueId) return [];
  const from = str(event.atlassianId);
  const at = eventTime(event);
  const base = { issueId, issueKey: str(issue?.key), from, occurredAt: at };
  const out: Introduction[] = [];

  if (type === 'avi:jira:mentioned:issue' || type === 'avi:jira:mentioned:comment') {
    const ids = Array.isArray(event.mentionedAccountIds) ? event.mentionedAccountIds.filter((x): x is string => typeof x === 'string') : [];
    const comment = isObj(event.comment) ? event.comment : null;
    const via = type === 'avi:jira:mentioned:comment' ? 'comment-mention' : 'mention';
    const sourceId = comment ? `comment:${String(comment.id)}` : `description:${at}`;
    for (const to of ids) out.push({ ...base, to, via, sourceId });
  }

  if (type === 'avi:jira:assigned:issue') {
    const changelog = isObj(event.changelog) ? event.changelog : null;
    const items = Array.isArray(changelog?.items) ? (changelog!.items as unknown[]).filter(isObj) : [];
    for (const it of items) {
      const to = str(it.to);
      if (str(it.field) === 'assignee' && to) out.push({ ...base, to, via: 'assign', sourceId: `assign:${to}:${at}` });
    }
  }
  return out.filter((i) => i.to !== i.from);
}

/** Records introductions on flagged issues. Redelivered events are ignored through the evidence dedupe key. */
export async function recordIntroductions(list: Introduction[]): Promise<number> {
  let recorded = 0;
  for (const intro of list) {
    const item = await findLiveItem('jira', intro.issueId);
    if (!item || item.status !== 'open') continue;
    const fresh = await insertEvidence({
      id: ulid(),
      matter_id: item.matter_id,
      item_id: item.item_id,
      account_id: intro.to,
      kind: intro.via === 'assign' ? 'assign' : 'mention',
      occurred_at: intro.occurredAt,
      received_at: nowIso(),
      detail: JSON.stringify({ from: intro.from, source: intro.sourceId }),
      dedupe_key: `intro|${item.item_id}|${intro.to}|${intro.sourceId}`,
      simulated: false,
    });
    if (fresh === 'duplicate') continue;
    await record(item.matter_id, {
      type: 'INTRODUCED',
      occurred_at: intro.occurredAt,
      time_basis: 'event',
      actor: intro.from,
      subject: intro.to,
      item_id: item.item_id,
      payload: { via: intro.from ? intro.via : 'automation', source_record: intro.sourceId, item_key: intro.issueKey ?? item.item_key },
      source: `avi:jira:${intro.via === 'assign' ? 'assigned:issue' : intro.via === 'mention' ? 'mentioned:issue' : 'mentioned:comment'}`,
    });
    if (intro.from) await createReasonPrompt(item.matter_id, intro.from, intro.to, nowIso());
    recorded++;
  }
  return recorded;
}
