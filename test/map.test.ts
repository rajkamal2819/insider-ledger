import { describe, expect, it } from 'vitest';
import { countsAt, layout, runningCounts, tickStep, ticks, LABEL_WIDTH, type MapData, type MapPerson } from '../src/map-frame/layout';

const T = (hm: string) => `2026-11-29T${hm}:00.000Z`;
const person = (id: string, o: Partial<MapPerson>): MapPerson => ({
  account_id: id,
  display_name: id,
  status: 'active',
  introduced_by: null,
  notified_at: null,
  notified_via: null,
  first_access_at: null,
  first_access_basis: null,
  simulated: true,
  you: false,
  role: null,
  external: null,
  ack_at: null,
  ended_at: null,
  reason: null,
  first_item: null,
  checkins: [],
  lost_at: null,
  question: false,
  ...o,
});

const data: MapData = {
  codename: 'Kestrel',
  demo: true,
  flaggedAt: T('10:00'),
  announcedAt: null,
  names: {},
  people: [
    person('you', { you: true, first_access_at: T('10:00'), first_access_basis: 'flagged' }),
    person('ana', { first_access_at: T('09:20'), first_access_basis: 'assignee', ack_at: T('10:02') }),
    person('tomas', { introduced_by: 'ana', notified_at: T('10:03'), notified_via: 'comment-mention', first_access_at: T('10:05'), first_access_basis: 'opened' }),
    person('david', { introduced_by: 'tomas', notified_at: T('10:50'), notified_via: 'manual', status: 'notified' }),
    person('kai', { first_access_at: T('11:15'), first_access_basis: 'opened', question: true, checkins: [T('11:20')] }),
  ],
};

describe('spread map layout (F8)', () => {
  const L = layout(data, 1000);
  const row = (id: string) => L.rows.find((r) => r.person.account_id === id)!;

  it('puts people in who-brought-whom-in order, one row each, inside the plot', () => {
    expect(L.rows.map((r) => r.person.account_id)).toEqual(['ana', 'tomas', 'david', 'you', 'kai']);
    for (const r of L.rows) expect(r.nodeX).toBeGreaterThanOrEqual(LABEL_WIDTH);
    expect(L.height).toBe(L.rowsTop + 5 * L.rowHeight + 12);
  });

  it('draws a connector from the introducer at the moment of the introduction', () => {
    expect(row('tomas').parentY).toBe(row('ana').y);
    expect(row('tomas').linkX).toBe(L.x(Date.parse(T('10:03'))));
    expect(row('tomas').toldX).toBe(row('tomas').linkX);
    expect(row('ana').parentY).toBeNull();
  });

  it('places someone told but not opened at the time they were told', () => {
    expect(row('david').origin).toBe('notified-only');
    expect(row('david').nodeX).toBe(L.x(Date.parse(T('10:50'))));
    expect(row('kai').checkinX).toHaveLength(1);
  });

  it('counts recorded access strictly before a moment', () => {
    const steps = runningCounts(data.people);
    expect(countsAt(steps, Date.parse(T('10:05')))).toEqual({ had: 2, told: 3 });
    expect(countsAt(steps, Date.parse(T('10:06')))).toEqual({ had: 3, told: 3 });
    expect(countsAt(steps, Date.parse(T('12:00')))).toEqual({ had: 4, told: 5 });
  });

  it('spaces ticks on round local minutes', () => {
    expect(tickStep(3 * 3600_000, 760)).toBe(30);
    const tk = ticks(Date.parse(T('09:12')), Date.parse(T('11:05')), 30, (t) => t, (t) => new Date(t).toISOString().slice(11, 16), () => 0);
    expect(tk.map((t) => t.label)).toEqual(['09:30', '10:00', '10:30', '11:00']);
    // An Indian Standard Time viewer (UTC+5:30) gets ticks on their own half hours.
    const ist = ticks(Date.parse(T('09:12')), Date.parse(T('10:05')), 60, (t) => t, (t) => new Date(t).toISOString().slice(11, 16), () => -330);
    expect(ist.map((t) => t.label)).toEqual(['09:30']);
  });
});

describe('lineage on the map', () => {
  it('walks from the top of the chain down to the person, and stops at a loop', async () => {
    const { lineage } = await import('../src/map-frame/layout');
    const p = (id: string, by: string | null) => ({ account_id: id, introduced_by: by }) as Parameters<typeof lineage>[0][number];
    const people = [p('you', null), p('ana', 'you'), p('tomas', 'ana'), p('lee', 'tomas'), p('x', 'y'), p('y', 'x')];
    expect(lineage(people, 'lee').map((x) => x.account_id)).toEqual(['you', 'ana', 'tomas', 'lee']);
    expect(lineage(people, 'you').map((x) => x.account_id)).toEqual(['you']);
    expect(lineage(people, 'x').map((x) => x.account_id)).toEqual(['y', 'x']);
    expect(lineage(people, 'nobody')).toEqual([]);
  });
});
