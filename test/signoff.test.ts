// The blind-spot sign-off, and adding someone found while signing off.
import { describe, expect, it } from 'vitest';
import { attestationLine, checkAnswers, CHANNELS, latestAttestation } from '../src/lifecycle/channels';
import { addWindow, checkTold } from '../src/matter/adding';
import { describeEntry } from '../src/ledger/describe';
import type { Entry } from '../src/ledger/types';

const all = (a: string) => Object.fromEntries(CHANNELS.map((c) => [c.key, a]));
const entry = (payload: Record<string, unknown>, seq = 1) => ({ type: 'ATTESTED', actor: 'o', subject: null, payload, seq, occurred_at: '2026-12-06T10:00:00.000Z' }) as unknown as Entry;

describe('signing off what the app cannot see', () => {
  it('needs an answer for every channel', () => {
    expect(checkAnswers({ ...all('not-used'), chat: undefined }).ok).toBe(false);
    expect(checkAnswers({ ...all('not-used'), chat: 'maybe' }).ok).toBe(false);
    const r = checkAnswers({ ...all('not-used'), calls: 'on-list' });
    expect(r.ok && r.answers.map((a) => a.answer)).toEqual(['not-used', 'not-used', 'on-list', 'not-used', 'not-used', 'not-used']);
  });
  it('reads as one line, and the latest sign-off counts', () => {
    const r = checkAnswers({ ...all('not-used'), calls: 'on-list' });
    const first = entry({ channels: r.ok ? r.answers : [] }, 1);
    const second = entry({ channels: (r.ok ? r.answers : []).map((a) => ({ ...a, answer: 'not-used' })) }, 2);
    expect(attestationLine(first)).toContain('calls and meetings: used, everyone told is on the list');
    expect(attestationLine(first)).toContain('email: not used');
    expect(latestAttestation([first, second])).toBe(second);
    const names = { person: () => 'Priya', item: () => '' };
    expect(describeEntry({ ...first, payload: { ...first.payload, note: 'Board call minuted' } } as Entry, names)).toContain('Priya signed off the channels the app cannot see: email: not used;');
  });
  it('lets an officer add someone until the seal, only if they were told before the announcement', () => {
    const now = Date.parse('2026-12-06T12:00:00.000Z');
    expect(addWindow({ status: 'open' })).toBe('open');
    expect(addWindow({ status: 'disclosed', close_state: 'none' })).toBe('before-seal');
    expect(addWindow({ status: 'disclosed', close_state: 'ceasing' })).toBeNull();
    expect(addWindow({ status: 'closed', close_state: 'done' })).toBeNull();
    expect(checkTold('', 'open', null, now)).toEqual({ ok: true, at: '2026-12-06T12:00:00.000Z' });
    expect(checkTold('', 'before-seal', '2026-12-06T09:00:00.000Z', now).ok).toBe(false);
    expect(checkTold('2026-12-06T08:30:00.000Z', 'before-seal', '2026-12-06T09:00:00.000Z', now)).toEqual({ ok: true, at: '2026-12-06T08:30:00.000Z' });
    expect(checkTold('2026-12-06T09:30:00.000Z', 'before-seal', '2026-12-06T09:00:00.000Z', now).ok).toBe(false);
    expect(checkTold('2026-12-06T13:00:00.000Z', 'open', null, now).ok).toBe(false);
  });
});
