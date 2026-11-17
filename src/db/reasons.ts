// Open "why did you bring them in?" prompts (P2-02). One per introducer per person per matter.

import { sql } from '@forge/sql';
import { isDuplicateKey } from './ledgerStore';
import { ulid } from '../util/ids';

export interface ReasonPrompt {
  id: string;
  matter_id: string;
  from_account: string;
  to_account: string;
  created_at: string;
  answered_at: string | null;
}

export async function createReasonPrompt(matterId: string, from: string, to: string, now: string): Promise<void> {
  try {
    await sql
      .prepare('INSERT INTO reason_prompt (id, matter_id, from_account, to_account, created_at) VALUES (?, ?, ?, ?, ?)')
      .bindParams(ulid(), matterId, from, to, now)
      .execute();
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
}

export async function openPromptsFor(matterId: string, from: string): Promise<ReasonPrompt[]> {
  const res = await sql
    .prepare<ReasonPrompt>(
      'SELECT * FROM reason_prompt WHERE matter_id = ? AND from_account = ? AND answered_at IS NULL ORDER BY created_at ASC LIMIT 10',
    )
    .bindParams(matterId, from)
    .execute();
  return res.rows;
}

export async function getPrompt(id: string): Promise<ReasonPrompt | null> {
  const res = await sql.prepare<ReasonPrompt>('SELECT * FROM reason_prompt WHERE id = ?').bindParams(id).execute();
  return res.rows[0] ?? null;
}

export async function markAnswered(id: string, now: string): Promise<boolean> {
  const res = await sql
    .prepare('UPDATE reason_prompt SET answered_at = ? WHERE id = ? AND answered_at IS NULL')
    .bindParams(now, id)
    .execute();
  return ((res.rows as unknown as { affectedRows?: number }).affectedRows ?? 0) === 1;
}
