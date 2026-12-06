import { append, type ChainHead, type LedgerStore } from '../../src/ledger/append';
import { entryHash } from '../../src/ledger/hash';
import type { Entry, EntryInput } from '../../src/ledger/types';

/** In-memory store that yields between read and insert, so concurrent appends really race. */
export class MemoryStore implements LedgerStore {
  rows = new Map<string, Entry[]>();
  async readHead(matterId: string): Promise<ChainHead | null> {
    await Promise.resolve();
    const list = this.rows.get(matterId) ?? [];
    if (list.length === 0) return null;
    const last = list[list.length - 1];
    return { seq: last.seq, hash: last.hash, type: last.type };
  }
  async insert(entry: Entry): Promise<'ok' | 'duplicate'> {
    await new Promise((r) => setTimeout(r, 0));
    const list = this.rows.get(entry.matter_id) ?? [];
    if (list.some((e) => e.seq === entry.seq)) return 'duplicate';
    list.push(entry);
    list.sort((a, b) => a.seq - b.seq);
    this.rows.set(entry.matter_id, list);
    return 'ok';
  }
}

let counter = 0;
export function input(overrides: Partial<EntryInput> = {}): EntryInput {
  counter++;
  return {
    id: `01JTEST${String(counter).padStart(19, '0')}`,
    type: 'ACCESS_FIRST',
    occurred_at: new Date(Date.UTC(2026, 10, 16, 14, 0, counter % 60, counter % 1000)).toISOString(),
    time_basis: 'event',
    actor: 'acct-priya',
    subject: 'acct-priya',
    item_id: 'item-1',
    payload: { basis: 'opened', sources: ['event'] },
    source: 'avi:jira:viewed:issue',
    simulated: false,
    ...overrides,
  };
}

export async function buildChain(matterId: string, n: number): Promise<Entry[]> {
  const store = new MemoryStore();
  let t = Date.UTC(2026, 10, 16, 14, 2, 0, 0);
  for (let i = 0; i < n; i++) {
    await append(store, matterId, input(), { now: () => new Date((t += 1000)), sleep: async () => {} });
  }
  return store.rows.get(matterId)!.map((e) => ({ ...e, payload: { ...e.payload } }));
}

/** Rewrites every hash from the first entry onward: what a careful forger would do. */
export function recompute(matterId: string, entries: Entry[], genesis: string): Entry[] {
  let prev = genesis;
  return entries.map((e) => {
    const { prev_hash: _p, hash: _h, ...rest } = e;
    const hash = entryHash(prev, rest);
    const out = { ...rest, prev_hash: prev, hash };
    prev = hash;
    return out;
  });
}
