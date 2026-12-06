// The spread map's geometry (F8): one row per person in "who brought whom in" order, time across, a connector
// for every introduction, and the running count of recorded access above. Pure, so it is tested without a
// browser. The frame (main.ts) only draws what this returns.

import { originOf, spreadTree, type Origin, type SpreadRow } from '../queries/spread';

export interface MapPerson extends SpreadRow {
  you: boolean;
  role: string | null;
  external: string | null;
  ack_at: string | null;
  ended_at: string | null;
  reason: string | null;
  first_item: string | null;
  checkins: string[];
  lost_at: string | null;
  question: boolean;
}

export interface MapData {
  codename: string;
  demo: boolean;
  flaggedAt: string;
  announcedAt: string | null;
  /** Label of the end marker: 'Announced', or 'Closed, not announced'. */
  endLabel?: string;
  people: MapPerson[];
  names: Record<string, string>;
}

export interface MapRow {
  person: MapPerson;
  origin: Origin;
  y: number;
  /** When they were told, if that came before their first access (dashed, waiting). */
  toldX: number | null;
  /** First access, or notification for people who never opened it. */
  nodeX: number;
  endX: number;
  ackX: number | null;
  checkinX: number[];
  lostX: number | null;
  parentY: number | null;
  /** Where the introduction connector leaves the parent's row. */
  linkX: number | null;
}

export interface Tick {
  x: number;
  label: string;
}

export interface Step {
  t: number;
  had: number;
  told: number;
}

export interface Layout {
  width: number;
  height: number;
  left: number;
  right: number;
  bandTop: number;
  bandBottom: number;
  rowsTop: number;
  rowHeight: number;
  t0: number;
  t1: number;
  rows: MapRow[];
  ticks: Tick[];
  steps: Step[];
  maxCount: number;
  flaggedX: number;
  announcedX: number | null;
  endLabel: string;
  x: (t: number) => number;
  t: (x: number) => number;
}

export const LABEL_WIDTH = 236;
export const ROW_HEIGHT = 32;
const BAND_TOP = 8;
const BAND_HEIGHT = 74;
const AXIS_GAP = 30;

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const ok = (n: number) => Number.isFinite(n);

/** Tick spacing in minutes, the smallest that keeps labels about 72 px apart. */
export function tickStep(spanMs: number, plotWidth: number): number {
  const steps = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440];
  for (const s of steps) if ((s * 60_000 * plotWidth) / Math.max(spanMs, 1) >= 72) return s;
  return 1440;
}

/** Local-time ticks on round minutes. `hm` formats a time (injected, so tests are zone-independent). */
export function ticks(t0: number, t1: number, stepMin: number, x: (t: number) => number, hm: (t: number) => string, tzOffsetMin: (t: number) => number): Tick[] {
  const step = stepMin * 60_000;
  const local = (t: number) => t - tzOffsetMin(t) * 60_000;
  let t = Math.ceil(local(t0) / step) * step + tzOffsetMin(t0) * 60_000;
  const out: Tick[] = [];
  for (let i = 0; t <= t1 && i < 60; i++, t += step) out.push({ x: x(t), label: hm(t) });
  return out;
}

/** The running count: people with recorded access, and people on the list (told or opened), after each change. */
export function runningCounts(people: MapPerson[]): Step[] {
  const changes = new Set<number>();
  for (const p of people) for (const v of [ms(p.first_access_at), ms(p.notified_at)]) if (ok(v)) changes.add(v);
  return [...changes]
    .sort((a, b) => a - b)
    .map((t) => ({
      t,
      had: people.filter((p) => ok(ms(p.first_access_at)) && ms(p.first_access_at) <= t).length,
      told: people.filter((p) => [ms(p.first_access_at), ms(p.notified_at)].some((v) => ok(v) && v <= t)).length,
    }));
}

