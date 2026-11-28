// The one place feature code appends to a chain.

import { append } from './append';
import type { Entry, EntryInput, EntryType, JsonObject, TimeBasis } from './types';
import { SqlLedgerStore } from '../db/ledgerStore';
import { publishGlobal } from '@forge/realtime';
import { nowIso, ulid } from '../util/ids';
import { errText } from '../util/log';

export const store = new SqlLedgerStore();

export interface NewEntry {
  type: EntryType;
  occurred_at?: string;
  time_basis: TimeBasis;
  actor: string | null;
  subject?: string | null;
  item_id?: string | null;
  payload?: JsonObject;
  source: string;
  simulated?: boolean;
}

export async function record(matterId: string, n: NewEntry): Promise<Entry> {
  const input: EntryInput = {
    id: ulid(),
    type: n.type,
    occurred_at: n.occurred_at ?? nowIso(),
    time_basis: n.time_basis,
    actor: n.actor,
    subject: n.subject ?? null,
    item_id: n.item_id ?? null,
    payload: n.payload ?? {},
    source: n.source,
    simulated: n.simulated ?? false,
  };
  const { entry } = await append(store, matterId, input);
  await signal(matterId, entry.seq, entry.type);
  return entry;
}

/** Realtime channel for "something changed". Carries IDs only; data is fetched through permission-checked resolvers. */
export const LEDGER_CHANNEL = 'insider-ledger-changes';

async function signal(matterId: string, seq: number, type: EntryType): Promise<void> {
  try {
    await publishGlobal(LEDGER_CHANNEL, { matterId, seq, type });
  } catch (err) {
    // Live updates are a convenience: the console falls back to polling, so a failed signal never fails a write.
    console.warn('realtime: publish failed', errText(err));
  }
}
