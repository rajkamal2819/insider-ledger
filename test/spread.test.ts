import { describe, expect, it } from 'vitest';
import { spreadTree, timeline, whoHadAccessBefore, type SpreadRow } from '../src/queries/spread';

const T = (hm: string) => `2026-11-17T${hm}:00.000Z`;
const row = (id: string, o: Partial<SpreadRow>): SpreadRow => ({
  account_id: id,
  display_name: id,
  status: 'active',
  introduced_by: null,
  notified_at: null,
  notified_via: null,
  first_access_at: null,
  first_access_basis: null,
  ...o,
});

const rows: SpreadRow[] = [
  row('mira', { first_access_at: T('14:02'), first_access_basis: 'flagged' }),
  row('dev', { first_access_at: T('13:50'), first_access_basis: 'assignee' }),
  row('nina', { introduced_by: 'dev', notified_at: T('14:05'), notified_via: 'assign', first_access_at: T('14:07'), first_access_basis: 'opened' }),
  row('sam', { introduced_by: 'nina', notified_at: T('14:11'), notified_via: 'comment-mention', first_access_at: T('14:13'), first_access_basis: 'opened' }),
  row('jo', { introduced_by: 'sam', notified_at: T('14:20'), notified_via: 'comment-mention' }),
  row('raj', { first_access_at: T('14:25'), first_access_basis: 'opened' }),
];

describe('spread tree', () => {
  it('orders roots by time and nests people under who brought them in', () => {
    const t = spreadTree(rows);
    expect(t.map((n) => `${'  '.repeat(n.depth)}${n.account_id}:${n.origin}`)).toEqual([
      'dev:before-the-flag',
      '  nina:brought-in',
      '    sam:brought-in',
      '      jo:notified-only',
      'mira:flagged',
      'raj:self-discovered',
    ]);
  });
  it('survives an introduction cycle', () => {
    const cyc = [row('a', { introduced_by: 'b', first_access_at: T('10:00') }), row('b', { introduced_by: 'a', first_access_at: T('10:01') })];
    expect(spreadTree(cyc).map((n) => n.account_id).sort()).toEqual(['a', 'b']);
  });
});

describe('who had access before', () => {
  it('counts strictly earlier access and lists notified-only people separately', () => {
    const r = whoHadAccessBefore(rows, T('14:13'));
    expect(r.had.map((x) => x.account_id)).toEqual(['dev', 'mira', 'nina']);
    expect(r.notifiedOnly.map((x) => x.account_id)).toEqual(['sam']);
  });
  it('gives the span for the scrubber', () => {
    expect(timeline(rows, T('15:00'))).toEqual({ start: T('13:50'), end: T('15:00') });
  });
});

import { gap } from '../src/exposure/measure';

describe('exposure gap', () => {
  it('splits could-open into recorded and unrecorded, and finds lost access', () => {
    const g = gap(new Set(['a', 'b', 'c', 'd']), new Set(['a', 'b', 'x', 'sim:jo']));
    expect(g).toEqual({ couldOpen: 4, onList: 4, unrecorded: ['c', 'd'], lostAccess: ['x'] });
  });
});
