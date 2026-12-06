// "Ask the ledger" (F11): the questions a regulator asks, answered only from the record, with the rows used.
// Shared by the Rovo agent's actions and the console. Officers may ask about anyone; everyone else only about
// themselves. Answers say "recorded", "opened" or "had access", never "knew".

import { listMatters, getMatter, type MatterRow } from '../db/repo';
import { rebuild, type Membership } from '../ledger/projection';
import { store } from '../ledger/service';
import type { Entry } from '../ledger/types';
import { displayNames } from '../matter/register';
import { LIMITATION_LINE } from '../notice/text';
import { resolveOfficer } from '../auth/guard';

const isOfficer = async (accountId: string) => (await resolveOfficer(accountId)).officer;

export const SAMPLE_MARKER = 'Sample incident: simulated people and scripted times.';

export type Answer = Record<string, unknown> & { ok: boolean; message?: string };

/** Parses a time that must carry a date and a zone. Returns a reason when it does not. */
export function parseQuestionTime(input: string): { iso: string } | { missing: string } {
  const s = (input ?? '').trim();
  if (!s) return { missing: 'a date and time' };
  if (!/\d{4}-\d{2}-\d{2}/.test(s)) return { missing: 'the date (for example 2026-11-17)' };
  const normalised = s.replace(/\s+UTC$/i, 'Z').replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2}(\.\d+)?)?)/, '$1T$2');
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(normalised)) return { missing: 'the time zone (for example 15:00 UTC or 15:00+01:00)' };
  const ms = Date.parse(normalised);
  if (Number.isNaN(ms)) return { missing: 'a valid date and time' };
  return { iso: new Date(ms).toISOString() };
}

/**
 * Finds a matter by codename. `visible` limits the search to matters the caller may know about, so a person who
 * is not an officer never learns another matter's codename from an error message.
 */
/** Pure: whether a matter name asks for the newest matter rather than naming one. */
export function isLatestAlias(name: string): boolean {
  return /^(the )?(latest|newest|most recent|last|recent)( matter)?$/i.test(name.trim());
}

export async function findMatter(codename: string | undefined, visible?: (m: MatterRow) => Promise<boolean>): Promise<MatterRow | { error: string }> {
  let matters = await listMatters();
  if (visible) {
    const keep: MatterRow[] = [];
    for (const m of matters) if (await visible(m)) keep.push(m);
    matters = keep;
  }
  const c = (codename ?? '').trim().toLowerCase();
  // "latest", "the most recent matter": the newest matter the caller may know about (the list is newest first).
  if (isLatestAlias(c)) return matters[0] ?? { error: 'There are no matters yet.' };
  if (!c) {
    const open = matters.filter((m) => m.status === 'open');
    if (open.length === 1) return open[0];
    return { error: `Which matter? ${matters.slice(0, 8).map((m) => m.codename).join(', ') || 'There are no matters yet.'}` };
  }
  const m = matters.find((x) => x.codename.toLowerCase() === c) ?? matters.find((x) => x.codename.toLowerCase().startsWith(c));
  return m ?? { error: `No matter is called "${codename}".` };
}

function firstSeq(chain: Entry[], subject: string, types: string[]): number | null {
  return chain.find((e) => e.subject === subject && types.includes(e.type))?.seq ?? null;
}

const BASIS: Record<string, string> = {
  opened: 'opened a flagged item',
  flagged: 'flagged the matter',
  reporter: 'reported the issue before the flag',
  assignee: 'was assigned the issue before the flag',
  commenter: 'commented before the flag',
  editor: 'edited before the flag',
  author: 'wrote the page before the flag',
};

interface Loaded {
  matter: MatterRow;
  chain: Entry[];
  members: Membership[];
  names: Map<string, string>;
}

async function load(m: MatterRow): Promise<Loaded> {
  const chain = await store.readChain(m.id);
  const members = [...rebuild(chain).members.values()];
  const names = await displayNames([...members.map((x) => x.account_id), ...members.map((x) => x.introduced_by ?? '')]);
  for (const x of members) if (x.account_id.startsWith('sim:') && !names.has(x.account_id)) names.set(x.account_id, `${x.account_id.slice(4)} (simulated)`);
  return { matter: m, chain, members, names };
}

const frame = (l: Loaded) => ({
  matter: l.matter.codename,
  limitation: LIMITATION_LINE,
  ...(Number(l.matter.is_demo) ? { sample: SAMPLE_MARKER } : {}),
});

/** Who had recorded access strictly before a time. Officers only. */
export async function whoHadAccess(caller: string, codename: string | undefined, time: string): Promise<Answer> {
  if (!(await isOfficer(caller))) return { ok: false, message: 'Only compliance officers can ask who had access. You can ask about your own status.' };
  const t = parseQuestionTime(time);
  if ('missing' in t) return { ok: false, needs: t.missing, message: `Please give ${t.missing}. The ledger does not guess times.` };
  const m = await findMatter(codename);
  if ('error' in m) return { ok: false, message: m.error };
  const l = await load(m);
  const had = l.members
    .filter((x) => x.first_access_at !== null && x.first_access_at < t.iso)
    .sort((a, b) => ((a.first_access_at as string) < (b.first_access_at as string) ? -1 : 1))
    .map((x) => ({
      person: l.names.get(x.account_id) ?? x.account_id,
      simulated: x.simulated || x.account_id.startsWith('sim:'),
      firstAccess: x.first_access_at,
      how: BASIS[x.first_access_basis ?? ''] ?? x.first_access_basis,
      row: firstSeq(l.chain, x.account_id, ['ACCESS_FIRST', 'ACCESS_BACKFILLED']),
    }));
  const notifiedOnly = l.members
    .filter((x) => x.notified_at !== null && x.notified_at < t.iso && !(x.first_access_at !== null && x.first_access_at < t.iso))
    .map((x) => ({ person: l.names.get(x.account_id) ?? x.account_id, notified: x.notified_at, row: firstSeq(l.chain, x.account_id, ['INTRODUCED']) }));
  return {
    ok: true,
    ...frame(l),
    before: t.iso,
    rule: '"Before" means strictly earlier. Recorded access means the app saw the person open the work, or found them in its history.',
    hadRecordedAccess: had,
    notifiedNoRecordedOpen: notifiedOnly,
  };
}

