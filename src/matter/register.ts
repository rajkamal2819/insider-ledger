// Reading a matter for the console: the register is rebuilt from the chain on every read, so the
// screen can never disagree with the record (matters are small: tens of people, hundreds of entries).
// Also: acknowledging, which appends to the chain.

import { evidenceCounts, findLiveItem, getMatter, getPeople, hasEntry, listItems, listMatters, matterStats, upsertPerson } from '../db/repo';
import { castMember } from '../demo/script';
import { rebuild, type Membership } from '../ledger/projection';
import { record, store } from '../ledger/service';
import { verifyChain } from '../ledger/verify';
import { noticeFor } from '../notice/text';
import { getUsers } from '../platform/jira';
import { isAtlassianId, isOutsideId, nowIso } from '../util/ids';
import { listAccessLoss, listEvidence } from '../db/lifecycle';
import { unexplainedCards } from '../queries/unexplained';
import { errText } from '../util/log';

export interface RegisterRow extends Membership {
  display_name: string;
  evidence_beacon: number;
  evidence_event: number;
  /** The item where they first had access, by key or title. */
  first_item: string | null;
  /** Simulated people: their role in the scenario. People outside Atlassian: the role the officer typed. */
  role: string | null;
  /** The firm, for people outside the company (simulated or typed in). */
  external: string | null;
  /** Someone outside Atlassian, typed in by an officer. */
  outside: boolean;
  /** Work phone typed in for someone outside Atlassian. Officers only. */
  work_phone: string | null;
}

export async function displayNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const names = new Map<string, string>();
  for (const p of await getPeople(unique)) if (p.display_name) names.set(p.account_id, p.display_name);
  const missing = unique.filter((id) => !names.has(id) && isAtlassianId(id));
  if (missing.length) {
    try {
      const now = nowIso();
      for (const u of await getUsers(missing)) {
        if (!u.displayName) continue;
        names.set(u.accountId, u.displayName);
        await upsertPerson(u.accountId, u.displayName, u.accountType === 'app' ? 'app' : 'real', now);
      }
    } catch (err) {
      console.warn('names: lookup failed', errText(err));
    }
  }
  return names;
}

export async function matterList() {
  const [matters, stats] = await Promise.all([listMatters(), matterStats().catch(() => [])]);
  const by = new Map(stats.map((x) => [x.matter_id, x]));
  return matters.map((m) => {
    const st = by.get(m.id);
    return {
      id: m.id,
      codename: m.codename,
      status: m.status,
      end_kind: m.end_kind ?? null,
      description: m.description,
      created_at: m.created_at,
      is_demo: Boolean(Number(m.is_demo)),
      people: Number(st?.people ?? 0),
      pending: Math.max(0, Number(st?.opened ?? 0) - Number(st?.acked ?? 0)),
      entries: Number(st?.entries ?? 0),
      last_at: st?.last_at ?? null,
    };
  });
}

