// capture.observe: the only code that writes first-access entries.
// Every sighting of a person on a flagged item becomes an evidence row; the first one per person per
// matter also becomes an ACCESS_FIRST entry, protected by the first-access guard so two simultaneous
// sightings (beacon and view event) write exactly one. Nothing is stored for unflagged items.
// See workspace/plan/02_architecture.md section 5.1 and 04_feature_specs.md F2.

import {
  claimFirstAccess,
  completeFirstAccess,
  findLiveItem,
  hasEntry,
  insertEvidence,
  type LiveItem,
} from '../db/repo';
import { record } from '../ledger/service';
import type { TimeBasis } from '../ledger/types';
import { nowIso, ulid } from '../util/ids';

export type ObservationSource = 'beacon' | 'event';

export interface Observation {
  product: 'jira' | 'confluence';
  externalId: string;
  accountId: string;
  source: ObservationSource;
  /** When it happened according to the source. For the beacon this is the server receive time. */
  occurredAt: string;
  detail?: string;
  simulated?: boolean;
}

export interface ObserveResult {
  flagged: boolean;
  item?: LiveItem;
  firstAccess: boolean;
  needsAck: boolean;
}

export function dedupeKey(o: Observation, itemId: string): string {
  const second = o.occurredAt.slice(0, 19);
  return `view-${o.source}|${itemId}|${o.accountId}|${second}`;
}

export async function observe(o: Observation): Promise<ObserveResult> {
  const item = await findLiveItem(o.product, o.externalId);
  if (!item || item.status === 'closed') return { flagged: false, firstAccess: false, needsAck: false };

  const received = nowIso();
  await insertEvidence({
    id: ulid(),
    matter_id: item.matter_id,
    item_id: item.item_id,
    account_id: o.accountId,
    kind: `view-${o.source}`,
    occurred_at: o.occurredAt,
    received_at: received,
    detail: o.detail ?? null,
    dedupe_key: dedupeKey(o, item.item_id),
    simulated: Boolean(o.simulated),
  });

  // Disclosed matters keep evidence of late events but add nobody new, except a late event whose own time is
  // before the announcement (product events can arrive minutes late), and only until closing starts.
  const lateButBefore =
    item.status === 'disclosed' && item.close_state === 'none' && item.disclosed_at !== null && o.source === 'event' && o.occurredAt < item.disclosed_at;
  if (item.status !== 'open' && !lateButBefore) return { flagged: true, item, firstAccess: false, needsAck: false };

  let firstAccess = false;
  const claim = await claimFirstAccess(item.matter_id, o.accountId, received);
  if (claim === 'claimed') {
    const timeBasis: TimeBasis = o.source === 'event' ? 'event' : 'beacon';
    const entry = await record(item.matter_id, {
      type: 'ACCESS_FIRST',
      occurred_at: o.occurredAt,
      time_basis: timeBasis,
      actor: o.accountId,
      subject: o.accountId,
      item_id: item.item_id,
      payload: { basis: 'opened', sources: [o.source], item_key: item.item_key ?? o.externalId },
      source: o.source === 'event' ? `avi:${o.product}:viewed` : 'beacon',
      simulated: o.simulated,
    });
    await completeFirstAccess(item.matter_id, o.accountId, entry.seq);
    firstAccess = true;
  }

  if (item.status !== 'open') return { flagged: true, item, firstAccess, needsAck: false };
  const acked = await hasEntry(item.matter_id, o.accountId, 'ACKNOWLEDGED');
  return { flagged: true, item, firstAccess, needsAck: !acked };
}

/** Records a first access with a basis other than "opened" (flagging, history backfill), through the same guard. */
export async function recordFirstAccess(args: {
  matterId: string;
  itemId: string;
  accountId: string;
  type: 'ACCESS_FIRST' | 'ACCESS_BACKFILLED';
  basis: string;
  occurredAt: string;
  timeBasis: TimeBasis;
  source: string;
  actor: string | null;
  extra?: Record<string, string | number | boolean | null>;
  simulated?: boolean;
}): Promise<boolean> {
  const claim = await claimFirstAccess(args.matterId, args.accountId, nowIso());
  if (claim !== 'claimed') return false;
  const entry = await record(args.matterId, {
    type: args.type,
    occurred_at: args.occurredAt,
    time_basis: args.timeBasis,
    actor: args.actor,
    subject: args.accountId,
    item_id: args.itemId,
    payload: { basis: args.basis, ...(args.extra ?? {}) },
    source: args.source,
    simulated: args.simulated,
  });
  await completeFirstAccess(args.matterId, args.accountId, entry.seq);
  return true;
}
