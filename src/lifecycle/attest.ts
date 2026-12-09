// The blind-spot sign-off (F9): the app sees Jira and Confluence, not email, chat, calls, board papers or data
// rooms. Before a matter is sealed, the officer goes through each channel the app cannot see and says either that it
// was not used for this matter, or that everyone told that way is on the list (adding them first if not). The answer
// is an entry in the record, sealed with the list and printed in the export. The app does not judge the answer; it
// makes sure someone gave one.

import { getMatter } from '../db/repo';
import { record, store } from '../ledger/service';
import type { JsonObject } from '../ledger/types';
import { nowIso } from '../util/ids';
import { checkAnswers, latestAttestation, STATEMENT } from './channels';
import { stepTime } from './endTimes';

export { CHANNELS } from './channels';

export async function attest(officer: string, matterId: string, input: unknown, noteInput: unknown) {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'disclosed' || matter.close_state !== 'none') {
    return { ok: false as const, code: 'state', message: 'Sign off after recording stops and before sealing.' };
  }
  const checked = checkAnswers(input);
  if (!checked.ok) return { ok: false as const, code: 'invalid', message: checked.message };
  const note = String(noteInput ?? '').trim().replace(/\s+/g, ' ').slice(0, 300) || null;
  const payload: JsonObject = { statement: STATEMENT, channels: checked.answers.map((a) => ({ channel: a.channel, answer: a.answer })), note };
  const when = stepTime(nowIso(), await store.readChain(matterId), Boolean(Number(matter.is_demo)));
  await record(matterId, { type: 'ATTESTED', occurred_at: when.at, time_basis: when.scripted ? 'scenario' : 'action', actor: officer, payload, source: 'user-action' });
  return { ok: true as const };
}

/** Whether the matter has a sign-off, for the close step. */
export async function hasAttestation(matterId: string): Promise<boolean> {
  return latestAttestation(await store.readChain(matterId)) !== null;
}
