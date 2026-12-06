// Daily anchors (F9): while a matter is open, once a day the number of entries in its record and the hash of the
// last one are written as a comment on the matter's record issue, in the project Setup names for sealed records.
// Jira keeps those comments with their own times and edit history, outside the app's database. Rewriting the record
// later would no longer match an anchor, so tampering is evident before the seal too. At seal, the files are attached
// to the same issue. Verification reads the anchors back and checks each against the record.

import { getMatter, type MatterRow } from '../db/repo';
import { setArchiveKey, setHeartbeat } from '../db/lifecycle';
import { store } from '../ledger/service';
import type { Entry } from '../ledger/types';
import { addComment, adfDoc, adfParagraph, adfText, createIssue, getCommentBodies, projectIssueTypes, type Identity } from '../platform/jira';
import { getSettings } from '../setup/settingsLog';
import { errText } from '../util/log';

export const ANCHOR_GAP_MS = 23 * 60 * 60 * 1000;
/** Matters with no new entry for this long are not anchored again: their last anchor still covers them. */
export const ACTIVE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const MAX_PER_RUN = 10;

/** Pure: the anchor comment's text. */
export function anchorText(codename: string, count: number, hash: string, at: string): string {
  return `Insider Ledger anchor · ${codename} · entries 1–${count} · last hash ${hash} · ${at.slice(0, 16).replace('T', ' ')} UTC`;
}

/** Pure: the anchors found in comment texts. */
export function parseAnchors(texts: string[]): { count: number; hash: string }[] {
  const out: { count: number; hash: string }[] = [];
  for (const t of texts) {
    const m = /entries 1–(\d+) · last hash ([0-9a-f]{64})/.exec(t);
    if (m) out.push({ count: Number(m[1]), hash: m[2] });
  }
  return out;
}

export interface AnchorCheck {
  anchors: number;
  matched: number;
  /** The first anchor the record does not match, if any. */
  mismatch: { count: number; hash: string } | null;
}

/** Pure: every anchor must match the hash of that entry in the record. */
export function checkAnchors(chain: Entry[], anchors: { count: number; hash: string }[]): AnchorCheck {
  let matched = 0;
  for (const a of anchors) {
    const e = chain[a.count - 1];
    if (e && e.seq === a.count && e.hash === a.hash) matched++;
    else return { anchors: anchors.length, matched, mismatch: a };
  }
  return { anchors: anchors.length, matched, mismatch: null };
}

/** Pure: whether a matter is due an anchor now. */
export function anchorDue(m: { status: string; heartbeat_at?: string | null; heartbeat_seq?: number | string | null }, head: { seq: number; recorded_at: string } | null, nowMs: number): boolean {
  if (m.status !== 'open' || !head) return false;
  if (nowMs - Date.parse(head.recorded_at) > ACTIVE_WINDOW_MS) return false;
  if (m.heartbeat_seq !== null && m.heartbeat_seq !== undefined && Number(m.heartbeat_seq) >= head.seq) return false;
  return !m.heartbeat_at || nowMs - Date.parse(m.heartbeat_at) >= ANCHOR_GAP_MS;
}

/** The matter's record issue in the given project, created on first use. */
export async function recordIssue(m: MatterRow, project: string, as: Identity = 'app'): Promise<string> {
  if (m.archive_key) return m.archive_key;
  const types = await projectIssueTypes(project);
  const std = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const type = std.find((t) => t.name.toLowerCase() === 'task') ?? std[0];
  if (!type) throw new Error('no issue type for the record issue');
  const isDemo = Boolean(Number(m.is_demo));
  const created = await createIssue({
    as,
    projectKey: project,
    issueTypeId: type.id,
    summary: `Insider Ledger · ${m.codename}: record${isDemo ? ' (sample)' : ''}`,
    descriptionAdf: adfDoc(
      adfParagraph(adfText(`The record for ${m.codename}, kept outside the app. While the matter is open, a comment here each day holds how many entries the record has and the hash of the last one. When it is sealed, the insider list, the evidence and a summary are attached here.`)),
      adfParagraph(adfText('Keep this issue where only compliance can see it.', [{ type: 'strong' }])),
    ),
  });
  await setArchiveKey(m.id, created.key);
  return created.key;
}

/** Hourly: anchors each open, recently active matter that is due one. */
export async function heartbeats(matterIds: string[], nowMs = Date.now()): Promise<number> {
  const project = (await getSettings()).archiveProject;
  if (!project) return 0;
  let n = 0;
  for (const id of matterIds) {
    if (n >= MAX_PER_RUN) break;
    try {
      const m = await getMatter(id);
      if (!m) continue;
      const chain = await store.readChain(id);
      const head = chain[chain.length - 1];
      if (!anchorDue(m, head ? { seq: head.seq, recorded_at: head.recorded_at } : null, nowMs)) continue;
      const key = await recordIssue(m, project);
      const at = new Date(nowMs).toISOString();
      await addComment(key, adfDoc(adfParagraph(adfText(anchorText(m.codename, head.seq, head.hash, at)))));
      await setHeartbeat(id, at, head.seq);
      n++;
    } catch (err) {
      console.warn('anchor: failed for a matter', errText(err));
    }
  }
  return n;
}

/** Reads a matter's anchors back from Jira and checks them against the record. */
export async function verifyAnchors(matterId: string, chain: Entry[]): Promise<AnchorCheck & { issue: string | null }> {
  const m = await getMatter(matterId);
  if (!m?.archive_key) return { anchors: 0, matched: 0, mismatch: null, issue: null };
  const texts = await getCommentBodies(m.archive_key);
  return { ...checkAnchors(chain, parseAnchors(texts)), issue: m.archive_key };
}
