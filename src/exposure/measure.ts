// Exposure gap (F7): how many people could open the matter's items, against how many are on the list.
// A risk indicator, not a list: "could open" says nothing about whether they did.
// Jira issues are counted exactly from browse permission; Confluence pages are not measured yet.

import { listItems } from '../db/repo';
import { rebuild } from '../ledger/projection';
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
}

/** Pure: compares who could open the items with who is on the list. */
export function gap(canView: Set<string>, members: Set<string>) {
  const unrecorded = [...canView].filter((id) => !members.has(id));
  const lostAccess = [...members].filter((id) => !canView.has(id) && !id.startsWith('sim:'));
  return { couldOpen: canView.size, onList: members.size, unrecorded, lostAccess };
}

export async function measureExposure(matterId: string, actor: string): Promise<ExposureResult> {
  const items = await listItems(matterId);
  const jiraItems = items.filter((i) => i.product === 'jira' && i.active_key && i.item_key);
  const canView = new Set<string>();
  for (const it of jiraItems) for (const u of await usersWhoCanView(it.item_key as string)) canView.add(u.accountId);

  const projection = rebuild(await store.readChain(matterId));
  const members = new Set([...projection.members.values()].filter((m) => m.status !== 'ended').map((m) => m.account_id));
  const g = gap(canView, members);
  const names = await displayNames([...g.unrecorded, ...g.lostAccess]);
  const measuredAt = new Date().toISOString();

  await record(matterId, {
    type: 'EXPOSURE_SNAPSHOT',
    occurred_at: measuredAt,
    time_basis: 'detected',
    actor,
    payload: {
      could_open: g.couldOpen,
      on_list: g.onList,
      unrecorded: g.unrecorded.length,
      method: 'jira-browse-permission',
      items_measured: jiraItems.length,
      items_not_measured: items.length - jiraItems.length,
    },
    source: 'user-action',
  });

  return {
    measuredAt,
    couldOpen: g.couldOpen,
    onList: g.onList,
    unrecorded: g.unrecorded.map((id) => ({ accountId: id, name: names.get(id) ?? id })),
    lostAccess: g.lostAccess.map((id) => ({ accountId: id, name: names.get(id) ?? id })),
    itemsMeasured: jiraItems.length,
    itemsNotMeasured: items.length - jiraItems.length,
  };
}
