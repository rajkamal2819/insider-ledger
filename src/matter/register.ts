// Reading a matter for the console: the register is rebuilt from the chain on every read, so the
// screen can never disagree with the record (matters are small: tens of people, hundreds of entries).
// Also: acknowledging, which appends to the chain.

import { evidenceCounts, findLiveItem, getMatter, getPeople, hasEntry, listItems, listMatters, upsertPerson } from '../db/repo';
import { rebuild, type Membership } from '../ledger/projection';
import { record, store } from '../ledger/service';
import { verifyChain } from '../ledger/verify';
import { noticeFor } from '../notice/text';
import { getUsers } from '../platform/jira';
import { nowIso } from '../util/ids';
import { listEvidence } from '../db/lifecycle';
import { unexplainedCards } from '../queries/unexplained';

export interface RegisterRow extends Membership {
  display_name: string;
  evidence_beacon: number;
  evidence_event: number;
}

export async function displayNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const names = new Map<string, string>();
  for (const p of await getPeople(unique)) if (p.display_name) names.set(p.account_id, p.display_name);
  const missing = unique.filter((id) => !names.has(id) && !id.startsWith('sim:'));
  if (missing.length) {
    try {
      const now = nowIso();
      for (const u of await getUsers(missing)) {
        if (!u.displayName) continue;
        names.set(u.accountId, u.displayName);
        await upsertPerson(u.accountId, u.displayName, u.accountType === 'app' ? 'app' : 'real', now);
      }
    } catch (err) {
      console.warn('names: lookup failed', err instanceof Error ? err.message : String(err));
    }
  }
  return names;
}

export async function matterList() {
  const matters = await listMatters();
  return matters.map((m) => ({
    id: m.id,
    codename: m.codename,
    status: m.status,
    description: m.description,
    created_at: m.created_at,
    is_demo: Boolean(Number(m.is_demo)),
  }));
}

export async function readRegister(matterId: string) {
  const matter = await getMatter(matterId);
  if (!matter) return null;
  const [items, chain, counts, evidence] = await Promise.all([listItems(matterId), store.readChain(matterId), evidenceCounts(matterId), listEvidence(matterId)]);
  const projection = rebuild(chain);
  const verification = verifyChain(matterId, chain);
  const members = [...projection.members.values()];
  const names = await displayNames([
    ...members.map((m) => m.account_id),
    ...members.map((m) => m.introduced_by ?? ''),
    matter.created_by,
  ]);
  const countFor = (id: string, kind: string) =>
    Number(counts.find((c) => c.account_id === id && c.kind === kind)?.n ?? 0);
  const rows: RegisterRow[] = members
    .map((m) => ({
      ...m,
      display_name: names.get(m.account_id) ?? m.account_id,
      evidence_beacon: countFor(m.account_id, 'view-beacon'),
      evidence_event: countFor(m.account_id, 'view-event'),
    }))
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
      }
    : null;
  return {
    lastExposure,
    unexplained,
    matter: {
      id: matter.id,
      codename: matter.codename,
      status: matter.status,
      description: matter.description,
      created_at: matter.created_at,
      created_by: matter.created_by,
      created_by_name: names.get(matter.created_by) ?? matter.created_by,
      is_demo: Boolean(Number(matter.is_demo)),
    },
    items: items.map((i) => ({ id: i.id, product: i.product, key: i.item_key, title: i.title, origin: i.origin })),
    rows,
    introducedByNames: Object.fromEntries([...names.entries()]),
    chain: { ok: verification.ok, count: verification.count, head: verification.headHash, problem: verification.problem ?? null },
    edges: projection.edges,
  };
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
