// Disclose, close and seal (F9), and the hourly re-check (F7). See workspace/plan/03_data_model.md 5.1 and
// 04_feature_specs.md F9.
//
// Disclose: MATTER_DISCLOSED (or MATTER_STOOD_DOWN, closing without an announcement) and ITEM_RELEASED are
//   appended at once; notices stop and nobody new is added. Proposed end times are stored for the officer to review.
// Close: a queue job appends one ACCESS_CEASED per person, then SEALED, then copies the seal to the root
//   issue (property and internal comment that mentions the officer) or page. Progress is kept in
//   matter.close_state, and every step checks the chain first, so a re-run never writes a step twice.

import { Queue } from '@forge/events';
import { getMatter, hasEntry, lastEntryAt, listItems, type MatterRow } from '../db/repo';
import {
  adjustEndProposal,
  decideAccessLoss,
  dropGuard,
  firstAccessSeq,
  insertEndProposal,
  listAccessLoss,
  listEndProposals,
  listEvidence,
  markDisclosed,
  markSealed,
  mattersNeedingWork,
  proposeAccessLoss,
  releaseItems,
  setAnchor,
  setCloseState,
  staleGuards,
  startClose,
  withdrawAccessLoss,
  type EndKind,
} from '../db/lifecycle';
import { completeFirstAccess } from '../db/repo';
import { evidenceDigest } from '../ledger/hash';
import { evidenceForDigest } from '../ledger/evidence';
import { rebuild } from '../ledger/projection';
import { record, store } from '../ledger/service';
import { addComment, adfDoc, adfMention, adfParagraph, adfText, getIssueProperty, setIssueProperty, usersWhoCanView } from '../platform/jira';
import { addFooterComment, getPageProperty, putPageProperty, setPageProperty } from '../platform/confluence';
import { FLAG_PROPERTY } from '../matter/constants';
import { nowIso } from '../util/ids';
import { lostAccess, proposeEndTimes, stepTime } from './endTimes';
import { errText } from '../util/log';
import { archiveSealed } from './archive';
import { hasAttestation } from './attest';
import { ACTIVE_WINDOW_MS, heartbeats } from './heartbeat';
import { getSettings } from '../setup/settingsLog';

export const JOBS_QUEUE = 'il-jobs';
export interface JobBody extends Record<string, unknown> {
  kind: 'close' | 'demo-step';
  matterId: string;
  step?: number;
}
export const jobs = new Queue<JobBody>({ key: JOBS_QUEUE });

export type LifecycleResult = { ok: true; [k: string]: unknown } | { ok: false; code: string; message: string };

// ---------- disclose ----------

export async function disclose(matterId: string, officer: string, announcedAtInput: string, reference: string | null): Promise<LifecycleResult> {
  const r = await stopRecording(matterId, officer, announcedAtInput, 'announced', reference);
  return r.ok ? { ok: true, announcedAt: r.at, proposals: r.proposals } : r;
}

/**
 * Closes a matter without a public announcement: for example, compliance decided the information was not inside
 * information after all. The officer's reason is kept in the record. Everything after this is the same as after an
 * announcement: notices stop, nobody new is added, end times are proposed, then the close job seals.
 */
export async function standDown(matterId: string, officer: string, endedAtInput: string, reasonInput: string): Promise<LifecycleResult> {
  const reason = reasonInput.trim().slice(0, 200);
  if (reason.length < 5) return { ok: false, code: 'invalid', message: 'Say why the matter is closing without an announcement.' };
  const r = await stopRecording(matterId, officer, endedAtInput, 'stood-down', reason);
  return r.ok ? { ok: true, endedAt: r.at, proposals: r.proposals } : r;
}

type Stopped = { ok: true; at: string; proposals: number } | { ok: false; code: string; message: string };