/** One person's record on a matter. Officers may ask about anyone; others only about themselves. */
export async function personStatus(caller: string, codename: string | undefined, person: string): Promise<Answer> {
  const officer = await isOfficer(caller);
  const onMatter = async (x: MatterRow) => rebuild(await store.readChain(x.id)).members.has(caller);
  const m = await findMatter(codename, officer ? undefined : onMatter);
  // For non-officers the search only covers their own matters, so the message names nothing else.
  if ('error' in m) return { ok: false, message: m.error };
  const l = await load(m);
  const q = (person ?? '').trim().toLowerCase();
  const self = !q || q === 'me' || q === 'myself' || q === caller.toLowerCase();
  const target = self
    ? l.members.find((x) => x.account_id === caller)
    : l.members.find((x) => x.account_id.toLowerCase() === q || (l.names.get(x.account_id) ?? '').toLowerCase().includes(q.replace(/\s*\(simulated\)$/, '')));
  if (!officer && (!target || target.account_id !== caller)) {
    return { ok: false, message: 'You can only ask about yourself. Compliance officers can ask about other people.' };
  }
  if (!target) return { ok: true, ...frame(l), person, found: false, answer: `The ledger has no record of ${person} on ${m.codename}.` };
  const by = target.introduced_by ? (l.names.get(target.introduced_by) ?? target.introduced_by) : null;
  return {
    ok: true,
    ...frame(l),
    found: true,
    person: l.names.get(target.account_id) ?? target.account_id,
    simulated: target.simulated || target.account_id.startsWith('sim:'),
    status: target.status,
    notified: target.notified_at ? { at: target.notified_at, via: target.notified_via, by, row: firstSeq(l.chain, target.account_id, ['INTRODUCED']) } : null,
    reason: target.reason ? { text: target.reason, row: firstSeq(l.chain, target.account_id, ['REASON_GIVEN']) } : null,
    firstAccess: target.first_access_at
      ? { at: target.first_access_at, how: BASIS[target.first_access_basis ?? ''] ?? target.first_access_basis, row: firstSeq(l.chain, target.account_id, ['ACCESS_FIRST', 'ACCESS_BACKFILLED']) }
      : null,
    acknowledged: target.ack_at ? { at: target.ack_at, row: firstSeq(l.chain, target.account_id, ['ACKNOWLEDGED']) } : null,
    ended: target.ended_at ? { at: target.ended_at, basis: target.ended_basis, row: firstSeq(l.chain, target.account_id, ['ACCESS_CEASED']) } : null,
    broughtInByNobody: !target.introduced_by && target.first_access_basis === 'opened',
  };
}

/** Status, counts and seal state. Officers only. */
export async function matterSummary(caller: string, codename: string | undefined): Promise<Answer> {
  if (!(await isOfficer(caller))) return { ok: false, message: 'Only compliance officers can see a matter summary.' };
  const m = await findMatter(codename);
  if ('error' in m) return { ok: false, message: m.error };
  const l = await load(m);
  const count = (s: string) => l.members.filter((x) => x.status === s).length;
  return {
    ok: true,
    ...frame(l),
    status: m.status === 'closed' ? 'closed and sealed' : m.status,
    description: m.description,
    flaggedAt: m.identified_at,
    onTheList: l.members.length,
    simulated: l.members.filter((x) => x.simulated || x.account_id.startsWith('sim:')).length,
    byStatus: { notified: count('notified'), pendingAcknowledgment: count('pending_ack'), active: count('active'), ended: count('ended') },
    nobodyBroughtIn: l.members.filter((x) => !x.introduced_by && x.first_access_basis === 'opened').map((x) => l.names.get(x.account_id) ?? x.account_id),
    entries: l.chain.length,
    announced: m.end_kind === 'stood-down' ? null : m.disclosed_at,
    closedWithoutAnnouncement: m.end_kind === 'stood-down' ? { at: m.disclosed_at, reason: m.disclosed_ref ?? null } : null,
    seal: m.seal_hash,
  };
}

/** The caller's own matters. Anyone. Nothing about other people. */
export async function myBlackouts(caller: string): Promise<Answer> {
  const out: { matter: string; status: string; since: string | null; ended: string | null; acknowledged: boolean; sample: boolean; canAcknowledge: boolean }[] = [];
  for (const m of await listMatters()) {
    const full = await getMatter(m.id);
    if (!full) continue;
    const me = rebuild(await store.readChain(m.id)).members.get(caller);
    if (!me) continue;
    out.push({
      matter: m.codename,
      status: m.status === 'open' && me.status !== 'ended' ? 'active: do not trade or share' : 'lifted',
      since: me.first_access_at ?? me.notified_at,
      ended: me.ended_at,
      acknowledged: Boolean(me.ack_at),
      sample: Boolean(Number(m.is_demo)),
      // Someone still on an open list who has not acknowledged can do it from the app page.
      canAcknowledge: m.status === 'open' && me.status !== 'ended' && !me.ack_at,
    });
  }
  return { ok: true, matters: out, limitation: LIMITATION_LINE, note: out.length ? undefined : 'The ledger has no record of you on any matter.' };
}
