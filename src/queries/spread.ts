// How the information spread, and who had recorded access at a given moment (F8).
// Pure functions over register rows, shared by the console and (later) the Rovo actions and export,
// so every surface answers the same question the same way. "Before" means strictly earlier.

export interface SpreadRow {
  account_id: string;
  display_name: string;
  status: string;
  introduced_by: string | null;
  notified_at: string | null;
  notified_via: string | null;
  first_access_at: string | null;
  first_access_basis: string | null;
  simulated?: boolean;
}

export type Origin = 'flagged' | 'brought-in' | 'before-the-flag' | 'self-discovered' | 'notified-only';

export interface SpreadNode {
  account_id: string;
  display_name: string;
  depth: number;
  parent: string | null;
  origin: Origin;
  /** The earliest recorded time for this person: first access, or notification if they never opened it. */
  at: string | null;
  via: string | null;
}

const HISTORY = new Set(['reporter', 'assignee', 'commenter', 'editor', 'author']);

export function originOf(r: SpreadRow): Origin {
  if (r.first_access_basis === 'flagged') return 'flagged';
  if (r.introduced_by) return r.first_access_at ? 'brought-in' : 'notified-only';
  if (r.first_access_basis && HISTORY.has(r.first_access_basis)) return 'before-the-flag';
  if (r.first_access_at) return 'self-discovered';
  return 'notified-only';
}

/** Depth-first order: roots by time, each followed by the people they brought in. Cycles are cut. */
export function spreadTree(rows: SpreadRow[]): SpreadNode[] {
  const byId = new Map(rows.map((r) => [r.account_id, r]));
  const time = (r: SpreadRow) => r.first_access_at ?? r.notified_at ?? '9999';
  const children = new Map<string, SpreadRow[]>();
  const roots: SpreadRow[] = [];
  for (const r of rows) {
    const parent = r.introduced_by && byId.has(r.introduced_by) && r.introduced_by !== r.account_id ? r.introduced_by : null;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), r]);
    else roots.push(r);
  }
  const out: SpreadNode[] = [];
  const seen = new Set<string>();
  const visit = (r: SpreadRow, depth: number, parent: string | null) => {
    if (seen.has(r.account_id)) return;
    seen.add(r.account_id);
    out.push({
      account_id: r.account_id,
      display_name: r.display_name,
      depth,
      parent,
      origin: originOf(r),
      at: r.first_access_at ?? r.notified_at,
      via: r.notified_via,
    });
    for (const c of [...(children.get(r.account_id) ?? [])].sort((a, b) => (time(a) < time(b) ? -1 : 1))) visit(c, depth + 1, r.account_id);
  };
  for (const r of [...roots].sort((a, b) => (time(a) < time(b) ? -1 : 1))) visit(r, 0, null);
  // Anyone left (only possible with an introduction cycle) is listed at the top level.
  for (const r of rows) visit(r, 0, null);
  return out;
}

export interface AccessAt {
  had: SpreadRow[];
  notifiedOnly: SpreadRow[];
}

/** People with recorded access strictly before the time, and people only notified by then. */
export function whoHadAccessBefore(rows: SpreadRow[], iso: string): AccessAt {
  const had = rows.filter((r) => r.first_access_at !== null && r.first_access_at < iso);
  const notifiedOnly = rows.filter((r) => r.notified_at !== null && r.notified_at < iso && !(r.first_access_at !== null && r.first_access_at < iso));
  const byTime = (a: SpreadRow, b: SpreadRow) => ((a.first_access_at ?? a.notified_at ?? '') < (b.first_access_at ?? b.notified_at ?? '') ? -1 : 1);
  return { had: had.sort(byTime), notifiedOnly: notifiedOnly.sort(byTime) };
}

/** The time span a scrubber should cover: from the earliest recorded time to the latest (or now). */
export function timeline(rows: SpreadRow[], now: string): { start: string; end: string } {
  const times = rows.flatMap((r) => [r.first_access_at, r.notified_at]).filter((t): t is string => Boolean(t)).sort();
  const start = times[0] ?? now;
  const last = times[times.length - 1] ?? now;
  return { start, end: last > now ? last : now };
}
