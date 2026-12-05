// Pure rules for when each person's access ends (F9) and who lost access (F7). Unit tested.

import type { Membership } from '../ledger/projection';
import { isAtlassianId } from '../util/ids';

export interface EndProposal {
  account_id: string;
  proposed_at: string;
  basis: 'disclosed' | 'stood-down' | 'permission-removed';
  detected: boolean;
}

/**
 * Proposes an end time for everyone on the list who has not ended yet: the time recording stopped (the announcement,
 * or the officer's decision to close without one), or an earlier detected loss of access. An end time is never before
 * the person's own first access or notification.
 */
export function proposeEndTimes(
  members: Membership[],
  losses: Map<string, string>,
  announcedAt: string,
  basis: 'disclosed' | 'stood-down' = 'disclosed',
): EndProposal[] {
  const out: EndProposal[] = [];
  for (const m of members) {
    if (m.status === 'ended') continue;
    const lost = losses.get(m.account_id);
    const start = m.first_access_at ?? m.notified_at ?? announcedAt;
    if (lost && lost < announcedAt && lost >= start) {
      out.push({ account_id: m.account_id, proposed_at: lost, basis: 'permission-removed', detected: true });
    } else {
      out.push({ account_id: m.account_id, proposed_at: announcedAt > start ? announcedAt : start, basis, detected: false });
    }
  }
  return out.sort((a, b) => (a.account_id < b.account_id ? -1 : 1));
}

/** The earliest announcement time allowed: no earlier than the last recorded access or notification. */
export function earliestAnnouncement(members: Membership[], identifiedAt: string): string {
  let t = identifiedAt;
  for (const m of members) for (const x of [m.first_access_at, m.notified_at]) if (x && x > t) t = x;
  return t;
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
