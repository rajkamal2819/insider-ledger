// Corrections (F4): the record is append-only, so a mistake is put right by a new entry that says what changed, who
// changed it and why. Three corrections: take a person off the list (added in error), take an item out of the matter
// (joined in error), and change when the information was identified. Only while the matter is open.

import { getMatter, listItems } from '../db/repo';
import { releaseGuard, removeItem, setIdentifiedAt } from '../db/lifecycle';
import { rebuild } from '../ledger/projection';
import { record, store } from '../ledger/service';
import { deleteIssueProperty } from '../platform/jira';
import { putPageProperty } from '../platform/confluence';
import { FLAG_PROPERTY } from './constants';
import { nowIso } from '../util/ids';
import { errText } from '../util/log';

export type CorrectionResult = { ok: true } | { ok: false; code: string; message: string };

/** Pure: a correction's reason, tidied, or null when it is too short to explain anything. */
export function correctionReason(input: unknown): string | null {
  const r = String(input ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
  return r.length >= 5 ? r : null;
}

async function openMatter(matterId: string) {
  const m = await getMatter(matterId);
  return m && m.status === 'open' ? m : null;
}

export async function removePerson(officer: string, matterId: string, accountId: string, reasonInput: unknown): Promise<CorrectionResult> {
  const reason = correctionReason(reasonInput);
  if (!reason) return { ok: false, code: 'invalid', message: 'Say why this person should not be on the list.' };
  if (!(await openMatter(matterId))) return { ok: false, code: 'state', message: 'Corrections are made while the matter is open.' };
  const member = rebuild(await store.readChain(matterId)).members.get(accountId);
  if (!member) return { ok: false, code: 'not-found', message: 'That person is not on the list.' };
  await record(matterId, {
    type: 'AMENDMENT',
    time_basis: 'action',
    actor: officer,
    subject: accountId,
    payload: { kind: 'person-removed', reason, was_status: member.status },
    source: 'user-action',
    simulated: member.simulated,
  });
  // If they open the work again, that is a new first access and they come back on the list.
  await releaseGuard(matterId, accountId);
  return { ok: true };
}

export async function removeMatterItem(officer: string, matterId: string, itemId: string, reasonInput: unknown): Promise<CorrectionResult> {
  const reason = correctionReason(reasonInput);
  if (!reason) return { ok: false, code: 'invalid', message: 'Say why this item should not be in the matter.' };
  if (!(await openMatter(matterId))) return { ok: false, code: 'state', message: 'Corrections are made while the matter is open.' };
  const item = (await listItems(matterId)).find((i) => i.id === itemId);
  if (!item || !item.active_key) return { ok: false, code: 'not-found', message: 'That item is not in the matter.' };
  if (item.origin === 'root') return { ok: false, code: 'invalid', message: 'The item the matter started from stays. To end the matter, close it without an announcement.' };
  if (!(await removeItem(itemId, nowIso()))) return { ok: false, code: 'state', message: 'That item was already taken out.' };
  await record(matterId, {
    type: 'ITEM_REMOVED',
    time_basis: 'action',
    actor: officer,
    item_id: itemId,
    payload: { key: item.item_key, title: item.title, product: item.product, reason },
    source: 'user-action',
  });
  // The item stops showing the notice and the panel. A failure here is repaired by nothing else, so it is logged.
  try {
    if (item.product === 'jira') await deleteIssueProperty(item.external_id, FLAG_PROPERTY);
    else await putPageProperty(item.external_id, FLAG_PROPERTY, { matterId, state: 'removed' });
  } catch (err) {
    console.error('correction: could not clear the item property', errText(err));
  }
  return { ok: true };
}

export async function changeIdentified(officer: string, matterId: string, atInput: unknown, reasonInput: unknown): Promise<CorrectionResult> {
  const reason = correctionReason(reasonInput);
  if (!reason) return { ok: false, code: 'invalid', message: 'Say how you know when it was identified.' };
  const matter = await openMatter(matterId);
  if (!matter) return { ok: false, code: 'state', message: 'Corrections are made while the matter is open.' };
  const ms = Date.parse(String(atInput ?? ''));
  if (Number.isNaN(ms)) return { ok: false, code: 'invalid', message: 'Give the date and time it was identified.' };
  if (ms > Date.now() + 60_000) return { ok: false, code: 'invalid', message: 'The identification time cannot be in the future.' };
  const at = new Date(ms).toISOString();
  if (at === matter.identified_at) return { ok: false, code: 'invalid', message: 'That is already the identification time.' };
  await setIdentifiedAt(matterId, at);
  await record(matterId, {
    type: 'AMENDMENT',
    time_basis: 'declared',
    actor: officer,
    payload: { kind: 'identified-at', from: matter.identified_at, to: at, reason },
    source: 'user-action',
  });
  return { ok: true };
}