async function stopRecording(matterId: string, officer: string, atInput: string, kind: EndKind, text: string | null): Promise<Stopped> {
  const announced = kind === 'announced';
  const what = announced ? 'The announcement' : 'Recording';
  const matter = await getMatter(matterId);
  if (!matter) return { ok: false, code: 'not-found', message: 'No such matter.' };
  if (matter.status !== 'open') return { ok: false, code: 'state', message: 'Recording has already stopped for this matter.' };
  const ms = Date.parse(atInput);
  if (Number.isNaN(ms)) return { ok: false, code: 'invalid', message: announced ? 'Give the announcement date and time.' : 'Give the date and time recording stops.' };
  const at = new Date(ms).toISOString();

  const chain = await store.readChain(matterId);
  const members = [...rebuild(chain).members.values()];
  // It may be earlier than accesses already recorded (an announcement recorded late): those people stay in the
  // record and are left off the list. It cannot be earlier than when the information was identified.
  const floor = matter.identified_at;
  if (at < floor) {
    return { ok: false, code: 'invalid', message: `${what} cannot be before the information was identified (${floor.slice(0, 16).replace('T', ' ')} UTC).` };
  }
  // Demo matters run on a scenario clock that can be ahead of real time; real matters cannot stop in the future.
  if (!Number(matter.is_demo) && ms > Date.now() + 5 * 60_000) {
    return { ok: false, code: 'invalid', message: `${announced ? 'The announcement time' : 'That time'} is in the future.` };
  }
  if (!(await markDisclosed(matterId, at, text, kind))) return { ok: false, code: 'state', message: 'Recording has already stopped for this matter.' };

  const demo = Boolean(Number(matter.is_demo));
  await record(matterId, {
    type: announced ? 'MATTER_DISCLOSED' : 'MATTER_STOOD_DOWN',
    occurred_at: at,
    time_basis: demo && ms > Date.now() ? 'scenario' : 'declared',
    actor: officer,
    payload: announced ? { announced_at: at, reference: text } : { ended_at: at, reason: text },
    source: 'user-action',
  });
  for (const item of await listItems(matterId)) {
    if (!item.active_key) continue;
    await record(matterId, {
      type: 'ITEM_RELEASED',
      time_basis: 'action',
      actor: officer,
      item_id: item.id,
      payload: { key: item.item_key, title: item.title },
      source: 'user-action',
    });
  }

  const losses = new Map((await listAccessLoss(matterId)).filter((l) => l.status === 'proposed').map((l) => [l.account_id, l.detected_at]));
  const proposals = proposeEndTimes(members, losses, at, announced ? 'disclosed' : 'stood-down');
  const now = nowIso();
  for (const p of proposals) await insertEndProposal({ matter_id: matterId, account_id: p.account_id, proposed_at: p.proposed_at, basis: p.basis, detected: p.detected ? 1 : 0, lost_at: p.lost_at, created_at: now });
  return { ok: true, at, proposals: proposals.length };
}

/**
 * Gives an end time to anyone who joined the record after recording stopped (a view event that arrived late but
 * happened before the announcement). Runs before the end times are shown and again when the close job starts,
 * so nobody is sealed without one. Returns how many were added.
 */
export async function ensureEndProposals(matterId: string): Promise<number> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'disclosed' || !matter.disclosed_at) return 0;
  const have = new Set((await listEndProposals(matterId)).map((p) => p.account_id));
  const missing = [...rebuild(await store.readChain(matterId)).members.values()].filter((m) => m.status !== 'ended' && !have.has(m.account_id));
  if (!missing.length) return 0;
  const losses = new Map((await listAccessLoss(matterId)).filter((l) => l.status === 'proposed').map((l) => [l.account_id, l.detected_at]));
  const now = nowIso();
  const proposals = proposeEndTimes(missing, losses, matter.disclosed_at, matter.end_kind === 'stood-down' ? 'stood-down' : 'disclosed');
  for (const p of proposals) await insertEndProposal({ matter_id: matterId, account_id: p.account_id, proposed_at: p.proposed_at, basis: p.basis, detected: 0, lost_at: p.lost_at, created_at: now });
  return proposals.length;
}

