// Suggestions awaiting a compliance decision. A dismissed suggestion is not raised again for the same
// reasons; it comes back only if a new rule starts matching.

import { sql } from '@forge/sql';
import { ulid } from '../util/ids';

export interface SuggestionRow {
  id: string;
  product: string;
  external_id: string;
  item_key: string | null;
  reasons: string;
  score: number | string;
  status: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
}

export async function latestSuggestion(product: string, externalId: string): Promise<SuggestionRow | null> {
  const res = await sql
    .prepare<SuggestionRow>('SELECT * FROM suggestion WHERE product = ? AND external_id = ? ORDER BY created_at DESC LIMIT 1')
    .bindParams(product, externalId)
    .execute();
  return res.rows[0] ?? null;
}

export async function insertSuggestion(s: { product: string; externalId: string; itemKey: string | null; reasons: string; score: number; now: string }) {
  await sql
    .prepare(
      `INSERT INTO suggestion (id, product, external_id, item_key, reasons, score, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .bindParams(ulid(), s.product, s.externalId, s.itemKey, s.reasons, s.score, s.now)
    .execute();
}

export async function openSuggestions(): Promise<SuggestionRow[]> {
  const res = await sql
    .prepare<SuggestionRow>("SELECT * FROM suggestion WHERE status = 'open' ORDER BY created_at DESC LIMIT 50")
    .execute();
  return res.rows;
}

export async function decide(id: string, status: 'accepted' | 'dismissed', by: string, note: string | null, now: string): Promise<boolean> {
  const res = await sql
    .prepare("UPDATE suggestion SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'open'")
    .bindParams(status, by, now, note, id)
    .execute();
  return ((res.rows as unknown as { affectedRows?: number }).affectedRows ?? 0) === 1;
}

export async function acceptOpenFor(product: string, externalId: string, by: string, now: string): Promise<void> {
  await sql
    .prepare("UPDATE suggestion SET status = 'accepted', decided_by = ?, decided_at = ? WHERE product = ? AND external_id = ? AND status = 'open'")
    .bindParams(by, now, product, externalId)
    .execute();
}
