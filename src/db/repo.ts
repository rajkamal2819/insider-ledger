// Data access for everything except the chain itself (which is only written by ledger/append via SqlLedgerStore).
// Plain parameterised SQL, one statement per call.

import { sql } from '@forge/sql';
import { isDuplicateKey } from './ledgerStore';

export interface MatterRow {
  id: string;
  codename: string;
  template: string;
  status: string;
  description: string | null;
  root_item_id: string | null;
  inherit: number;
  obtained_basis: string;
  identified_at: string;
  created_by: string;
  created_at: string;
  disclosed_at: string | null;
  disclosed_ref?: string | null;
  end_kind?: string | null;
  closed_at: string | null;
  closed_by?: string | null;
  close_state: string;
  anchor_state: string;
  anchor_detail?: string | null;
  /** The Jira issue that keeps the daily anchors and, once sealed, the files. */
  archive_key?: string | null;
  /** When the sealed files were attached to that issue. */
  archived_at?: string | null;
  heartbeat_at?: string | null;
  heartbeat_seq?: number | string | null;
  seal_hash: string | null;
  sealed_at?: string | null;
  entry_count?: number | null;
  is_demo: number;
}

export interface ItemRow {
  id: string;
  matter_id: string;
  product: string;
  kind: string;
  external_id: string;
  active_key: string | null;
  item_key: string | null;
  title: string | null;
  origin: string;
  added_by: string | null;
  added_at: string;
  restricted_state: string;
}

export interface LiveItem {
  item_id: string;
  matter_id: string;
  item_key: string | null;
  origin: string;
  codename: string;
  status: string;
  template: string;
  is_demo: number;
  disclosed_at: string | null;
  close_state: string;
}

export const activeKey = (product: string, externalId: string) => `${product}:${externalId}`;

export async function findLiveItem(product: string, externalId: string): Promise<LiveItem | null> {
  const res = await sql
    .prepare<LiveItem>(
      `SELECT i.id AS item_id, i.matter_id, i.item_key, i.origin, m.codename, m.status, m.template, m.is_demo, m.disclosed_at, m.close_state
       FROM item i JOIN matter m ON m.id = i.matter_id WHERE i.active_key = ? LIMIT 1`,
    )
    .bindParams(activeKey(product, externalId))
    .execute();
  return res.rows[0] ?? null;
}

export interface OpenRoot {
  item_id: string;
  matter_id: string;
  item_key: string;
}

/** Root Jira issues of open matters, by key. Cheap enough to ask before reading anything from a product. */
export async function openJiraRoots(): Promise<OpenRoot[]> {
  const res = await sql
    .prepare<OpenRoot>(
      `SELECT i.id AS item_id, i.matter_id, i.item_key FROM item i JOIN matter m ON m.id = i.matter_id
       WHERE m.status = 'open' AND i.origin = 'root' AND i.product = 'jira' AND i.active_key IS NOT NULL AND i.item_key IS NOT NULL
       LIMIT 200`,
    )
    .execute();
  return res.rows;
}

