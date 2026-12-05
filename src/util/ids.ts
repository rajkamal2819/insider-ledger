// ULIDs: 26 characters, Crockford base32, sortable by creation time.
// Used for every ID the app generates (workspace/plan/03_data_model.md section 3).

import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(now: number = Date.now(), random: (n: number) => Uint8Array = randomBytes): string {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = random(16);
  let rand = '';
  for (let i = 0; i < 16; i++) rand += ALPHABET[bytes[i] % 32];
  return time + rand;
}

/** The current time as ISO 8601 with milliseconds and Z: the only time format the ledger stores. */
export function nowIso(now: () => Date = () => new Date()): string {
  return now().toISOString();
}

/** People outside Atlassian (advisers, auditors, outside counsel) typed in by an officer have IDs like "ext:<ulid>". */
export const isOutsideId = (id: string | null | undefined): boolean => Boolean(id && id.startsWith('ext:'));

/** True for a real Atlassian account: not simulated ("sim:") and not someone outside Atlassian ("ext:"). */
export const isAtlassianId = (id: string | null | undefined): boolean => Boolean(id && !id.startsWith('sim:') && !id.startsWith('ext:'));
