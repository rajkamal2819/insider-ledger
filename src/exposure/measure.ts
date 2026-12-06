// Exposure gap (F7): how many people could open the matter's items, against how many are on the list.
// A risk indicator, not a list: "could open" says nothing about whether they did.
// Jira issues are counted exactly from browse permission; Confluence pages are not measured yet.

import { getMatter, listItems } from '../db/repo';
import { listAccessLoss } from '../db/lifecycle';
import { EXPOSURE_EXTRA } from '../demo/script';
import { rebuild, type Membership } from '../ledger/projection';
import { isAtlassianId, isOutsideId } from '../util/ids';
import { record, store } from '../ledger/service';
import { usersWhoCanView } from '../platform/jira';
import { displayNames } from '../matter/register';

export interface ExposureResult {
  measuredAt: string;
  couldOpen: number;
  onList: number;
  /** Could open the work and have no record on the list. */
  unrecorded: { accountId: string; name: string }[];
  /** On the list but can no longer open any item. */
  lostAccess: { accountId: string; name: string }[];
  itemsMeasured: number;
  itemsNotMeasured: number;
  /** Demo matters only: the scenario's simulated people, counted on top of the real measurement and labelled. */
  simulated: SimulatedExposure | null;
  /** True when this measurement was added to the record: only on an open matter, and only when it changed. */
  recorded: boolean;
  /** The real people alone, without the demo scenario's simulated share. */
  real: { couldOpen: number; onList: number; unrecorded: number };
  /** Everyone on the list, split by whether they can open the work now: reconciles with the register's count. */
  listed: Listed;
  /** Keys of the Jira issues measured, root first. */
  itemKeys: string[];
}

export interface Listed {
  total: number;
  canOpen: number;
  outside: number;
  ended: number;
  cannotOpen: number;
  simulatedCannotOpen: number;
}

/**
 * Pure: everyone on the list (the register's count), split by whether they can open the work now. Its canOpen is
 * the "of them on the list" figure; the rest explains the difference.
 */
export function reconcile(all: Membership[], canView: Set<string>, simLost: Set<string>): Listed {
  const out: Listed = { total: all.length, canOpen: 0, outside: 0, ended: 0, cannotOpen: 0, simulatedCannotOpen: 0 };
  for (const m of all) {
    if (m.status === 'ended') out.ended++;
    else if (isOutsideId(m.account_id)) out.outside++;
    else if (m.simulated || m.account_id.startsWith('sim:')) {
      if (m.first_access_at !== null && !simLost.has(m.account_id)) out.canOpen++;
      else out.simulatedCannotOpen++;
    } else if (canView.has(m.account_id)) out.canOpen++;
    else out.cannotOpen++;
  }
  return out;
}

const SNAPSHOT_FIELDS = ['could_open', 'on_list', 'unrecorded', 'items_measured', 'items_not_measured', 'simulated_could_open', 'simulated_unrecorded'];

/** Pure: whether a new measurement says anything the last recorded one did not. */
export function snapshotChanged(last: Record<string, unknown> | null, next: Record<string, unknown>): boolean {
  if (!last) return true;
  return SNAPSHOT_FIELDS.some((k) => (last[k] ?? null) !== (next[k] ?? null));
}

export interface SimulatedExposure {
  couldOpen: number;
  unrecorded: number;
  groups: { group: string; count: number }[];
}

/** Pure: compares who could open the items with who is on the list. */
export function gap(canView: Set<string>, members: Set<string>) {
  const unrecorded = [...canView].filter((id) => !members.has(id));
  const lostAccess = [...members].filter((id) => !canView.has(id) && isAtlassianId(id));
  return { couldOpen: canView.size, onList: members.size, unrecorded, lostAccess };
}

/**
 * Pure: the demo scenario's simulated share. Cast members who opened the work and can still open it, plus the
 * scenario's project-role members with no record. Only once the cast has played.
 */
