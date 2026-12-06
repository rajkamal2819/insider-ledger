// Data access for the end of a matter (F7 lost access, F9 disclose and close). Only working tables and the
// matter row are written here; the record itself is written through ledger/service.

import { sql } from '@forge/sql';
import { isDuplicateKey } from './ledgerStore';

export type EndKind = 'announced' | 'stood-down';

export interface EndProposalRow {
  matter_id: string;
  account_id: string;
  proposed_at: string;
  basis: string;
  detected: number;
  adjusted_by: string | null;
  note: string | null;
  lost_at?: string | null;
}

export interface AccessLossRow {
  matter_id: string;
  account_id: string;
  detected_at: string;
  status: 'proposed' | 'confirmed' | 'dismissed' | 'restored';
  decided_by: string | null;
  decided_at: string | null;
}

const affected = (res: unknown) => Number((res as { rows?: { affectedRows?: number } }).rows?.affectedRows ?? 0);

// ---------- matter state ----------

/** Moves an open matter to disclosed. Returns false if it was not open (someone else got there first). */
/**
 * Stops recording: 'announced' when the information went public (ref is the announcement reference), 'stood-down'
 * when the matter closes without an announcement (ref is the officer's reason). Both then go through end times and
 * the close job; the database status is 'disclosed' for both, and end_kind tells them apart.
 */
export async function markDisclosed(matterId: string, at: string, ref: string | null, kind: EndKind = 'announced'): Promise<boolean> {
  const res = await sql
    .prepare(`UPDATE matter SET status = 'disclosed', disclosed_at = ?, disclosed_ref = ?, end_kind = ? WHERE id = ? AND status = 'open'`)
    .bindParams(at, ref, kind, matterId)
    .execute();
  return affected(res) === 1;
}

/** Starts the close job: only from disclosed with no job running. */
export async function startClose(matterId: string, by: string): Promise<boolean> {
  const res = await sql
    .prepare(`UPDATE matter SET close_state = 'ceasing', closed_by = ? WHERE id = ? AND status = 'disclosed' AND close_state = 'none'`)
    .bindParams(by, matterId)
    .execute();
  return affected(res) === 1;
}

export async function setCloseState(matterId: string, state: 'ceasing' | 'sealing' | 'anchoring' | 'done'): Promise<void> {
  await sql.prepare('UPDATE matter SET close_state = ? WHERE id = ?').bindParams(state, matterId).execute();
}

export async function markSealed(matterId: string, seal: { hash: string; at: string; count: number }): Promise<void> {
  await sql
    .prepare(`UPDATE matter SET status = 'closed', seal_hash = ?, sealed_at = ?, closed_at = ?, entry_count = ?, close_state = 'anchoring' WHERE id = ?`)
    .bindParams(seal.hash, seal.at, seal.at, seal.count, matterId)
    .execute();
}

export async function setAnchor(matterId: string, state: 'ok' | 'failed', detail: string | null): Promise<void> {
  await sql.prepare('UPDATE matter SET anchor_state = ?, anchor_detail = ? WHERE id = ?').bindParams(state, detail, matterId).execute();
}

/** Items of a closed matter stop being tracked and can be flagged again in a later matter. */
export async function releaseItems(matterId: string, at: string): Promise<void> {
  await sql
    .prepare('UPDATE item SET active_key = NULL, released_at = ? WHERE matter_id = ? AND active_key IS NOT NULL')
    .bindParams(at, matterId)
    .execute();
}

export interface MatterWork {
  id: string;
  status: string;
  close_state: string;
  anchor_state: string;
}

/** Matters the hourly job must look at: live ones, and closes or anchors that did not finish. */
export async function mattersNeedingWork(): Promise<MatterWork[]> {
  const res = await sql
    .prepare<MatterWork>(
      `SELECT id, status, close_state, anchor_state FROM matter
       WHERE status IN ('open', 'disclosed') OR close_state NOT IN ('none', 'done') OR anchor_state = 'failed'
       LIMIT 200`,
    )
    .execute();
  return res.rows;
}

// ---------- end proposals ----------

