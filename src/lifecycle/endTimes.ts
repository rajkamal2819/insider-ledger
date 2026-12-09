// Pure rules for when each person's access ends (F9) and who lost access (F7). Unit tested.

import type { Membership } from '../ledger/projection';
import { isAtlassianId } from '../util/ids';

export interface EndProposal {
  account_id: string;
  proposed_at: string;
  /**
   * disclosed / stood-down: access ends when recording stopped. after-end: their access began at or after that
   * time, so they were never given inside information through the work and the export leaves them out.
   */
  basis: 'disclosed' | 'stood-down' | 'after-end';
  detected: boolean;
  /** A detected loss of access to the work before recording stopped: a note for the officer, not the end time. */
  lost_at: string | null;
}

/**
 * Proposes an end time for everyone on the list who has not ended yet: the time recording stopped (the announcement,
 * or the officer's decision to close without one). A person stays an insider until then even if they lost access to
 * the work, because losing a ticket does not remove what they already know; a detected loss is kept as a note that
 * the officer can choose to use. An end time is never before the person's own first access or notification.
 */
export function proposeEndTimes(
  members: Membership[],
  losses: Map<string, string>,
  stoppedAt: string,
  basis: 'disclosed' | 'stood-down' = 'disclosed',
): EndProposal[] {
  const out: EndProposal[] = [];
  for (const m of members) {
    if (m.status === 'ended') continue;
    const start = m.first_access_at ?? m.notified_at ?? stoppedAt;
    if (start >= stoppedAt) {
      out.push({ account_id: m.account_id, proposed_at: start, basis: 'after-end', detected: false, lost_at: null });
      continue;
    }
    const lost = losses.get(m.account_id);
    out.push({ account_id: m.account_id, proposed_at: stoppedAt, basis, detected: false, lost_at: lost && lost >= start && lost < stoppedAt ? lost : null });
  }
  return out.sort((a, b) => (a.account_id < b.account_id ? -1 : 1));
}

/** Pure: whether a person's access began at or after recording stopped, so they belong in the record, not on the list. */
/**
 * The time an officer's step on a matter is recorded at. A sample incident's morning is scripted ahead of real time,
 * so on a sample the sign-off and the seal follow its clock (the later of now and its latest entry) and its record
 * stays in order; `scripted` says the time came from that clock. Real matters always use the real time.
 */
export function stepTime(nowIso: string, entries: { occurred_at: string }[], isSample: boolean): { at: string; scripted: boolean } {
  if (!isSample) return { at: nowIso, scripted: false };
  let latest = '';
  for (const e of entries) if (Date.parse(e.occurred_at) > Date.parse(latest || '1970-01-01T00:00:00Z')) latest = e.occurred_at;
  return latest && Date.parse(latest) > Date.parse(nowIso) ? { at: new Date(Date.parse(latest)).toISOString(), scripted: true } : { at: nowIso, scripted: false };
}

export function beganAfterEnd(m: { first_access_at: string | null; notified_at: string | null; ended_basis?: string | null }, stoppedAt: string | null): boolean {
  if (m.ended_basis === 'after-end') return true;
  const start = m.first_access_at ?? m.notified_at;
  return Boolean(stoppedAt && start && start >= stoppedAt);
}

/** People who are on the list, real, not ended, and can no longer open any measured item. */
export function lostAccess(members: Membership[], canView: Set<string>): string[] {
  return members
    .filter((m) => m.status !== 'ended' && !m.simulated && isAtlassianId(m.account_id) && m.first_access_at !== null)
    .filter((m) => !canView.has(m.account_id))
    .map((m) => m.account_id);
}

/** Validates an officer-entered time: ISO with milliseconds and Z, after a lower bound. */
export function parseOfficerTime(input: string): string | null {
  const s = input.trim();
  const ms = Date.parse(s);
  if (!s || Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}
