// Corrections are new entries: the person leaves the list, the record keeps everything, and a later open brings
// them back.
import { describe, expect, it } from 'vitest';
import { append } from '../src/ledger/append';
import { rebuild } from '../src/ledger/projection';
import { verifyChain } from '../src/ledger/verify';
import { describeEntry } from '../src/ledger/describe';
import { correctionReason } from '../src/matter/corrections';
import { input, MemoryStore } from './ledger/helpers';

const M = '01JMATTERCORRECT0000000000';
const names = { person: (id: string | null) => ({ lee: 'Lee', priya: 'Priya' })[id ?? ''] ?? 'someone', item: () => 'ENG-7' };

describe('corrections', () => {
  it('taking someone off the list removes them from the list, not from the record, and a later open brings them back', async () => {
    const store = new MemoryStore();
    let t = Date.UTC(2026, 11, 6, 9, 0, 0);
    const opts = { now: () => new Date((t += 1000)), sleep: async () => {} };
    await append(store, M, input({ subject: 'priya', actor: 'priya' }), opts);
    await append(store, M, input({ subject: 'lee', actor: 'lee' }), opts);
    await append(store, M, input({ type: 'AMENDMENT', actor: 'priya', subject: 'lee', payload: { kind: 'person-removed', reason: 'Mentioned by mistake' } }), opts);
    let chain = store.rows.get(M)!;
    expect([...rebuild(chain).members.keys()]).toEqual(['priya']);
    expect(chain).toHaveLength(3);
    expect(verifyChain(M, chain).ok).toBe(true);
    expect(describeEntry(chain[2], names)).toBe('Priya took Lee off the list as a correction: "Mentioned by mistake"');

    await append(store, M, input({ subject: 'lee', actor: 'lee', occurred_at: '2026-12-06T11:00:00.000Z' }), opts);
    chain = store.rows.get(M)!;
    expect(rebuild(chain).members.get('lee')?.first_access_at).toBe('2026-12-06T11:00:00.000Z');
  });
  it('describes an item taken out and a changed identification time', () => {
    const e = (payload: Record<string, string>, type: 'ITEM_REMOVED' | 'AMENDMENT') =>
      ({ ...input({ type, actor: 'priya', subject: null, payload }), matter_id: M, seq: 1, recorded_at: 'x', prev_hash: 'x', hash: 'y' }) as Parameters<typeof describeEntry>[0];
    expect(describeEntry(e({ reason: 'Linked by mistake', key: 'ENG-7' }, 'ITEM_REMOVED'), names)).toBe('Priya took ENG-7 out of the matter as a correction: "Linked by mistake"');
    expect(describeEntry(e({ kind: 'identified-at', from: '2026-12-06T10:00:00.000Z', to: '2026-12-06T07:30:00.000Z', reason: 'Board call at 07:30' }, 'AMENDMENT'), names)).toBe(
      'Priya changed when it was identified to 2026-12-06 07:30 UTC (was 2026-12-06 10:00 UTC): "Board call at 07:30"',
    );
  });
  it('needs a real reason', () => {
    expect(correctionReason('  oops ')).toBeNull();
    expect(correctionReason(' Added   by mistake ')).toBe('Added by mistake');
  });
});