export function simulatedExposure(members: Membership[], simLost: Set<string>): SimulatedExposure | null {
  const sim = members.filter((m) => m.simulated || m.account_id.startsWith('sim:'));
  if (!sim.length) return null;
  const withAccess = sim.filter((m) => m.first_access_at !== null && m.status !== 'ended' && !simLost.has(m.account_id));
  const unrecorded = EXPOSURE_EXTRA.reduce((a, g) => a + g.count, 0);
  return { couldOpen: withAccess.length + unrecorded, unrecorded, groups: EXPOSURE_EXTRA };
}

export async function measureExposure(matterId: string, actor: string): Promise<ExposureResult> {
  const matter = await getMatter(matterId);
  const isDemo = Boolean(matter && Number(matter.is_demo));
  const items = await listItems(matterId);
  const jiraItems = items
    .filter((i) => i.product === 'jira' && i.active_key && i.item_key)
    .sort((a, b) => (a.origin === 'root' ? -1 : b.origin === 'root' ? 1 : String(a.item_key).localeCompare(String(b.item_key), undefined, { numeric: true })));
  const canView = new Set<string>();
  for (const it of jiraItems) for (const u of await usersWhoCanView(it.item_key as string)) canView.add(u.accountId);

  const chain = await store.readChain(matterId);
  const projection = rebuild(chain);
  const all = [...projection.members.values()];
  const members = new Set(all.filter((m) => m.status !== 'ended').map((m) => m.account_id));
  const g = gap(canView, members);
  const simLost = isDemo
    ? (await listAccessLoss(matterId)).filter((l) => l.status !== 'dismissed' && l.account_id.startsWith('sim:')).map((l) => l.account_id)
    : [];
  const sim = isDemo ? simulatedExposure(all, new Set(simLost)) : null;
  const lost = [...g.lostAccess, ...simLost];
  const names = await displayNames([...g.unrecorded, ...lost]);
  const measuredAt = new Date().toISOString();
  const couldOpen = g.couldOpen + (sim?.couldOpen ?? 0);
  const unrecorded = g.unrecorded.length + (sim?.unrecorded ?? 0);
  const payload = {
    could_open: couldOpen,
    on_list: g.onList,
    unrecorded,
    method: 'jira-browse-permission',
    items_measured: jiraItems.length,
    items_not_measured: items.length - jiraItems.length,
    ...(sim ? { simulated_could_open: sim.couldOpen, simulated_unrecorded: sim.unrecorded } : {}),
  };

  // Only an open matter records a measurement, and only when it differs from the last one recorded, so looking
  // at Exposure never fills the record. After the announcement (or close) it is shown for reference only.
  const last = [...chain].reverse().find((e) => e.type === 'EXPOSURE_SNAPSHOT');
  const recorded = matter?.status === 'open' && snapshotChanged(last ? (last.payload as Record<string, unknown>) : null, payload);
  if (recorded) {
    await record(matterId, {
      type: 'EXPOSURE_SNAPSHOT',
      occurred_at: measuredAt,
      time_basis: 'detected',
      actor,
      payload,
      source: 'user-action',
      simulated: Boolean(sim),
    });
  }

  return {
    measuredAt,
    couldOpen,
    onList: g.onList,
    unrecorded: g.unrecorded.map((id) => ({ accountId: id, name: names.get(id) ?? id })),
    lostAccess: lost.map((id) => ({ accountId: id, name: names.get(id) ?? id })),
    itemsMeasured: jiraItems.length,
    itemsNotMeasured: items.length - jiraItems.length,
    simulated: sim,
    recorded,
    real: { couldOpen: g.couldOpen, onList: g.couldOpen - g.unrecorded.length, unrecorded: g.unrecorded.length },
    listed: reconcile(all, canView, new Set(simLost)),
    itemKeys: jiraItems.map((i) => i.item_key as string),
  };
}
