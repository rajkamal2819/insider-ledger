// Exposure: the figures reconcile with the register, and looking at the tab only records what changed.
import { describe, expect, it } from 'vitest';
import { reconcile, snapshotChanged } from '../src/exposure/measure';
import { projectOf, taskBody, taskSummary } from '../src/exposure/task';
import type { Membership } from '../src/ledger/projection';

function member(id: string, o: Partial<Membership> = {}): Membership {
  return {
    matter_id: 'm', account_id: id, status: 'active', notified_at: null, notified_via: null, introduced_by: null,
    first_access_at: '2026-12-06T09:00:00.000Z', first_access_item_id: 'i1', first_access_basis: 'opened', access_sources: null,
    reason: null, reason_by: null, reason_at: null, ack_at: null, ack_text_version: null, ended_at: null, ended_basis: null,
    ended_confirmed_by: null, unexplained: false, unexplained_outcome: null, agent_checkins: 0, simulated: false, last_seq: 1, ...o,
  };
}

describe('exposure reconciles with the register', () => {
  it('splits everyone on the list by whether they can open the work now', () => {
    const all = [
      member('a'),
      member('b'),
      member('gone'),
      member('ended', { status: 'ended' }),
      member('ext:01JEXT0000000000000000000A'),
      member('sim:kai', { simulated: true }),
      member('sim:ravi', { simulated: true }),
      member('sim:told', { simulated: true, first_access_at: null, status: 'notified' }),
    ];
    const r = reconcile(all, new Set(['a', 'b', 'stranger']), new Set(['sim:ravi']));
    expect(r).toEqual({ total: 8, canOpen: 3, outside: 1, ended: 1, cannotOpen: 1, simulatedCannotOpen: 2 });
    expect(r.canOpen + r.outside + r.ended + r.cannotOpen + r.simulatedCannotOpen).toBe(r.total);
  });
  it('records a measurement only when a figure changed', () => {
    const base = { could_open: 34, on_list: 21, unrecorded: 17, items_measured: 4, items_not_measured: 0, simulated_could_open: 31, simulated_unrecorded: 15, method: 'x' };
    expect(snapshotChanged(null, base)).toBe(true);
    expect(snapshotChanged(base, { ...base, method: 'y' })).toBe(false);
    expect(snapshotChanged(base, { ...base, unrecorded: 16 })).toBe(true);
    const { simulated_could_open: _a, simulated_unrecorded: _b, ...real } = base;
    expect(snapshotChanged(real, { ...real })).toBe(false);
  });
});

describe('the task for the project admin', () => {
  it('lists people as plain text, mentions only the project lead, and names no summary', () => {
    const doc = taskBody({ codename: 'Falcon', keys: ['INC-14', 'ENG-3'], names: ['Ana Lindqvist', 'Lee Park'], leadId: 'acct-lead', rootProject: 'INC' });
    const json = JSON.stringify(doc);
    expect(json).toContain('These 2 people can open INC-14, ENG-3');
    expect(json).toContain('"text":"Ana Lindqvist"');
    const mentions = [...json.matchAll(/"type":"mention","attrs":\{"id":"([^"]+)"/g)].map((m) => m[1]);
    expect(mentions).toEqual(['acct-lead']);
    expect(taskSummary('Falcon', 'INC-14')).toBe('Insider Ledger · Falcon: review who can open INC-14');
    expect(projectOf('INC-14')).toBe('INC');
  });
  it('still reads well when the project has no lead', () => {
    const json = JSON.stringify(taskBody({ codename: 'Falcon', keys: ['INC-14'], names: ['Lee Park'], leadId: null, rootProject: 'INC' }));
    expect(json).toContain('For whoever administers INC.');
    expect(json).not.toContain('"type":"mention"');
  });
});
