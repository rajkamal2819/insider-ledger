import { describe, expect, it } from 'vitest';
import { describeEntry, type Names } from '../../src/ledger/describe';
import { tamperedCopy, tamperTest } from '../../src/ledger/tamper';
import { verifyChain } from '../../src/ledger/verify';
import type { Entry } from '../../src/ledger/types';
import { buildChain } from './helpers';

const M = '01JMATTERTAMPER0000000000';

describe('tamper test on a copy', () => {
  it('an edit without new hashes fails check 1 at that entry', async () => {
    const chain = await buildChain(M, 12);
    const r = tamperTest(M, chain, 5, 'edit', chain[chain.length - 1].hash);
    expect(r.chain.ok).toBe(false);
    expect(r.chain.firstBadSeq).toBe(5);
    expect(r.caughtBy).toBe('chain');
    expect(Date.parse(r.change.to) - Date.parse(r.change.from)).toBe(3_600_000);
  });

  it('a full rewrite passes check 1 and is caught by the seal', async () => {
    const chain = await buildChain(M, 12);
    const seal = chain[chain.length - 1].hash;
    const r = tamperTest(M, chain, 3, 'rehash', seal);
    expect(r.chain.ok).toBe(true);
    expect(r.seal).toEqual({ available: true, matches: false });
    expect(r.caughtBy).toBe('seal');
  });

  it('without a seal, a full rewrite is not claimed as caught', async () => {
    const chain = await buildChain(M, 6);
    const r = tamperTest(M, chain, 2, 'rehash', null);
    expect(r.caught).toBe(false);
    expect(r.seal.available).toBe(false);
  });

  it('never changes the stored entries', async () => {
    const chain = await buildChain(M, 4);
    const before = JSON.stringify(chain);
    tamperedCopy(M, chain, 1, 'rehash');
    expect(JSON.stringify(chain)).toBe(before);
    expect(verifyChain(M, chain).ok).toBe(true);
  });

  it('rejects an entry that does not exist', async () => {
    const chain = await buildChain(M, 3);
    expect(() => tamperTest(M, chain, 9, 'edit', null)).toThrow();
  });
});

describe('plain-English record lines', () => {
  const names: Names = {
    person: (id) => ({ a: 'Ana', t: 'Tomás', k: 'Kai' })[id ?? ''] ?? 'someone',
    item: (_id, p) => (typeof p.key === 'string' ? p.key : typeof p.item_key === 'string' ? p.item_key : 'the item'),
  };
  const e = (type: Entry['type'], over: Partial<Entry> = {}): Entry => ({
    id: 'x',
    matter_id: M,
    seq: 1,
    type,
    occurred_at: '2026-11-17T14:00:00.000Z',
    recorded_at: '2026-11-17T14:00:00.000Z',
    time_basis: 'action',
    actor: 't',
    subject: 'a',
    item_id: null,
    payload: {},
    source: 'test',
    simulated: false,
    prev_hash: '',
    hash: '',
    ...over,
  });

  it('says who brought whom in, and how', () => {
    expect(describeEntry(e('INTRODUCED', { payload: { via: 'comment-mention' } }), names)).toBe('Tomás brought in Ana with a mention in a comment.');
  });
  it('describes access as opening, never as knowing', () => {
    const line = describeEntry(e('ACCESS_FIRST', { payload: { basis: 'opened', item_key: 'ENG-12' } }), names);
    expect(line).toBe('Ana opened ENG-12 for the first time.');
    expect(line).not.toMatch(/knew|know/i);
  });
  it('marks agent check-ins as not access', () => {
    expect(describeEntry(e('AGENT_CHECKIN', { payload: { item: 'ENG-12' } }), names)).toMatch(/Not counted as access/);
  });
  it('describes history found at flag time', () => {
    expect(describeEntry(e('ACCESS_BACKFILLED', { payload: { basis: 'assignee', item_key: 'ENG-12' } }), names)).toBe('Ana was assigned before the flag (ENG-12).');
  });
  it('describes closing without an announcement, with the reason', () => {
    expect(describeEntry(e('MATTER_STOOD_DOWN', { payload: { reason: 'Not inside information after review.' } }), names)).toBe(
      'Tomás closed the matter without an announcement: "Not inside information after review."',
    );
  });
  it('describes a released item without assuming an announcement', () => {
    expect(describeEntry(e('ITEM_RELEASED', { payload: { key: 'INC-9' } }), names)).toBe('INC-9 was released: notices stopped.');
  });
  it('describes the seal', () => {
    expect(describeEntry(e('SEALED', { seq: 38, payload: { entry_count: 38, evidence_count: 12 } }), names)).toBe('Sealed: 38 entries and 12 evidence rows.');
  });
});

describe('record lines for the viewer', () => {
  const names: Names = { person: (id) => (id === 'me' ? 'You' : 'Tomás'), item: () => 'ENG-12' };
  const base = { id: 'x', matter_id: M, seq: 1, occurred_at: '2026-11-17T14:00:00.000Z', recorded_at: '2026-11-17T14:00:00.000Z', time_basis: 'action' as const, item_id: null, source: 't', simulated: false, prev_hash: '', hash: '' };
  it('reads naturally when the viewer is the subject', () => {
    expect(describeEntry({ ...base, type: 'ACCESS_BACKFILLED', actor: null, subject: 'me', payload: { basis: 'assignee' } }, names)).toBe('You were assigned before the flag (ENG-12).');
    expect(describeEntry({ ...base, type: 'ACCESS_CEASED', actor: 't', subject: 'me', payload: {} }, names)).toBe('Access ended for you.');
    expect(describeEntry({ ...base, type: 'INTRODUCED', actor: 't', subject: 'me', payload: { via: 'assign' } }, names)).toBe('Tomás brought in you by assigning work.');
  });
});
