import { describe, expect, it } from 'vitest';
import { append, AppendConflictError, SealedChainError } from '../../src/ledger/append';
import { CanonicalError, canonicalJson } from '../../src/ledger/canonical';
import { evidenceDigest, genesisHash } from '../../src/ledger/hash';
import { verifyAgainstSeal, verifyChain } from '../../src/ledger/verify';
import { buildChain, input, MemoryStore, recompute } from './helpers';

const M = '01JMATTERFALCON00000000000';

describe('canonical JSON', () => {
  it('sorts keys at every level and has no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: null, y: true }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":true,"z":null}]},"b":1}',
    );
  });
  it('rejects non-integers and undefined', () => {
    expect(() => canonicalJson({ a: 1.5 })).toThrow(CanonicalError);
    expect(() => canonicalJson({ a: undefined as unknown as null })).toThrow(CanonicalError);
  });
  it('is stable whatever order keys were inserted in', () => {
    expect(canonicalJson({ x: 1, y: 2 })).toBe(canonicalJson({ y: 2, x: 1 }));
  });
});

describe('chain verification', () => {
  it('verifies a chain of 100 entries', async () => {
    const chain = await buildChain(M, 100);
    const r = verifyChain(M, chain);
    expect(r.ok).toBe(true);
    expect(r.count).toBe(100);
    expect(r.headHash).toBe(chain[99].hash);
  });

  it('starts from the genesis hash of the matter', async () => {
    const chain = await buildChain(M, 1);
    expect(chain[0].prev_hash).toBe(genesisHash(M));
  });

  const fields = ['occurred_at', 'actor', 'subject', 'type', 'source', 'simulated', 'payload', 'item_id'] as const;
  for (const field of fields) {
    it(`detects an edited ${field} at the row that was edited`, async () => {
      const chain = await buildChain(M, 20);
      const row = chain[11];
      const edited = { ...row } as Record<string, unknown>;
      if (field === 'occurred_at') edited.occurred_at = '2026-11-16T13:40:00.000Z';
      else if (field === 'simulated') edited.simulated = !row.simulated;
      else if (field === 'payload') edited.payload = { ...row.payload, basis: 'flagged' };
      else edited[field] = 'tampered';
      chain[11] = edited as unknown as typeof row;
      const r = verifyChain(M, chain);
      expect(r.ok).toBe(false);
      expect(r.firstBadSeq).toBe(12);
      expect(r.problem).toBe('hash-mismatch');
    });
  }

  it('detects a removed row', async () => {
    const chain = await buildChain(M, 10);
    chain.splice(4, 1);
    const r = verifyChain(M, chain);
    expect(r.ok).toBe(false);
    expect(r.problem).toBe('seq-gap');
    expect(r.firstBadSeq).toBe(6);
  });

  it('detects two rows swapped in content', async () => {
    const chain = await buildChain(M, 10);
    const a = chain[3];
    const b = chain[4];
    chain[3] = { ...b, seq: a.seq };
    chain[4] = { ...a, seq: b.seq };
    const r = verifyChain(M, chain);
    expect(r.ok).toBe(false);
    expect(r.firstBadSeq).toBe(4);
  });

  it('detects entries from another matter', async () => {
    const chain = await buildChain(M, 3);
    const r = verifyChain('01JOTHERMATTER000000000000', chain);
    expect(r.ok).toBe(false);
    expect(r.problem).toBe('wrong-matter');
  });

  it('an edit followed by recomputing every hash passes the chain check but fails the seal check', async () => {
    const chain = await buildChain(M, 20);
    const seal = chain[19].hash;
    chain[5] = { ...chain[5], occurred_at: '2026-11-16T13:40:00.000Z' };
    const forged = recompute(M, chain, genesisHash(M));
    expect(verifyChain(M, forged).ok).toBe(true);
    const full = verifyAgainstSeal(M, forged, seal);
    expect(full.sealMatches).toBe(false);
    expect(full.ok).toBe(false);
  });

  it('an untouched chain matches its seal, whatever case the seal is pasted in', async () => {
    const chain = await buildChain(M, 5);
    const full = verifyAgainstSeal(M, chain, ` ${chain[4].hash.toUpperCase()} `);
    expect(full.ok).toBe(true);
    expect(full.sealMatches).toBe(true);
  });
});

describe('append under concurrency', () => {
  it('10 racing appends all succeed within 10 attempts with no gaps', async () => {
    const store = new MemoryStore();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => append(store, M, input(), { sleep: async () => {} })),
    );
    const chain = store.rows.get(M)!;
    expect(chain.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(verifyChain(M, chain).ok).toBe(true);
    expect(Math.max(...results.map((r) => r.attempts))).toBeLessThanOrEqual(10);
  });

  it('gives up with a clear error after the attempt limit', async () => {
    const store = new MemoryStore();
    store.insert = async () => 'duplicate';
    await expect(append(store, M, input(), { sleep: async () => {}, maxAttempts: 3 })).rejects.toBeInstanceOf(
      AppendConflictError,
    );
  });

  it('refuses to add anything after the seal, even when appends race the seal', async () => {
    const store = new MemoryStore();
    await append(store, M, input(), { sleep: async () => {} });
    const raced = await Promise.allSettled([
      append(store, M, input({ type: 'SEALED' }), { sleep: async () => {} }),
      append(store, M, input({ type: 'EXPOSURE_SNAPSHOT' }), { sleep: async () => {} }),
    ]);
    expect(raced.some((r) => r.status === 'fulfilled')).toBe(true);
    const chain = store.rows.get(M)!;
    expect(chain[chain.length - 1].type).toBe('SEALED');
    await expect(append(store, M, input({ type: 'EXPOSURE_SNAPSHOT' }), { sleep: async () => {} })).rejects.toBeInstanceOf(SealedChainError);
    expect(store.rows.get(M)!.length).toBe(chain.length);
    expect(verifyChain(M, store.rows.get(M)!).ok).toBe(true);
  });

  it('keeps separate chains per matter', async () => {
    const store = new MemoryStore();
    const other = '01JMATTERHERON000000000000';
    await Promise.all([append(store, M, input()), append(store, other, input()), append(store, M, input())]);
    expect(store.rows.get(M)!.map((e) => e.seq)).toEqual([1, 2]);
    expect(store.rows.get(other)!.map((e) => e.seq)).toEqual([1]);
  });
});

describe('evidence digest', () => {
  const rows = [
    { id: '01J0003', kind: 'view-event', account_id: 'a' },
    { id: '01J0001', kind: 'view-beacon', account_id: 'b' },
    { id: '01J0002', kind: 'mention', account_id: 'c' },
    { id: '01J0009', kind: 'view-event', account_id: 'd' },
  ];
  it('does not depend on the order rows are read in', () => {
    expect(evidenceDigest(rows, '01J0003').digest).toBe(evidenceDigest([...rows].reverse(), '01J0003').digest);
  });
  it('covers only rows up to the highest sealed id', () => {
    const d = evidenceDigest(rows, '01J0003');
    expect(d.count).toBe(3);
    expect(d.digest).not.toBe(evidenceDigest(rows, '01J0009').digest);
  });
  it('changes if a covered row changes', () => {
    const changed = rows.map((r) => (r.id === '01J0002' ? { ...r, account_id: 'x' } : r));
    expect(evidenceDigest(changed, '01J0003').digest).not.toBe(evidenceDigest(rows, '01J0003').digest);
  });
});