export async function insertEndProposal(p: Omit<EndProposalRow, 'adjusted_by' | 'note'> & { created_at: string }): Promise<void> {
  try {
    await sql
      .prepare('INSERT INTO end_proposal (matter_id, account_id, proposed_at, basis, detected, lost_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bindParams(p.matter_id, p.account_id, p.proposed_at, p.basis, p.detected, p.lost_at ?? null, p.created_at)
      .execute();
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
}

export async function listEndProposals(matterId: string): Promise<EndProposalRow[]> {
  const res = await sql
    .prepare<EndProposalRow>('SELECT matter_id, account_id, proposed_at, basis, detected, adjusted_by, note, lost_at FROM end_proposal WHERE matter_id = ?')
    .bindParams(matterId)
    .execute();
  return res.rows;
}

export async function adjustEndProposal(matterId: string, accountId: string, at: string, by: string, note: string): Promise<boolean> {
  const res = await sql
    .prepare(`UPDATE end_proposal SET proposed_at = ?, basis = 'manual', detected = 0, adjusted_by = ?, note = ? WHERE matter_id = ? AND account_id = ?`)
    .bindParams(at, by, note, matterId, accountId)
    .execute();
  return affected(res) === 1;
}

// ---------- detected loss of access ----------

export async function listAccessLoss(matterId: string): Promise<AccessLossRow[]> {
  const res = await sql.prepare<AccessLossRow>('SELECT * FROM access_loss WHERE matter_id = ?').bindParams(matterId).execute();
  return res.rows;
}

export async function proposeAccessLoss(matterId: string, accountId: string, at: string): Promise<'new' | 'exists'> {
  try {
    await sql
      .prepare(`INSERT INTO access_loss (matter_id, account_id, detected_at, status) VALUES (?, ?, ?, 'proposed')`)
      .bindParams(matterId, accountId, at)
      .execute();
    return 'new';
  } catch (err) {
    if (isDuplicateKey(err)) return 'exists';
    throw err;
  }
}

/** A proposal whose person can open the work again is withdrawn; a later loss is detected afresh. */
export async function withdrawAccessLoss(matterId: string, accountId: string): Promise<void> {
  await sql
    .prepare(`DELETE FROM access_loss WHERE matter_id = ? AND account_id = ? AND status = 'proposed'`)
    .bindParams(matterId, accountId)
    .execute();
}

export async function decideAccessLoss(matterId: string, accountId: string, status: 'confirmed' | 'dismissed', by: string, at: string): Promise<boolean> {
  const res = await sql
    .prepare(`UPDATE access_loss SET status = ?, decided_by = ?, decided_at = ? WHERE matter_id = ? AND account_id = ? AND status = 'proposed'`)
    .bindParams(status, by, at, matterId, accountId)
    .execute();
  return affected(res) === 1;
}

// ---------- first-access guard repair ----------

/** Guard rows claimed but never completed, older than the cutoff. */
export async function staleGuards(cutoff: string): Promise<{ matter_id: string; account_id: string }[]> {
  const res = await sql
    .prepare<{ matter_id: string; account_id: string }>('SELECT matter_id, account_id FROM first_access_guard WHERE entry_seq IS NULL AND claimed_at < ? LIMIT 200')
    .bindParams(cutoff)
    .execute();
  return res.rows;
}

export async function firstAccessSeq(matterId: string, accountId: string): Promise<number | null> {
  const res = await sql
    .prepare<{ seq: number }>(
      `SELECT seq FROM entry WHERE matter_id = ? AND subject = ? AND type IN ('ACCESS_FIRST', 'ACCESS_BACKFILLED') ORDER BY seq LIMIT 1`,
    )
    .bindParams(matterId, accountId)
    .execute();
  return res.rows[0] ? Number(res.rows[0].seq) : null;
}

/** Removes a guard whose writer died before writing anything, so the next sighting can claim it again. */
export async function dropGuard(matterId: string, accountId: string): Promise<void> {
  await sql
    .prepare('DELETE FROM first_access_guard WHERE matter_id = ? AND account_id = ? AND entry_seq IS NULL')
    .bindParams(matterId, accountId)
    .execute();
}

/** Forgets a person's first-access guard, so a later open records a new first access (after a correction). */
export async function releaseGuard(matterId: string, accountId: string): Promise<void> {
  await sql.prepare('DELETE FROM first_access_guard WHERE matter_id = ? AND account_id = ?').bindParams(matterId, accountId).execute();
}

/** Takes one item out of a matter (a correction): it stops being captured. Returns false if it was not active. */
export async function removeItem(itemId: string, at: string): Promise<boolean> {
  const res = await sql.prepare('UPDATE item SET active_key = NULL, removed_at = ? WHERE id = ? AND active_key IS NOT NULL').bindParams(at, itemId).execute();
  return affected(res) === 1;
}

/** Changes when a matter's information was identified (a correction; the record keeps the old and new times). */
export async function setIdentifiedAt(matterId: string, at: string): Promise<void> {
  await sql.prepare("UPDATE matter SET identified_at = ? WHERE id = ? AND status = 'open'").bindParams(at, matterId).execute();
}

/** Records the Jira issue that keeps a sealed matter's files. Only once. */
export async function setArchiveKey(matterId: string, key: string): Promise<boolean> {
  const res = await sql.prepare('UPDATE matter SET archive_key = ? WHERE id = ? AND archive_key IS NULL').bindParams(key, matterId).execute();
  return affected(res) === 1;
}

export async function setArchivedAt(matterId: string, at: string): Promise<void> {
  await sql.prepare('UPDATE matter SET archived_at = ? WHERE id = ? AND archived_at IS NULL').bindParams(at, matterId).execute();
}

export async function setHeartbeat(matterId: string, at: string, seq: number): Promise<void> {
  await sql.prepare('UPDATE matter SET heartbeat_at = ?, heartbeat_seq = ? WHERE id = ?').bindParams(at, seq, matterId).execute();
}

// ---------- evidence for the seal ----------

export interface EvidenceRow {
  id: string;
  matter_id: string;
  item_id: string;
  account_id: string;
  kind: string;
  occurred_at: string;
  received_at: string;
  detail: string | null;
  simulated: number;
}

export async function listEvidence(matterId: string): Promise<EvidenceRow[]> {
  const res = await sql
    .prepare<EvidenceRow>(
      'SELECT id, matter_id, item_id, account_id, kind, occurred_at, received_at, detail, simulated FROM evidence WHERE matter_id = ? ORDER BY id',
    )
    .bindParams(matterId)
    .execute();
  return res.rows;
}

// ---------- job step claims ----------

/** Claims a job step. True for exactly one caller per key. */
export async function claimStep(key: string, now: string): Promise<boolean> {
  try {
    await sql.prepare('INSERT INTO job_step (job_key, claimed_at) VALUES (?, ?)').bindParams(key, now).execute();
    return true;
  } catch (err) {
    if (isDuplicateKey(err)) return false;
    throw err;
  }
}

export async function stepClaimed(key: string): Promise<boolean> {
  const res = await sql.prepare<{ job_key: string }>('SELECT job_key FROM job_step WHERE job_key = ?').bindParams(key).execute();
  return res.rows.length > 0;
}
