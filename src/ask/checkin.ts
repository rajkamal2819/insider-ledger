// check-access (F12): an AI agent asks, before working on an item, whether it is flagged. The answer is only
// about the caller. If the caller cannot see the item, the answer is the same as for an unflagged item, so the
// tool cannot be used to find out what is flagged. A check-in on a flagged item is recorded as AGENT_CHECKIN for
// the person behind the call; it is never counted as access.

import { findLiveItem, insertEvidence, hasEntry } from '../db/repo';
import { record } from '../ledger/service';
import { rebuild } from '../ledger/projection';
import { store } from '../ledger/service';
import { noticeFor, LIMITATION_LINE } from '../notice/text';
import { getIssue } from '../platform/jira';
import { getPage, pageIdFrom } from '../platform/confluence';
import { nowIso, ulid } from '../util/ids';
import type { Answer } from './ledger';

const NOT_FLAGGED = 'Nothing in Insider Ledger applies to this item for you.';

/** Pure: an issue key or a Confluence page ID from what the agent passed. */
export function parseItem(input: string): { product: 'jira'; key: string } | { product: 'confluence'; id: string } | null {
  const s = (input ?? '').trim();
  const key = s.match(/\b([A-Z][A-Z0-9_]+-\d+)\b/);
  if (key) return { product: 'jira', key: key[1] };
  const page = pageIdFrom(s);
  return page ? { product: 'confluence', id: page } : null;
}

/** Check-ins are deduplicated per person and item in ten-minute buckets, so a chatty agent writes one entry. */
export function checkinBucket(iso: string): string {
  return String(Math.floor(Date.parse(iso) / (10 * 60_000)));
}

export async function checkAccess(caller: string, itemInput: string): Promise<Answer> {
  const ref = parseItem(itemInput);
  if (!ref) return { ok: false, message: 'Give a Jira issue key (for example INC-12) or a Confluence page link.' };

  // Visibility is checked as the caller: someone who cannot see the item learns nothing about it.
  let externalId: string;
  try {
    externalId = ref.product === 'jira' ? (await getIssue('user', ref.key)).id : (await getPage('user', ref.id)).id;
  } catch {
    return { ok: true, flagged: false, answer: NOT_FLAGGED };
  }
  const item = await findLiveItem(ref.product, externalId);
  if (!item || item.status !== 'open') return { ok: true, flagged: false, answer: NOT_FLAGGED };

  const now = nowIso();
  const fresh =
    (await insertEvidence({
      id: ulid(),
      matter_id: item.matter_id,
      item_id: item.item_id,
      account_id: caller,
      kind: 'agent-checkin',
      occurred_at: now,
      received_at: now,
      detail: 'check-access',
      dedupe_key: `checkin|${item.item_id}|${caller}|${checkinBucket(now)}`,
      simulated: false,
    })) === 'ok';
  if (fresh) {
    await record(item.matter_id, {
      type: 'AGENT_CHECKIN',
      time_basis: 'action',
      actor: caller,
      subject: caller,
      item_id: item.item_id,
      payload: { tool: 'check-access', item: item.item_key ?? externalId },
      source: 'agent-tool',
    });
  }
  const me = rebuild(await store.readChain(item.matter_id)).members.get(caller);
  const notice = noticeFor(item.codename);
  const acknowledged = await hasEntry(item.matter_id, caller, 'ACKNOWLEDGED');
  return {
    ok: true,
    flagged: true,
    matter: item.codename,
    yourStatus: me?.status ?? 'notified',
    acknowledged,
    notice: { title: notice.title, duties: notice.duties },
    instruction: acknowledged
      ? 'This item is flagged as inside information. Keep it within the people on the list; do not trade or share it.'
      : 'This item is flagged as inside information. Before working on it, open it in Jira or Confluence and acknowledge the notice.',
    recorded: fresh ? 'This check-in was recorded for you. It is not counted as access.' : 'A check-in for you on this item was already recorded in the last ten minutes.',
    limitation: LIMITATION_LINE,
    ...(Number(item.is_demo) ? { sample: 'Sample incident: simulated people and scripted times.' } : {}),
  };
}
