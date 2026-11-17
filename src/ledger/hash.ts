// Hash rule for the chain. See workspace/plan/03_data_model.md sections 4.2 and 4.4.
//
//   genesis      = SHA-256("insider-ledger/v1/" + matter_id)
//   prev_hash(1) = genesis
//   hash(n)      = SHA-256(prev_hash(n) + "\n" + canonical(entry n))

import { createHash } from 'node:crypto';
import { canonicalEntry, canonicalJson } from './canonical';
import type { Entry, JsonObject } from './types';

export const HASH_VERSION = 'insider-ledger/v1/';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function genesisHash(matterId: string): string {
  return sha256Hex(HASH_VERSION + matterId);
}

export function entryHash(prevHash: string, entry: Omit<Entry, 'prev_hash' | 'hash'>): string {
  return sha256Hex(prevHash + '\n' + canonicalEntry(entry));
}

/**
 * Digest of a matter's evidence rows covered by a seal: every row with id <= maxId,
 * in ascending id order (ULIDs sort by time), each as canonical JSON followed by "\n".
 */
export function evidenceDigest(rows: JsonObject[], maxId: string): { digest: string; count: number } {
  const covered = rows
    .filter((r) => typeof r.id === 'string' && (r.id as string) <= maxId)
    .sort((a, b) => ((a.id as string) < (b.id as string) ? -1 : (a.id as string) > (b.id as string) ? 1 : 0));
  const body = covered.map((r) => canonicalJson(r) + '\n').join('');
  return { digest: sha256Hex(body), count: covered.length };
}