export function layout(d: MapData, width: number): Layout {
  const people = d.people;
  const times: number[] = [ms(d.flaggedAt)];
  for (const p of people) for (const v of [ms(p.first_access_at), ms(p.notified_at), ms(p.ack_at), ms(p.lost_at), ...p.checkins.map(ms)]) if (ok(v)) times.push(v);
  if (d.announcedAt) times.push(ms(d.announcedAt));
  const finite = times.filter(ok);
  const lo = Math.min(...finite);
  const hi = Math.max(...finite, lo + 10 * 60_000);
  const pad = Math.max(5 * 60_000, (hi - lo) * 0.04);
  const t0 = lo - pad;
  const t1 = hi + pad;
  const left = LABEL_WIDTH;
  const right = Math.max(left + 200, width - 18);
  const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (right - left);
  const tOf = (px: number) => t0 + ((px - left) / (right - left)) * (t1 - t0);

  const bandTop = BAND_TOP;
  const bandBottom = BAND_TOP + BAND_HEIGHT;
  const rowsTop = bandBottom + AXIS_GAP;
  const order = spreadTree(people);
  const byId = new Map(people.map((p) => [p.account_id, p]));
  const rowY = new Map<string, number>();
  order.forEach((n, i) => rowY.set(n.account_id, rowsTop + i * ROW_HEIGHT + ROW_HEIGHT / 2));
  const end = d.announcedAt ? ms(d.announcedAt) : t1;

  const rows: MapRow[] = order.map((n) => {
    const p = byId.get(n.account_id)!;
    const first = ms(p.first_access_at);
    const told = ms(p.notified_at);
    const nodeT = ok(first) ? first : told;
    const stop = [ms(p.ended_at), ms(p.lost_at), end].filter(ok);
    const parentY = n.parent ? (rowY.get(n.parent) ?? null) : null;
    return {
      person: p,
      origin: originOf(p),
      y: rowY.get(n.account_id)!,
      toldX: ok(told) && (!ok(first) || told < first) ? x(told) : null,
      nodeX: x(ok(nodeT) ? nodeT : t0),
      endX: x(Math.max(Math.min(...stop), ok(nodeT) ? nodeT : t0)),
      ackX: ok(ms(p.ack_at)) ? x(ms(p.ack_at)) : null,
      checkinX: p.checkins.map(ms).filter(ok).map(x),
      lostX: ok(ms(p.lost_at)) ? x(ms(p.lost_at)) : null,
      parentY,
      linkX: parentY !== null && ok(told) ? x(told) : null,
    };
  });

  const steps = runningCounts(people);
  return {
    width,
    height: rowsTop + rows.length * ROW_HEIGHT + 12,
    left,
    right,
    bandTop,
    bandBottom,
    rowsTop,
    rowHeight: ROW_HEIGHT,
    t0,
    t1,
    rows,
    ticks: [],
    steps,
    maxCount: Math.max(1, ...steps.map((s) => s.told)),
    flaggedX: x(ms(d.flaggedAt)),
    announcedX: d.announcedAt ? x(ms(d.announcedAt)) : null,
    endLabel: d.endLabel ?? 'Announced',
    x,
    t: tOf,
  };
}

/** Recorded access and people told strictly before a moment: what the readout by the slider says. */
export function countsAt(steps: Step[], t: number): { had: number; told: number } {
  let had = 0;
  let told = 0;
  for (const s of steps) {
    if (s.t >= t) break;
    had = s.had;
    told = s.told;
  }
  return { had, told };
}

/** Pure: who brought whom in, from the top of the chain down to this person. A loop in the data stops the walk. */
export function lineage(people: MapPerson[], accountId: string): MapPerson[] {
  const by = new Map(people.map((p) => [p.account_id, p]));
  const out: MapPerson[] = [];
  const seen = new Set<string>();
  let cur = by.get(accountId);
  while (cur && !seen.has(cur.account_id)) {
    out.unshift(cur);
    seen.add(cur.account_id);
    cur = cur.introduced_by ? by.get(cur.introduced_by) : undefined;
  }
  return out;
}
