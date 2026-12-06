// Reminders (F3): an officer asks the people on an open matter's list who have not acknowledged their notice to do
// so. Jira emails each of them privately about the root issue (no comment, nobody else is told). Each reminder is an
// entry in the record. Simulated people and people outside Atlassian are never emailed; nobody is reminded twice
// within a day.

import { getMatter, listItems } from '../db/repo';
import { rebuild, type Membership } from '../ledger/projection';
import { record, store } from '../ledger/service';
import type { Entry } from '../ledger/types';
import { notifyUsers } from '../platform/jira';
import { isAtlassianId } from '../util/ids';
import { displayNames } from './register';

export const REMIND_GAP_MS = 24 * 60 * 60 * 1000;

export interface ReminderTarget {
  accountId: string;
  why: 'not-opened' | 'not-acknowledged';
  lastReminded: string | null;
}

/** Pure: the last reminder sent to each person, from the record. */
export function lastReminders(chain: Entry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of chain) if (e.type === 'REMINDER_SENT' && e.subject) out.set(e.subject, e.occurred_at);
  return out;
}

/**
 * Pure: who can be reminded. Real Atlassian people still on the list who have not acknowledged, other than the
 * caller. `due` are those not reminded in the last day; `waiting` were reminded recently.
 */
export function reminderTargets(members: Membership[], last: Map<string, string>, caller: string, nowMs: number): { due: ReminderTarget[]; waiting: ReminderTarget[]; skipped: number } {
  const due: ReminderTarget[] = [];
  const waiting: ReminderTarget[] = [];
  let skipped = 0;
  for (const m of members) {
    if (m.status === 'ended' || m.ack_at || m.account_id === caller) continue;
    if (m.simulated || !isAtlassianId(m.account_id)) {
      skipped++;
      continue;
    }
    const t: ReminderTarget = { accountId: m.account_id, why: m.first_access_at ? 'not-acknowledged' : 'not-opened', lastReminded: last.get(m.account_id) ?? null };
    if (t.lastReminded && nowMs - Date.parse(t.lastReminded) < REMIND_GAP_MS) waiting.push(t);
    else due.push(t);
  }
  return { due, waiting, skipped };
}

export function reminderEmail(codename: string, issueKey: string): { subject: string; text: string; html: string } {
  const subject = `Insider Ledger · ${codename}: please acknowledge your insider notice`;
  const lines = [
    `You are on the insider list that compliance keeps for ${codename}, and you have not acknowledged the notice about your duties yet.`,
    `Please read it and acknowledge it: open ${issueKey}, or open Insider Ledger from the Apps menu in Jira, where you can acknowledge without opening the work.`,
    'If you think you are on the list by mistake, tell compliance.',
  ];
  return { subject, text: lines.join('\n\n'), html: lines.map((l) => `<p>${l.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)}</p>`).join('') };
}

async function rootJiraKey(matterId: string): Promise<string | null> {
  const items = (await listItems(matterId)).filter((i) => i.product === 'jira' && i.item_key);
  return (items.find((i) => i.origin === 'root') ?? items[0])?.item_key ?? null;
}

export async function reminderState(matterId: string, caller: string) {
  const matter = await getMatter(matterId);
  if (!matter) return { ok: false as const, code: 'not-found', message: 'No such matter.' };
  const chain = await store.readChain(matterId);
  const t = reminderTargets([...rebuild(chain).members.values()], lastReminders(chain), caller, Date.now());
  const names = await displayNames([...t.due, ...t.waiting].map((x) => x.accountId));
  const named = (x: ReminderTarget) => ({ ...x, name: names.get(x.accountId) ?? x.accountId });
  return { ok: true as const, open: matter.status === 'open', issueKey: await rootJiraKey(matterId), due: t.due.map(named), waiting: t.waiting.map(named), skipped: t.skipped };
}

export async function sendReminders(officer: string, matterId: string): Promise<{ ok: true; sent: number } | { ok: false; code: string; message: string }> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'open') return { ok: false, code: 'state', message: 'Reminders are for open matters.' };
  const issueKey = await rootJiraKey(matterId);
  if (!issueKey) return { ok: false, code: 'invalid', message: 'Reminders need a Jira issue in the matter.' };
  const chain = await store.readChain(matterId);
  const { due } = reminderTargets([...rebuild(chain).members.values()], lastReminders(chain), officer, Date.now());
  if (!due.length) return { ok: false, code: 'nothing', message: 'Nobody needs a reminder now.' };
  const mail = reminderEmail(matter.codename, issueKey);
  await notifyUsers(issueKey, due.map((d) => d.accountId), mail.subject, mail.text, mail.html);
  for (const d of due) {
    await record(matterId, {
      type: 'REMINDER_SENT',
      time_basis: 'action',
      actor: officer,
      subject: d.accountId,
      payload: { why: d.why, channel: 'jira-email', issue: issueKey },
      source: 'user-action',
    });
  }
  return { ok: true, sent: due.length };
}
