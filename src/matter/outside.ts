// People outside Atlassian on an insider list: outside counsel, auditors, forensics firms, advisers. They never open
// the work in Jira, so an officer types them in: who they are, who told them, when and why. Their access starts
// when they were told. They cannot see the in-app notice, so the officer records their written acknowledgment.
//
// Their IDs start with "ext:". Name and firm also go into the record (the INTRODUCED payload), so a sealed record
// says who each person was even without the app's database; the work phone stays in the person table only.

import { getMatter, insertOutsidePerson } from '../db/repo';
import { rebuild } from '../ledger/projection';
import { record, store } from '../ledger/service';
import { isOutsideId, nowIso, ulid } from '../util/ids';
import { addWindow } from './adding';

export type OutsideResult = { ok: true; id?: string } | { ok: false; code: string; message: string };

export interface OutsideInput {
  matterId: string;
  name: string;
  firm?: string;
  role?: string;
  phone?: string;
  /** Who told them: the officer, or someone already on the list. */
  toldBy: string;
  /** When they were told (ISO time). */
  toldAt: string;
  reason: string;
}

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Checks the form. Pure, so it is unit tested. Returns the cleaned values or a message for the officer. */
export function checkOutside(x: OutsideInput, nowMs: number, isDemo: boolean): { ok: true; v: Required<OutsideInput> } | { ok: false; message: string } {
  const v = {
    matterId: clean(x.matterId, 40),
    name: clean(x.name, 120),
    firm: clean(x.firm, 120),
    role: clean(x.role, 120),
    phone: clean(x.phone, 40),
    toldBy: clean(x.toldBy, 128),
    toldAt: clean(x.toldAt, 40),
    reason: clean(x.reason, 500),
  };
  if (v.name.length < 2) return { ok: false, message: 'Type the person’s full name.' };
  if (v.reason.length < 3) return { ok: false, message: 'Say why they were told.' };
  if (v.phone && !/^[+()0-9 .-]{5,40}$/.test(v.phone)) return { ok: false, message: 'A work phone has digits, spaces, +, -, ( or ) only.' };
  if (!v.toldBy) return { ok: false, message: 'Choose who told them.' };
  const ms = Date.parse(v.toldAt);
  if (Number.isNaN(ms)) return { ok: false, message: 'Give the date and time they were told.' };
  if (!isDemo && ms > nowMs + 5 * 60_000) return { ok: false, message: 'That time is in the future.' };
  return { ok: true, v: { ...v, toldAt: new Date(ms).toISOString() } };
}

export async function addOutsidePerson(officer: string, input: OutsideInput): Promise<OutsideResult> {
  const matter = await getMatter(clean(input.matterId, 40));
  const window = matter ? addWindow(matter) : null;
  if (!matter || !window) return { ok: false, code: 'invalid', message: 'People can be added until the matter is sealed.' };
  const checked = checkOutside(input, Date.now(), Boolean(Number(matter.is_demo)));
  if (!checked.ok) return { ok: false, code: 'invalid', message: checked.message };
  const v = checked.v;
  if (window === 'before-seal' && matter.disclosed_at && v.toldAt >= matter.disclosed_at) {
    return { ok: false, code: 'invalid', message: 'They were told after recording stopped, so they do not belong on this list.' };
  }

  // Whoever told them must be the officer or someone already on the list.
  const members = rebuild(await store.readChain(matter.id)).members;
  if (v.toldBy !== officer && !members.has(v.toldBy)) return { ok: false, code: 'invalid', message: 'Choose who told them from the people on the list.' };

  const id = `ext:${ulid()}`;
  await insertOutsidePerson({ id, name: v.name, role: v.role || null, firm: v.firm || null, phone: v.phone || null, now: nowIso() });
  const common = { time_basis: 'declared' as const, subject: id, source: 'user-action' };
  await record(matter.id, { ...common, type: 'INTRODUCED', occurred_at: v.toldAt, actor: v.toldBy, payload: { via: 'outside', name: v.name, firm: v.firm || null } });
  await record(matter.id, { ...common, type: 'ACCESS_FIRST', occurred_at: v.toldAt, actor: officer, payload: { basis: 'told' } });
  await record(matter.id, {
    ...common,
    type: 'REASON_GIVEN',
    actor: v.toldBy,
    payload: v.toldBy === officer ? { text: v.reason } : { text: v.reason, recorded_by: officer },
  });
  return { ok: true, id };
}

/** The officer records that someone outside Atlassian acknowledged their duties in writing (they never see the notice). */
export async function recordOutsideAck(officer: string, matterIdInput: string, personId: string): Promise<OutsideResult> {
  const matter = await getMatter(clean(matterIdInput, 40));
  if (!matter || matter.close_state !== 'none' || matter.status === 'closed') return { ok: false, code: 'state', message: 'This matter is closing or closed.' };
  if (!isOutsideId(personId)) return { ok: false, code: 'invalid', message: 'Only people outside Atlassian are acknowledged this way.' };
  const m = rebuild(await store.readChain(matter.id)).members.get(personId);
  if (!m) return { ok: false, code: 'not-found', message: 'This person is not on the list.' };
  if (m.ack_at) return { ok: true };
  // An acknowledgment never comes before access. On a demo matter the scenario clock can be ahead of now.
  const now = nowIso();
  const at = m.first_access_at && m.first_access_at > now ? m.first_access_at : now;
  await record(matter.id, {
    type: 'ACKNOWLEDGED',
    occurred_at: at,
    time_basis: at > now ? 'scenario' : 'declared',
    actor: officer,
    subject: personId,
    payload: { surface: 'recorded-by-officer', text_version: null },
    source: 'user-action',
  });
  return { ok: true };
}
