// When inside information was identified: the flag time by default, or an earlier time an officer declares.
import { describe, expect, it } from 'vitest';
import { checkIdentified, identifiedPayload } from '../src/matter/flag';
import { describeEntry } from '../src/ledger/describe';
import { input } from './ledger/helpers';
import type { Entry } from '../src/ledger/types';

const NOW = Date.parse('2026-12-06T10:00:00.000Z');

describe('identification time', () => {
  it('is the flag time when nothing is declared', () => {
    const r = checkIdentified('', '', NOW);
    expect(r).toEqual({ ok: true, at: '2026-12-06T10:00:00.000Z', declared: false, note: null });
    if (r.ok) expect(identifiedPayload(r)).toEqual({ identified_at: '2026-12-06T10:00:00.000Z', identified_basis: 'flag', identified_note: null });
  });
  it('takes an earlier declared time with a reason', () => {
    const r = checkIdentified('2026-12-06T07:30:00.000Z', ' Decided on the   07:30 call ', NOW);
    expect(r).toEqual({ ok: true, at: '2026-12-06T07:30:00.000Z', declared: true, note: 'Decided on the 07:30 call' });
  });
  it('refuses a future time, a missing reason and nonsense', () => {
    expect(checkIdentified('2026-12-06T11:00:00.000Z', 'board call', NOW).ok).toBe(false);
    expect(checkIdentified('2026-12-06T07:30:00.000Z', '', NOW).ok).toBe(false);
    expect(checkIdentified('yesterday-ish', 'board call', NOW).ok).toBe(false);
  });
  it('the record says when it was identified, and how the officer knows', () => {
    const e = {
      ...input({ type: 'MATTER_OPENED', subject: null, item_id: null, payload: { codename: 'Falcon', identified_at: '2026-12-06T07:30:00.000Z', identified_basis: 'declared', identified_note: 'Decided on the 07:30 call' } }),
      matter_id: 'm',
      seq: 1,
      recorded_at: '2026-12-06T10:00:00.000Z',
      prev_hash: 'x',
      hash: 'y',
    } as Entry;
    const names = { person: (id: string | null) => (id === 'acct-priya' ? 'Priya' : 'someone'), item: () => 'the issue' };
    expect(describeEntry(e, names)).toContain('Identified earlier, at 2026-12-06 07:30 UTC: "Decided on the 07:30 call"');
  });
});
