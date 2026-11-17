// Verification. Two separate checks, because the first alone is not enough:
//   1. chain: every entry's hash follows from the one before it;
//   2. seal: the head of the chain equals a seal hash obtained independently (from the Jira issue,
//      the notification email or the export header). Someone who edits a row and recomputes every
//      later hash passes check 1 and fails check 2.
// See workspace/plan/04_feature_specs.md F9.

import { entryHash, genesisHash } from './hash';
import type { Entry } from './types';

export type ChainProblem =
  | 'empty'
  | 'wrong-matter'
  | 'seq-gap'
  | 'prev-hash-mismatch'
  | 'hash-mismatch'
  | 'malformed';

export interface ChainResult {
  ok: boolean;
  count: number;
  headHash: string | null;
  /** Sequence number of the first bad entry, when ok is false. */
  firstBadSeq?: number;
  problem?: ChainProblem;
  detail?: string;
}

export function verifyChain(matterId: string, entries: Entry[]): ChainResult {
  if (entries.length === 0) {
    return { ok: false, count: 0, headHash: null, problem: 'empty' };
  }
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  let prev = genesisHash(matterId);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    const expectedSeq = i + 1;
    const fail = (problem: ChainProblem, detail: string): ChainResult => ({
      ok: false,
      count: sorted.length,
      headHash: null,
      firstBadSeq: e.seq,
      problem,
      detail,
    });
    if (e.matter_id !== matterId) return fail('wrong-matter', `entry belongs to ${e.matter_id}`);
    if (e.seq !== expectedSeq) return fail('seq-gap', `expected seq ${expectedSeq}, found ${e.seq}`);
    if (e.prev_hash !== prev) return fail('prev-hash-mismatch', 'prev_hash does not match the entry before it');
    let recomputed: string;
    try {
      recomputed = entryHash(prev, e);
    } catch (err) {
      return fail('malformed', (err as Error).message);
    }
    if (recomputed !== e.hash) return fail('hash-mismatch', 'stored hash does not match the entry contents');
    prev = e.hash;
  }
  return { ok: true, count: sorted.length, headHash: prev };
}

export interface FullResult {
  chain: ChainResult;
  /** null when no independent seal was supplied. */
  sealMatches: boolean | null;
  ok: boolean;
}

export function verifyAgainstSeal(matterId: string, entries: Entry[], independentSeal: string | null): FullResult {
  const chain = verifyChain(matterId, entries);
  if (!chain.ok) return { chain, sealMatches: null, ok: false };
  if (independentSeal === null) return { chain, sealMatches: null, ok: true };
  const sealMatches = chain.headHash === independentSeal.trim().toLowerCase();
  return { chain, sealMatches, ok: sealMatches };
}
