// Appending to a matter's chain. The only code that inserts into `entry`.
// Concurrency: the primary key (matter_id, seq) makes a fork impossible; the loser of a race
// re-reads the head and retries with a short random wait, up to MAX_ATTEMPTS.
// The store is injected so this logic is testable without Forge SQL; spike S4 tests the real store.
// See workspace/plan/03_data_model.md section 4.3.

import { entryHash, genesisHash } from './hash';
import type { Entry, EntryInput } from './types';

export const MAX_ATTEMPTS = 10;

export interface ChainHead {
  seq: number;
  hash: string;
  /** Type of the newest entry. A chain whose newest entry is SEALED takes no more entries. */
  type?: string;
}

export interface LedgerStore {
  /** Highest seq for the matter and its hash, or null for an empty chain. */
  readHead(matterId: string): Promise<ChainHead | null>;
  /** Insert one entry. Must report 'duplicate' when (matter_id, seq) already exists. */
  insert(entry: Entry): Promise<'ok' | 'duplicate'>;
}

export interface AppendOptions {
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  maxAttempts?: number;
}

export class AppendConflictError extends Error {
  constructor(
    readonly matterId: string,
    readonly attempts: number,
  ) {
    super(`could not append to matter ${matterId} after ${attempts} attempts`);
  }
}

/** Raised instead of appending to a sealed chain: the seal is always the last entry. */
export class SealedChainError extends Error {
  constructor(readonly matterId: string) {
    super(`matter ${matterId} is sealed: its record takes no more entries`);
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function append(
  store: LedgerStore,
  matterId: string,
  input: EntryInput,
  options: AppendOptions = {},
): Promise<{ entry: Entry; attempts: number }> {
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const head = await store.readHead(matterId);
    if (head?.type === 'SEALED') throw new SealedChainError(matterId);
    const seq = head ? head.seq + 1 : 1;
    const prevHash = head ? head.hash : genesisHash(matterId);
    const unhashed = {
      ...input,
      matter_id: matterId,
      seq,
      recorded_at: now().toISOString(),
    };
    const entry: Entry = { ...unhashed, prev_hash: prevHash, hash: entryHash(prevHash, unhashed) };
    const result = await store.insert(entry);
    if (result === 'ok') return { entry, attempts: attempt };
    if (attempt < maxAttempts) await sleep(5 + Math.floor(random() * 20 * attempt));
  }
  throw new AppendConflictError(matterId, maxAttempts);
}
