// Phase 0 Lab: a short log of what the app received, so spikes S1 and S2 can be read on screen.
// Stored in the key-value store with a reverse-time key, so a prefix query returns newest first.
// Holds account IDs and item IDs only; no names, no content.

import { kvs, WhereConditions } from '@forge/kvs';

export interface LabRecord {
  kind: 'event' | 'beacon';
  name: string;
  product: 'jira' | 'confluence' | 'unknown';
  itemId: string | null;
  itemKey: string | null;
  accountId: string | null;
  /** Time the source says it happened, if it says. */
  sourceTime: string | null;
  receivedAt: string;
  /** receivedAt minus sourceTime, in milliseconds, when both are known. */
  delayMs: number | null;
  /** Top-level field names seen in the payload and the context, to learn their shape. */
  shape: string;
}

const PREFIX = 'lab:';
const MAX_TIME = 9_999_999_999_999;

export function labKey(now: number, random: () => number = Math.random): string {
  const inverted = String(MAX_TIME - now).padStart(13, '0');
  return `${PREFIX}${inverted}:${Math.floor(random() * 1e9).toString(36)}`;
}

export function delayBetween(sourceTime: string | null, receivedAt: string): number | null {
  if (!sourceTime) return null;
  const s = Date.parse(sourceTime);
  const r = Date.parse(receivedAt);
  return Number.isNaN(s) || Number.isNaN(r) ? null : r - s;
}

export async function record(rec: LabRecord): Promise<void> {
  await kvs.set(labKey(Date.parse(rec.receivedAt)), rec);
}

export async function latest(limit = 100): Promise<LabRecord[]> {
  const page = await kvs
    .query()
    .where('key', WhereConditions.beginsWith(PREFIX))
    .limit(limit)
    .getMany();
  return page.results.map((r) => r.value as LabRecord);
}

export async function clearAll(): Promise<number> {
  let removed = 0;
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(PREFIX)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const r of page.results) {
      await kvs.delete(r.key);
      removed++;
    }
    cursor = page.nextCursor;
  } while (cursor);
  return removed;
}