export async function adjustEnd(matterId: string, officer: string, accountId: string, atInput: string, note: string): Promise<LifecycleResult> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'disclosed' || matter.close_state !== 'none') {
    return { ok: false, code: 'state', message: 'End times can be changed only after recording stops and before closing.' };
  }
  const ms = Date.parse(atInput);
  if (Number.isNaN(ms)) return { ok: false, code: 'invalid', message: 'Give a date and time.' };
  if (note.trim().length < 3) return { ok: false, code: 'invalid', message: 'Say why the end time is different.' };
  const at = new Date(ms).toISOString();
  const m = rebuild(await store.readChain(matterId)).members.get(accountId);
  const start = m?.first_access_at ?? m?.notified_at;
  if (start && at < start) return { ok: false, code: 'invalid', message: 'Access cannot end before it started.' };
  return (await adjustEndProposal(matterId, accountId, at, officer, note.trim().slice(0, 500)))
    ? { ok: true }
    : { ok: false, code: 'not-found', message: 'No proposed end time for this person.' };
}

// ---------- close ----------

export async function requestClose(matterId: string, officer: string): Promise<LifecycleResult> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'disclosed') return { ok: false, code: 'state', message: 'Record the announcement, or close without one, first.' };
  if (!(await hasAttestation(matterId))) return { ok: false, code: 'state', message: 'Before sealing, answer for the channels the app cannot see.' };
  if (!(await startClose(matterId, officer))) return { ok: false, code: 'state', message: 'Closing has already started.' };
  try {
    await jobs.push({ body: { kind: 'close', matterId } });
  } catch (err) {
    // The hourly job resumes any close that did not start.
    console.warn('close: queue push failed; the hourly job will resume', errText(err));
  }
  return { ok: true };
}

type MatterFull = MatterRow & { close_state: string; anchor_state: string; closed_by: string | null; entry_count: number | null; sealed_at: string | null };

/** Runs (or resumes) the close job. Safe to call more than once. */
export async function runClose(matterId: string): Promise<void> {
  let m = (await getMatter(matterId)) as MatterFull | null;
  if (!m || m.close_state === 'none' || m.close_state === 'done') return;
  const officer = m.closed_by ?? m.created_by;

  if (m.close_state === 'ceasing') {
    const demo = Boolean(Number(m.is_demo));
    await ensureEndProposals(matterId);
    for (const p of await listEndProposals(matterId)) {
      if (await hasEntry(matterId, p.account_id, 'ACCESS_CEASED')) continue;
      await record(matterId, {
        type: 'ACCESS_CEASED',
        occurred_at: p.proposed_at,
        time_basis: Number(p.detected) ? 'detected' : demo && Date.parse(p.proposed_at) > Date.now() ? 'scenario' : 'declared',
        actor: officer,
        subject: p.account_id,
        payload: { basis: p.basis, detected: Boolean(Number(p.detected)), confirmed_by: officer, note: p.note ?? null, adjusted_by: p.adjusted_by ?? null, lost_access_at: p.lost_at ?? null },
        source: 'close-job',
        simulated: p.account_id.startsWith('sim:'),
      });
    }
    await setCloseState(matterId, 'sealing');
    m.close_state = 'sealing';
  }

  if (m.close_state === 'sealing') {
    const sample = Boolean(Number(m.is_demo));
    const chain = await store.readChain(matterId);
    let sealed = chain.find((e) => e.type === 'SEALED');
    if (!sealed) {
      const rows = (await listEvidence(matterId)).map(evidenceForDigest);
      const maxId = rows.length ? String(rows[rows.length - 1].id) : '';
      const d = evidenceDigest(rows, maxId);
      const head = chain[chain.length - 1];
      const when = stepTime(nowIso(), chain, sample);
      sealed = await record(matterId, {
        type: 'SEALED',
        occurred_at: when.at,
        time_basis: when.scripted ? 'scenario' : 'action',
        actor: officer,
        payload: { entry_count: (head?.seq ?? 0) + 1, evidence_digest: d.digest, evidence_max_id: maxId, evidence_count: d.count, hash_rule: 'insider-ledger/v1' },
        source: 'close-job',
      });
    }
    // A sample's seal time is on its scripted clock (see stepTime); a real seal time is when it was recorded.
    await markSealed(matterId, { hash: sealed.hash, at: sample ? sealed.occurred_at : sealed.recorded_at, count: sealed.seq });
    m = (await getMatter(matterId)) as MatterFull;
  }

  if (m.close_state === 'anchoring' || m.anchor_state === 'failed') {
    await anchorSeal(m);
    await releaseItems(matterId, nowIso());
    // Keep the sealed files in Jira when Setup names a project for them, before the close is marked done so the
    // screen (which follows the close until then) shows the result. A failure leaves the button on the matter.
    if ((await getSettings()).archiveProject) {
      try {
        const r = await archiveSealed(matterId, 'app');
        if (!r.ok) console.warn('close: sealed files not kept in Jira', r.code);
      } catch (err) {
        console.warn('close: sealed files not kept in Jira', errText(err));
      }
    }
    await setCloseState(matterId, 'done');
  }
}

