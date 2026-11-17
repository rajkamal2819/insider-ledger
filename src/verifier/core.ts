// Verifier for an exported evidence file. Pure and browser-safe: the SHA-256 function is passed in, so the
// same code runs in the console (Node crypto), in the console's Frame and in the offline tools/verify.html
// (WebCrypto). The rules are the ones in src/ledger/hash.ts and canonical.ts; tests check they agree.
//
// Three checks, reported separately:
//   1. chain    — every entry's hash follows from the entry before it, starting at the matter's genesis;
//   2. seal     — the last hash equals a seal obtained independently (Jira issue, comment, email);
//   3. evidence — the evidence rows hash to the digest written into the SEALED entry.
// Check 1 alone is not enough: an edit followed by recomputing every later hash passes it. Check 2 catches that.

import { canonicalEntry, canonicalJson } from '../ledger/canonical';
import { evidenceForDigest, type EvidenceLike } from '../ledger/evidence';
import type { Entry, JsonObject } from '../ledger/types';

export type Sha256 = (text: string) => Promise<string>;

export const HASH_PREFIX = 'insider-ledger/v1/';
export const EVIDENCE_FORMAT = 'insider-ledger-evidence/v1';

export interface EvidenceFile {
  format: string;
  matter: { id: string; codename: string; is_demo?: boolean; seal_hash?: string | null; [k: string]: unknown };
  entries: Entry[];
  evidence: EvidenceLike[];
  [k: string]: unknown;
}

export interface VerifyReport {
  chain: { ok: boolean; count: number; head: string | null; firstBadSeq: number | null; problem: string | null };
  seal: { supplied: boolean; matches: boolean | null; sealedEntryPresent: boolean };
  evidence: { checked: boolean; ok: boolean | null; covered: number; digest: string | null };
  ok: boolean;
  summary: string;
}

async function entryHash(sha: Sha256, prev: string, e: Entry): Promise<string> {
  const { prev_hash: _p, hash: _h, ...rest } = e;
  return sha(prev + '\n' + canonicalEntry(rest));
}

export async function verifyChainAsync(sha: Sha256, matterId: string, entries: Entry[]): Promise<VerifyReport['chain']> {
  if (!entries.length) return { ok: false, count: 0, head: null, firstBadSeq: null, problem: 'The file has no entries.' };
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  let prev = await sha(HASH_PREFIX + matterId);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    const bad = (problem: string) => ({ ok: false, count: sorted.length, head: null, firstBadSeq: e.seq, problem });
    if (e.matter_id !== matterId) return bad(`Entry ${e.seq} belongs to another matter.`);
    if (e.seq !== i + 1) return bad(`Entry ${i + 1} is missing.`);
    if (e.prev_hash !== prev) return bad(`Entry ${e.seq} does not follow from the entry before it.`);
    let h: string;
    try {
      h = await entryHash(sha, prev, e);
    } catch (err) {
      return bad(`Entry ${e.seq} is malformed: ${(err as Error).message}`);
    }
    if (h !== e.hash) return bad(`Entry ${e.seq} has been changed: its contents no longer match its hash.`);
    prev = e.hash;
  }
  return { ok: true, count: sorted.length, head: prev, firstBadSeq: null, problem: null };
}

export async function evidenceDigestAsync(sha: Sha256, rows: EvidenceLike[], maxId: string): Promise<{ digest: string; count: number }> {
  const covered = rows.filter((r) => r.id <= maxId).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const body = covered.map((r) => canonicalJson(evidenceForDigest(r)) + '\n').join('');
  return { digest: await sha(body), count: covered.length };
}

export async function verifyFile(sha: Sha256, file: EvidenceFile, independentSeal: string | null): Promise<VerifyReport> {
  if (!file || file.format !== EVIDENCE_FORMAT || !file.matter?.id || !Array.isArray(file.entries)) {
    return {
      chain: { ok: false, count: 0, head: null, firstBadSeq: null, problem: 'This is not an Insider Ledger evidence file.' },
      seal: { supplied: false, matches: null, sealedEntryPresent: false },
      evidence: { checked: false, ok: null, covered: 0, digest: null },
      ok: false,
      summary: 'Not an Insider Ledger evidence file.',
    };
  }
  const chain = await verifyChainAsync(sha, file.matter.id, file.entries);
  const sorted = [...file.entries].sort((a, b) => a.seq - b.seq);
  const last = sorted[sorted.length - 1];
  const sealed = last?.type === 'SEALED' ? last : undefined;

  const seal = independentSeal?.trim().toLowerCase() || null;
  const sealMatches = seal && chain.head ? chain.head === seal : seal ? false : null;

  let evidence: VerifyReport['evidence'] = { checked: false, ok: null, covered: 0, digest: null };
  if (sealed && Array.isArray(file.evidence)) {
    const p = sealed.payload as JsonObject;
    const maxId = typeof p.evidence_max_id === 'string' ? p.evidence_max_id : '';
    const d = await evidenceDigestAsync(sha, file.evidence, maxId);
    evidence = { checked: true, ok: d.digest === p.evidence_digest && d.count === p.evidence_count, covered: d.count, digest: d.digest };
  }

  const ok = chain.ok && sealMatches === true && evidence.ok !== false;
  let summary: string;
  if (!chain.ok) summary = `Check 1 failed: ${chain.problem}`;
  else if (sealMatches === null) summary = 'Check 1 passed: the chain is internally consistent. Enter the seal from Jira to run check 2.';
  else if (!sealMatches) summary = 'Check 1 passed, check 2 failed: the chain is consistent, but its last hash does not match the seal. The file was changed and recomputed.';
  else if (evidence.ok === false) summary = 'Checks 1 and 2 passed, but the evidence rows do not match the digest in the seal.';
  else summary = `All checks passed: ${chain.count} entries, the last hash matches the seal${evidence.checked ? `, and ${evidence.covered} evidence rows match the sealed digest` : ''}.`;

  return { chain, seal: { supplied: Boolean(seal), matches: sealMatches, sealedEntryPresent: Boolean(sealed) }, evidence, ok, summary };
}

// ---------- tamper tests (always on a copy) ----------

function copy(file: EvidenceFile): EvidenceFile {
  return JSON.parse(JSON.stringify(file)) as EvidenceFile;
}

function shiftMinute(iso: string): string {
  return new Date(Date.parse(iso) - 60_000).toISOString();
}

/** Tamper test 1: move one entry's time a minute earlier, nothing else. Check 1 fails at that entry. */
export function tamperEdit(file: EvidenceFile, seq: number): EvidenceFile {
  const c = copy(file);
  const e = c.entries.find((x) => x.seq === seq);
  if (e) e.occurred_at = shiftMinute(e.occurred_at);
  return c;
}

/** Tamper test 2: the same edit, then every later hash recomputed. Check 1 passes; check 2 fails. */
export async function tamperRecompute(sha: Sha256, file: EvidenceFile, seq: number): Promise<EvidenceFile> {
  const c = tamperEdit(file, seq);
  const sorted = c.entries.sort((a, b) => a.seq - b.seq);
  let prev = await sha(HASH_PREFIX + c.matter.id);
  for (const e of sorted) {
    e.prev_hash = prev;
    e.hash = await entryHash(sha, prev, e);
    prev = e.hash;
  }
  return c;
}

/** The entry a tamper test should target: the first recorded access, which is what a regulator would ask about. */
export function tamperTarget(file: EvidenceFile): number {
  const e = file.entries.find((x) => x.type === 'ACCESS_FIRST') ?? file.entries[Math.min(1, file.entries.length - 1)];
  return e?.seq ?? 1;
}
