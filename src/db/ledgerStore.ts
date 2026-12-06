// LedgerStore backed by Forge SQL. The only code that inserts into `entry`; it never updates or
// deletes. A clash on (matter_id, seq) is reported as 'duplicate' so append() can retry.

import { sql } from '@forge/sql';
import type { ChainHead, LedgerStore } from '../ledger/append';
import { canonicalJson } from '../ledger/canonical';
import type { Entry, EntryType, JsonObject, TimeBasis } from '../ledger/types';

interface EntryRow {
  matter_id: string;
  seq: number | string;
  id: string;
  type: string;
  occurred_at: string;
  recorded_at: string;
  time_basis: string;
  actor: string | null;
  subject: string | null;
  item_id: string | null;
  payload: string;
  source: string;
  simulated: number | string | boolean;
  prev_hash: string;
  hash: string;
}

/** True when a Forge SQL error is a duplicate primary or unique key. */
export function isDuplicateKey(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { message?: unknown; context?: Record<string, unknown>; debug?: Record<string, unknown> };
  const parts = [e.message, JSON.stringify(e.context ?? {}), JSON.stringify(e.debug ?? {})].map(String).join(' ');
  return /duplicate entry|ER_DUP_ENTRY|1062/i.test(parts);
}

export function rowToEntry(r: EntryRow): Entry {
  return {
    matter_id: r.matter_id,
    seq: Number(r.seq),
    id: r.id,
    type: r.type as EntryType,
    occurred_at: r.occurred_at,
    recorded_at: r.recorded_at,
    time_basis: r.time_basis as TimeBasis,
    actor: r.actor,
    subject: r.subject,
    item_id: r.item_id,
    payload: JSON.parse(r.payload) as JsonObject,
    source: r.source,
    simulated: r.simulated === true || Number(r.simulated) === 1,
    prev_hash: r.prev_hash,
    hash: r.hash,
  };
}

export class SqlLedgerStore implements LedgerStore {
  async readHead(matterId: string): Promise<ChainHead | null> {
    const res = await sql
      .prepare<{ seq: number | string; hash: string; type: string }>('SELECT seq, hash, type FROM entry WHERE matter_id = ? ORDER BY seq DESC LIMIT 1')
      .bindParams(matterId)
      .execute();
    const row = res.rows[0];
    return row ? { seq: Number(row.seq), hash: row.hash, type: row.type } : null;
  }

  async insert(e: Entry): Promise<'ok' | 'duplicate'> {
    try {
      await sql
        .prepare(
          `INSERT INTO entry (matter_id, seq, id, type, occurred_at, recorded_at, time_basis, actor, subject, item_id,
             payload, source, simulated, prev_hash, hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bindParams(
          e.matter_id,
          e.seq,
          e.id,
          e.type,
          e.occurred_at,
          e.recorded_at,
          e.time_basis,
          e.actor,
          e.subject,
          e.item_id,
          canonicalJson(e.payload),
          e.source,
          e.simulated ? 1 : 0,
          e.prev_hash,
          e.hash,
        )
        .execute();
      return 'ok';
    } catch (err) {
      if (isDuplicateKey(err)) return 'duplicate';
      throw err;
    }
  }

  async readChain(matterId: string): Promise<Entry[]> {
    const res = await sql
      .prepare<EntryRow>('SELECT * FROM entry WHERE matter_id = ? ORDER BY seq ASC')
      .bindParams(matterId)
      .execute();
    return res.rows.map(rowToEntry);
  }
}