export async function readRegister(matterId: string) {
  const matter = await getMatter(matterId);
  if (!matter) return null;
  const [items, chain, counts, evidence, losses] = await Promise.all([
    listItems(matterId),
    store.readChain(matterId),
    evidenceCounts(matterId),
    listEvidence(matterId),
    listAccessLoss(matterId).catch(() => []),
  ]);
  const projection = rebuild(chain);
  const verification = verifyChain(matterId, chain);
  const members = [...projection.members.values()];
  const names = await displayNames([
    ...members.map((m) => m.account_id),
    ...members.map((m) => m.introduced_by ?? ''),
    matter.created_by,
  ]);
  const outsideIds = members.map((m) => m.account_id).filter(isOutsideId);
  const outside = new Map((outsideIds.length ? await getPeople(outsideIds) : []).map((p) => [p.account_id, p]));
  const countFor = (id: string, kind: string) =>
    Number(counts.find((c) => c.account_id === id && c.kind === kind)?.n ?? 0);
  const itemName = new Map(items.map((i) => [i.id, i.item_key ?? i.title ?? null]));
  const rows: RegisterRow[] = members
    .map((m) => {
      const cast = m.account_id.startsWith('sim:') ? castMember(m.account_id) : undefined;
      const out = outside.get(m.account_id);
      return {
        ...m,
        display_name: names.get(m.account_id) ?? m.account_id,
        evidence_beacon: countFor(m.account_id, 'view-beacon'),
        evidence_event: countFor(m.account_id, 'view-event'),
        first_item: m.first_access_item_id ? (itemName.get(m.first_access_item_id) ?? null) : null,
        role: cast?.role ?? out?.job_function ?? null,
        external: cast?.external ?? out?.firm ?? null,
        outside: isOutsideId(m.account_id),
        work_phone: out?.work_phone ?? null,
      };
    })
    .sort((a, b) => ((a.first_access_at ?? a.notified_at ?? '') < (b.first_access_at ?? b.notified_at ?? '') ? -1 : 1));
  const opens = new Map<string, string[]>();
  for (const e of evidence) if (e.kind === 'view-beacon') opens.set(e.account_id, [...(opens.get(e.account_id) ?? []), e.occurred_at]);
  const utc = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  const unexplained = matter.status === 'open' ? unexplainedCards(rows, opens, utc) : [];
  const snap = [...chain].reverse().find((e) => e.type === 'EXPOSURE_SNAPSHOT');
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0));
  const lastExposure = snap
    ? {
        at: snap.occurred_at,
        couldOpen: num(snap.payload.could_open),
        onList: num(snap.payload.on_list),
        unrecorded: num(snap.payload.unrecorded),
        notMeasured: num(snap.payload.items_not_measured),
        simulatedCouldOpen: num(snap.payload.simulated_could_open),
        simulatedUnrecorded: num(snap.payload.simulated_unrecorded),
      }
    : null;
  // Times the spread map marks on each person's row: agent check-ins and detected loss of access.
  const checkins: Record<string, string[]> = {};
  for (const e of chain) if (e.type === 'AGENT_CHECKIN' && e.subject) (checkins[e.subject] ??= []).push(e.occurred_at);
  const lost: Record<string, string> = {};
  for (const l of losses) if (l.status !== 'dismissed') lost[l.account_id] = l.detected_at;
  return {
    lastExposure,
    unexplained,
    marks: { checkins, lost },
    matter: {
      id: matter.id,
      codename: matter.codename,
      status: matter.status,
      description: matter.description,
      created_at: matter.created_at,
      created_by: matter.created_by,
      created_by_name: names.get(matter.created_by) ?? matter.created_by,
      is_demo: Boolean(Number(matter.is_demo)),
      identified_at: matter.identified_at,
      disclosed_at: matter.disclosed_at ?? null,
      end_kind: matter.end_kind === 'stood-down' ? 'stood-down' : matter.disclosed_at ? 'announced' : null,
      end_note: matter.disclosed_ref ?? null,
      close_state: matter.close_state,
    },
    items: items.map((i) => ({ id: i.id, product: i.product, key: i.item_key, title: i.title, origin: i.origin })),
    rows,
    introducedByNames: Object.fromEntries([...names.entries()]),
    chain: { ok: verification.ok, count: verification.count, head: verification.headHash, problem: verification.problem ?? null },
    edges: projection.edges,
  };
}

/**
 * Acknowledging from the app page, for someone on an open matter's list who has not opened the work (told by a
 * mention, or reminded). Records the exact wording they saw, as on the work itself.
 */
export async function acknowledgeListed(accountId: string, codename: string) {
  const m = (await listMatters()).find((x) => x.codename === codename);
  if (!m || m.status !== 'open') return { ok: false as const, message: 'This matter is not open.' };
  const me = rebuild(await store.readChain(m.id)).members.get(accountId);
  if (!me || me.status === 'ended') return { ok: false as const, message: 'You are not on this list.' };
  if (me.ack_at || (await hasEntry(m.id, accountId, 'ACKNOWLEDGED'))) return { ok: true as const, already: true };
  const notice = noticeFor(m.codename, 'listed');
  await record(m.id, {
    type: 'ACKNOWLEDGED',
    time_basis: 'action',
    actor: accountId,
    subject: accountId,
    payload: { text_version: notice.version, surface: 'app-page' },
    source: 'user-action',
  });
  return { ok: true as const, already: false };
}

export async function acknowledge(accountId: string, product: 'jira' | 'confluence', externalId: string) {
  const item = await findLiveItem(product, externalId);
  if (!item || item.status !== 'open') return { ok: false as const, reason: 'not-flagged' };
  if (await hasEntry(item.matter_id, accountId, 'ACKNOWLEDGED')) return { ok: true as const, already: true };
  const notice = noticeFor(item.codename);
  await record(item.matter_id, {
    type: 'ACKNOWLEDGED',
    time_basis: 'action',
    actor: accountId,
    subject: accountId,
    item_id: item.item_id,
    payload: { text_version: notice.version, surface: `${product}-modal` },
    source: 'user-action',
  });
  return { ok: true as const, already: false };
}
