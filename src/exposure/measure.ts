// Exposure gap (F7): how many people could open the matter's items, against how many are on the list.
// A risk indicator, not a list: "could open" says nothing about whether they did.
// Jira issues are counted exactly from browse permission; Confluence pages are not measured yet.

import { getMatter, listItems } from '../db/repo';
import { listAccessLoss } from '../db/lifecycle';
import { EXPOSURE_EXTRA } from '../demo/script';
import { rebuild, type Membership } from '../ledger/projection';
import { isAtlassianId } from '../util/ids';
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
  /** False once the matter has stopped recording: the measurement is shown, not added to the record. */
  recorded: boolean;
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
  const jiraItems = items.filter((i) => i.product === 'jira' && i.active_key && i.item_key);
  const canView = new Set<string>();
  for (const it of jiraItems) for (const u of await usersWhoCanView(it.item_key as string)) canView.add(u.accountId);

  const projection = rebuild(await store.readChain(matterId));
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

  // Only an open matter records the measurement. After the announcement (or close) it is shown for reference,
  // so viewing Exposure on a closed or sealed matter never adds to its record.
  const recorded = matter?.status === 'open';
  if (recorded) await record(matterId, {
    type: 'EXPOSURE_SNAPSHOT',
    occurred_at: measuredAt,
    time_basis: 'detected',
    actor,
    payload: {
      could_open: couldOpen,
      on_list: g.onList,
      unrecorded,
      method: 'jira-browse-permission',
      items_measured: jiraItems.length,
      items_not_measured: items.length - jiraItems.length,
      ...(sim ? { simulated_could_open: sim.couldOpen, simulated_unrecorded: sim.unrecorded } : {}),
    },
    source: 'user-action',
    simulated: Boolean(sim),
  });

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
  };
}
