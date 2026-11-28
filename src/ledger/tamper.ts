// The tamper test on the Record tab: change one entry in a copy of the chain, then run the same two checks
// the verifier runs. Nothing stored is touched. Two kinds of change:
//   'edit'   - move the entry's time an hour later and leave the hashes: check 1 fails at that entry;
//   'rehash' - the same change, then recompute every later hash, as a careful forger would: check 1 passes,
//              and only the seal kept outside the app (check 2) catches it. Before sealing there is no seal
//              to compare with, and the result says so instead of claiming the edit was caught.

import { entryHash, genesisHash } from './hash';
import type { Entry } from './types';
import { verifyChain } from './verify';

export type TamperMode = 'edit' | 'rehash';

export interface TamperResult {
  mode: TamperMode;
  seq: number;
  change: { from: string; to: string };
  chain: { ok: boolean; firstBadSeq: number | null };
  seal: { available: boolean; matches: boolean | null };
  caught: boolean;
  caughtBy: 'chain' | 'seal' | null;
}

const HOUR_MS = 3_600_000;

/** Returns a changed copy of the chain. Entries are copied, never mutated. */
export function tamperedCopy(matterId: string, entries: Entry[], seq: number, mode: TamperMode): Entry[] {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq).map((e) => ({ ...e, payload: { ...e.payload } }));
  const i = sorted.findIndex((e) => e.seq === seq);
  if (i < 0) throw new Error(`No entry #${seq}.`);
  const target = sorted[i];
  target.occurred_at = new Date(Date.parse(target.occurred_at) + HOUR_MS).toISOString();
  if (mode === 'rehash') {
    let prev = i === 0 ? genesisHash(matterId) : sorted[i - 1].hash;
    for (let j = i; j < sorted.length; j++) {
      const { prev_hash: _p, hash: _h, ...rest } = sorted[j];
      const hash = entryHash(prev, rest);
      sorted[j] = { ...sorted[j], prev_hash: prev, hash };
      prev = hash;
    }
  }
  return sorted;
}

export function tamperTest(matterId: string, entries: Entry[], seq: number, mode: TamperMode, seal: string | null): TamperResult {
  const original = entries.find((e) => e.seq === seq);
  if (!original) throw new Error(`No entry #${seq}.`);
  const copy = tamperedCopy(matterId, entries, seq, mode);
  const chain = verifyChain(matterId, copy);
  const available = Boolean(seal);
  const matches = chain.ok && available ? chain.headHash === (seal ?? '').trim().toLowerCase() : null;
  const caughtBy = !chain.ok ? 'chain' : matches === false ? 'seal' : null;
  return {
    mode,
    seq,
    change: { from: original.occurred_at, to: copy.find((e) => e.seq === seq)!.occurred_at },
    chain: { ok: chain.ok, firstBadSeq: chain.firstBadSeq ?? null },
    seal: { available, matches },
    caught: caughtBy !== null,
    caughtBy,
  };
}