export async function insertMatter(m: {
  id: string;
  codename: string;
  template: string;
  description: string | null;
  identified_at: string;
  created_by: string;
  created_at: string;
  is_demo: boolean;
}): Promise<'ok' | 'duplicate'> {
  try {
    await sql
      .prepare(
        `INSERT INTO matter (id, codename, template, status, description, identified_at, created_by, created_at, is_demo)
         VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
      )
      .bindParams(m.id, m.codename, m.template, m.description, m.identified_at, m.created_by, m.created_at, m.is_demo ? 1 : 0)
      .execute();
    return 'ok';
  } catch (err) {
    if (isDuplicateKey(err)) return 'duplicate';
    throw err;
  }
}

export async function setMatterRoot(matterId: string, itemId: string): Promise<void> {
  await sql.prepare('UPDATE matter SET root_item_id = ? WHERE id = ?').bindParams(itemId, matterId).execute();
}

export async function insertItem(i: {
  id: string;
  matter_id: string;
  product: string;
  kind: string;
  external_id: string;
  item_key: string | null;
  title: string | null;
  origin: string;
  added_by: string | null;
  added_at: string;
}): Promise<'ok' | 'duplicate'> {
  try {
    await sql
      .prepare(
        `INSERT INTO item (id, matter_id, product, kind, external_id, active_key, item_key, title, origin, added_by, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bindParams(
        i.id,
        i.matter_id,
        i.product,
        i.kind,
        i.external_id,
        activeKey(i.product, i.external_id),
        i.item_key,
        i.title,
        i.origin,
        i.added_by,
        i.added_at,
      )
      .execute();
    return 'ok';
  } catch (err) {
    if (isDuplicateKey(err)) return 'duplicate';
    throw err;
  }
}

export async function countItems(matterId: string): Promise<number> {
  const res = await sql
    .prepare<{ n: number | string }>('SELECT COUNT(*) AS n FROM item WHERE matter_id = ? AND removed_at IS NULL')
    .bindParams(matterId)
    .execute();
  return Number(res.rows[0]?.n ?? 0);
}

export async function insertInheritedItem(i: {
  id: string;
  matter_id: string;
  external_id: string;
  item_key: string | null;
  title: string | null;
  inherited_from: string;
  inherited_via: string;
  added_by: string | null;
  added_at: string;
}): Promise<'ok' | 'duplicate'> {
  try {
    await sql
      .prepare(
        `INSERT INTO item (id, matter_id, product, kind, external_id, active_key, item_key, title, origin, inherited_from, inherited_via, added_by, added_at)
         VALUES (?, ?, 'jira', 'issue', ?, ?, ?, ?, 'inherited', ?, ?, ?, ?)`,
      )
      .bindParams(i.id, i.matter_id, i.external_id, activeKey('jira', i.external_id), i.item_key, i.title, i.inherited_from, i.inherited_via, i.added_by, i.added_at)
      .execute();
    return 'ok';
  } catch (err) {
    if (isDuplicateKey(err)) return 'duplicate';
    throw err;
  }
}

export async function listMatters(): Promise<MatterRow[]> {
  const res = await sql.prepare<MatterRow>('SELECT * FROM matter ORDER BY created_at DESC LIMIT 100').execute();
  return res.rows;
}

export interface MatterStats {
  matter_id: string;
  entries: number;
  last_at: string | null;
  people: number;
  opened: number;
  acked: number;
}

/** Per-matter numbers for the matters list, from one read-only aggregate over the chain. */
export async function matterStats(): Promise<MatterStats[]> {
  const res = await sql
    .prepare<MatterStats>(
      `SELECT matter_id, COUNT(*) AS entries, MAX(recorded_at) AS last_at,
        COUNT(DISTINCT CASE WHEN type IN ('ACCESS_FIRST', 'ACCESS_BACKFILLED', 'INTRODUCED', 'AGENT_CHECKIN') THEN subject END) AS people,
        COUNT(DISTINCT CASE WHEN type IN ('ACCESS_FIRST', 'ACCESS_BACKFILLED') THEN subject END) AS opened,
        COUNT(DISTINCT CASE WHEN type = 'ACKNOWLEDGED' THEN subject END) AS acked
      FROM entry GROUP BY matter_id`,
    )
    .execute();
  return res.rows;
}

/** When the newest entry of a chain was recorded, or null for an empty chain. */
export async function lastEntryAt(matterId: string): Promise<string | null> {
  const res = await sql.prepare<{ recorded_at: string }>('SELECT recorded_at FROM entry WHERE matter_id = ? ORDER BY seq DESC LIMIT 1').bindParams(matterId).execute();
  return res.rows[0]?.recorded_at ?? null;
}

export async function getMatter(id: string): Promise<MatterRow | null> {
  const res = await sql.prepare<MatterRow>('SELECT * FROM matter WHERE id = ?').bindParams(id).execute();
  return res.rows[0] ?? null;
}

export async function listItems(matterId: string): Promise<ItemRow[]> {
  const res = await sql
    .prepare<ItemRow>('SELECT * FROM item WHERE matter_id = ? ORDER BY added_at ASC')
    .bindParams(matterId)
    .execute();
  return res.rows;
}

// ---------- people ----------

export interface PersonRow {
  account_id: string;
  display_name: string | null;
  kind: string;
  job_function?: string | null;
  firm?: string | null;
  work_phone?: string | null;
}

export async function getPeople(ids: string[]): Promise<PersonRow[]> {
  if (ids.length === 0) return [];
  const marks = ids.map(() => '?').join(',');
  const res = await sql
    .prepare<PersonRow>(`SELECT account_id, display_name, kind, job_function, firm, work_phone FROM person WHERE account_id IN (${marks})`)
    .bindParams(...ids)
    .execute();
  return res.rows;
}

export async function upsertPerson(accountId: string, displayName: string | null, kind: string, now: string): Promise<void> {
  await sql
    .prepare(
      `INSERT INTO person (account_id, display_name, kind, updated_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), kind = VALUES(kind), updated_at = VALUES(updated_at)`,
    )
    .bindParams(accountId, displayName, kind, now)
    .execute();
}

/** Someone outside Atlassian, typed in by an officer. Their ID starts with "ext:". */
export async function insertOutsidePerson(p: { id: string; name: string; role: string | null; firm: string | null; phone: string | null; now: string }): Promise<void> {
  await sql
    .prepare(`INSERT INTO person (account_id, display_name, kind, job_function, firm, work_phone, updated_at) VALUES (?, ?, 'outside', ?, ?, ?, ?)`)
    .bindParams(p.id, p.name, p.role, p.firm, p.phone, p.now)
    .execute();
}

// ---------- evidence ----------

export async function insertEvidence(e: {
  id: string;
  matter_id: string;
  item_id: string;
  account_id: string;
  kind: string;
  occurred_at: string;
  received_at: string;
  detail: string | null;
  dedupe_key: string;
  simulated: boolean;
}): Promise<'ok' | 'duplicate'> {
  try {
    await sql
      .prepare(
        `INSERT INTO evidence (id, matter_id, item_id, account_id, kind, occurred_at, received_at, detail, dedupe_key, simulated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bindParams(e.id, e.matter_id, e.item_id, e.account_id, e.kind, e.occurred_at, e.received_at, e.detail, e.dedupe_key, e.simulated ? 1 : 0)
      .execute();
    return 'ok';
  } catch (err) {
    if (isDuplicateKey(err)) return 'duplicate';
    throw err;
  }
}

export interface EvidenceCount {
  account_id: string;
  kind: string;
  n: number | string;
}

export async function evidenceCounts(matterId: string): Promise<EvidenceCount[]> {
  const res = await sql
    .prepare<EvidenceCount>('SELECT account_id, kind, COUNT(*) AS n FROM evidence WHERE matter_id = ? GROUP BY account_id, kind')
    .bindParams(matterId)
    .execute();
  return res.rows;
}

// ---------- first-access guard ----------

export type ClaimResult = 'claimed' | 'done' | 'busy';
export const GUARD_TAKEOVER_MS = 30_000;

/** Decides what a second observer should do with an existing claim. Pure, unit tested. */
export function claimDecision(row: { entry_seq: number | null; claimed_at: string }, nowMs: number): 'done' | 'take-over' | 'busy' {
  if (row.entry_seq !== null && row.entry_seq !== undefined) return 'done';
  return nowMs - Date.parse(row.claimed_at) > GUARD_TAKEOVER_MS ? 'take-over' : 'busy';
}

export async function claimFirstAccess(matterId: string, accountId: string, now: string): Promise<ClaimResult> {
  try {
    await sql
      .prepare('INSERT INTO first_access_guard (matter_id, account_id, claimed_at, entry_seq) VALUES (?, ?, ?, NULL)')
      .bindParams(matterId, accountId, now)
      .execute();
    return 'claimed';
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
  const res = await sql
    .prepare<{ entry_seq: number | null; claimed_at: string }>(
      'SELECT entry_seq, claimed_at FROM first_access_guard WHERE matter_id = ? AND account_id = ?',
    )
    .bindParams(matterId, accountId)
    .execute();
  const row = res.rows[0];
  if (!row) return 'busy';
  const decision = claimDecision({ entry_seq: row.entry_seq === null ? null : Number(row.entry_seq), claimed_at: row.claimed_at }, Date.parse(now));
  if (decision !== 'take-over') return decision;
  const upd = await sql
    .prepare<{ affectedRows: number }>(
      'UPDATE first_access_guard SET claimed_at = ? WHERE matter_id = ? AND account_id = ? AND entry_seq IS NULL AND claimed_at = ?',
    )
    .bindParams(now, matterId, accountId, row.claimed_at)
    .execute();
  const affected = (upd.rows as unknown as { affectedRows?: number }).affectedRows ?? 0;
  return affected === 1 ? 'claimed' : 'busy';
}

export async function completeFirstAccess(matterId: string, accountId: string, seq: number): Promise<void> {
  await sql
    .prepare('UPDATE first_access_guard SET entry_seq = ? WHERE matter_id = ? AND account_id = ?')
    .bindParams(seq, matterId, accountId)
    .execute();
}

// ---------- chain queries ----------

export async function hasEntry(matterId: string, subject: string, type: string): Promise<boolean> {
  const res = await sql
    .prepare<{ seq: number }>('SELECT seq FROM entry WHERE matter_id = ? AND subject = ? AND type = ? LIMIT 1')
    .bindParams(matterId, subject, type)
    .execute();
  return res.rows.length > 0;
}