/** Copies the seal outside the app: onto the root item, where Jira or Confluence keep their own copy and history. */
export async function anchorSeal(m: MatterFull): Promise<void> {
  if (!m.seal_hash) return;
  const items = await listItems(m.id);
  const root = items.find((i) => i.id === m.root_item_id) ?? items[0];
  if (!root) return;
  const officer = m.closed_by ?? m.created_by;
  const value = { matterId: m.id, state: 'sealed', codename: m.codename, seal: m.seal_hash, sealed_at: m.sealed_at, entries: m.entry_count };
  try {
    if (root.product === 'jira') {
      await setIssueProperty(root.external_id, FLAG_PROPERTY, value);
      await addComment(
        root.external_id,
        adfDoc(
          adfParagraph(adfText(`Insider Ledger · ${m.codename} is closed and sealed.`, [{ type: 'strong' }]), adfText(' Closed by '), adfMention(officer), adfText('.')),
          adfParagraph(adfText('Seal: '), adfText(m.seal_hash, [{ type: 'code' }])),
          adfParagraph(
            adfText(
              `${m.entry_count ?? ''} entries. To check an exported copy, compare its last hash with this seal. This comment is a copy of the seal kept outside the app${Number(m.is_demo) ? '. Sample incident: simulated people and scripted times.' : '.'}`,
            ),
          ),
        ),
      );
    } else {
      await putPageProperty(root.external_id, FLAG_PROPERTY, value);
      await addFooterComment(
        root.external_id,
        `<p><strong>Insider Ledger · ${escapeHtml(m.codename)} is closed and sealed.</strong></p><p>Seal: <code>${m.seal_hash}</code></p><p>${m.entry_count ?? ''} entries. This comment is a copy of the seal kept outside the app.</p>`,
      );
    }
    await setAnchor(m.id, 'ok', `${root.product}:${root.item_key ?? root.external_id}`);
  } catch (err) {
    const msg = errText(err);
    console.error('close: seal copy failed; will retry hourly', msg);
    await setAnchor(m.id, 'failed', msg);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}


// ---------- lost access (F7) ----------

export async function confirmLoss(matterId: string, officer: string, accountId: string): Promise<LifecycleResult> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'open') return { ok: false, code: 'state', message: 'Only an open matter takes end times one by one.' };
  const loss = (await listAccessLoss(matterId)).find((l) => l.account_id === accountId && l.status === 'proposed');
  if (!loss) return { ok: false, code: 'not-found', message: 'Nothing to confirm.' };
  if (!(await decideAccessLoss(matterId, accountId, 'confirmed', officer, nowIso()))) return { ok: true, already: true };
  if (await hasEntry(matterId, accountId, 'ACCESS_CEASED')) return { ok: true, already: true };
  await record(matterId, {
    type: 'ACCESS_CEASED',
    occurred_at: loss.detected_at,
    time_basis: 'detected',
    actor: officer,
    subject: accountId,
    payload: { basis: 'permission-removed', detected: true, confirmed_by: officer },
    source: 'hourly-recheck',
  });
  return { ok: true };
}

export async function dismissLoss(matterId: string, officer: string, accountId: string): Promise<LifecycleResult> {
  return (await decideAccessLoss(matterId, accountId, 'dismissed', officer, nowIso())) ? { ok: true } : { ok: false, code: 'not-found', message: 'Nothing to dismiss.' };
}

/**
 * Puts back the flag property on an open matter's items if it is missing (never set because a call failed, or
 * deleted by someone who can edit the issue): without it the in-page check and the panel skip the item.
 */
export async function repairFlags(matterId: string): Promise<number> {
  let fixed = 0;
  for (const it of await listItems(matterId)) {
    if (!it.active_key) continue;
    try {
      const value = { matterId, state: it.origin === 'root' ? 'flagged' : 'inherited' };
      if (it.product === 'jira') {
        if (!(await getIssueProperty(it.external_id, FLAG_PROPERTY))) {
          await setIssueProperty(it.external_id, FLAG_PROPERTY, value);
          fixed++;
        }
      } else if (!(await getPageProperty(it.external_id, FLAG_PROPERTY))) {
        await setPageProperty(it.external_id, FLAG_PROPERTY, value);
        fixed++;
      }
    } catch (err) {
      console.warn('repair: flag property', errText(err));
    }
  }
  return fixed;
}

/** Checks one matter: who on the list can no longer open any of its Jira items. */
export async function recheckMatter(matterId: string, now: string): Promise<{ lost: number; restored: number; measured: boolean }> {
  const items = (await listItems(matterId)).filter((i) => i.product === 'jira' && i.active_key && i.item_key);
  if (!items.length) return { lost: 0, restored: 0, measured: false };
  const canView = new Set<string>();
  for (const it of items) for (const u of await usersWhoCanView(it.item_key as string)) canView.add(u.accountId);
  const members = [...rebuild(await store.readChain(matterId)).members.values()];
  const lost = new Set(lostAccess(members, canView));
  let nLost = 0;
  let restored = 0;
  for (const l of await listAccessLoss(matterId)) {
    // A simulated loss in a demo matter is scripted, not measured, so the re-check leaves it alone.
    if (l.status === 'proposed' && !lost.has(l.account_id) && !l.account_id.startsWith('sim:')) {
      await withdrawAccessLoss(matterId, l.account_id);
      restored++;
    }
  }
  for (const id of lost) if ((await proposeAccessLoss(matterId, id, now)) === 'new') nLost++;
  return { lost: nLost, restored, measured: true };
}

/** Hourly: lost access, stale first-access guards, and closes or seal copies that did not finish. */
export async function hourly(): Promise<void> {
  const now = nowIso();
  const work = await mattersNeedingWork();
  for (const m of work) {
    try {
      if (m.status === 'open') {
        const r = await recheckMatter(m.id, now);
        if (r.lost || r.restored) console.log(`recheck: matter=${m.id} lost=${r.lost} restored=${r.restored}`);
        // Only recently active matters: a quiet matter's markers were checked while it was active.
        const last = await lastEntryAt(m.id);
        if (last && Date.parse(now) - Date.parse(last) <= ACTIVE_WINDOW_MS) {
          const fixed = await repairFlags(m.id);
          if (fixed) console.log(`repair: put back ${fixed} flag propert${fixed === 1 ? 'y' : 'ies'}`);
        }
      }
      if (m.close_state !== 'none' && m.close_state !== 'done') await runClose(m.id);
      else if (m.anchor_state === 'failed') {
        const full = (await getMatter(m.id)) as MatterFull;
        await anchorSeal(full);
      }
    } catch (err) {
      console.error('hourly: matter failed', m.id, errText(err));
    }
  }
  // Daily anchors for open matters, when Setup names a project for sealed records.
  try {
    const anchored = await heartbeats(work.filter((m) => m.status === 'open').map((m) => m.id));
    if (anchored) console.log(`anchors: wrote ${anchored}`);
  } catch (err) {
    console.error('hourly: anchors failed', errText(err));
  }
  // A writer that died between claiming first access and writing it leaves a stale guard. If the entry exists,
  // complete the guard; if not, drop it so the next sighting records the access.
  const cutoff = new Date(Date.parse(now) - 10 * 60_000).toISOString();
  for (const g of await staleGuards(cutoff)) {
    const seq = await firstAccessSeq(g.matter_id, g.account_id);
    if (seq !== null) await completeFirstAccess(g.matter_id, g.account_id, seq);
    else await dropGuard(g.matter_id, g.account_id);
  }
}
