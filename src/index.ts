// Entry point: every handler named in manifest.yml is exported here.
// Triggers and resolvers only parse input, check the caller and delegate
// (workspace/plan/12_engineering_conventions.md). Identity always comes from the Forge context.

import Resolver from '@forge/resolver';
import { ForbiddenError, isOfficer, requireOfficer, resolveOfficer } from './auth/guard';
import { introductionsFromEvent, recordIntroductions } from './attribution/introductions';
import { observe } from './capture/observe';
import { getPrompt, markAnswered, openPromptsFor } from './db/reasons';
import { record, store } from './ledger/service';
import { SealedChainError } from './ledger/append';
import { decide, openSuggestions } from './db/suggestions';
import { ruleFieldsTouched, suggestFromIssue } from './rules/onIssueChange';
import { applyRelation, relationsFromEvent } from './inheritance/inherit';
import { browsableIssues, getIssueForRules } from './platform/jira';
import { ensureSchema } from './db/migrations';
import { clearAll, latest, record as labRecord } from './lab/log';
import { fromBeacon, fromViewEvent } from './lab/observations';
import { flagIssue } from './matter/flag';
import { flagPage, inheritPageFromLinks } from './matter/pages';
import { pageIdFrom } from './platform/confluence';
import { acknowledge, acknowledgeListed, displayNames, matterList, readRegister } from './matter/register';
import { reminderState, sendReminders } from './matter/remind';
import { changeIdentified, removeMatterItem, removePerson } from './matter/corrections';
import { itemStatus } from './matter/itemStatus';
import { readRecord, runTamperTest } from './matter/record';
import { getMatter, hasEntry } from './db/repo';
import { measureExposure } from './exposure/measure';
import { raiseExposureTask } from './exposure/task';
import { LIMITATION_SHORT, noticeFor } from './notice/text';
import { nowIso } from './util/ids';
import { devToolsEnabled } from './util/devTools';
import { adjustEnd, confirmLoss, disclose, dismissLoss, ensureEndProposals, hourly, requestClose, runClose, standDown, type JobBody } from './lifecycle/close';
import { listAccessLoss, listEndProposals } from './db/lifecycle';
import { exportFiles, getCompany, setCompany, verifyStored } from './export/service';
import { demoState, expressDemo, newDemoRun, playCast, projectChoices, runForMatter, runDemoStep, ensureScenario, simulatePerson, isSeededIssue, linkRun, type SimAction } from './demo/run';
import { CAST, REPLAY_SECONDS } from './demo/script';
import { capabilities, markSeen } from './setup/capabilities';
import { addOfficer, getConfig, removeOfficer } from './auth/guard';
import { addOutsidePerson, recordOutsideAck, type OutsideInput } from './matter/outside';
import { DEFAULT_RULES } from './rules/suggest';
import { lookBack, MAX_TRADES, parseTrades } from './queries/lookback';
import { rebuild } from './ledger/projection';
import { attest } from './lifecycle/attest';
import { attestationLine, CHANNELS, latestAttestation } from './lifecycle/channels';
import { addWindow, checkTold } from './matter/adding';
import { getSettings, logSetting, setArchiveProject, setPageLinks, settingsHistory } from './setup/settingsLog';
import { archiveSealed } from './lifecycle/archive';
import { describeEntry } from './ledger/describe';
import type { AsyncEvent } from '@forge/events';
import { matterSummary, myBlackouts, personStatus, whoHadAccess, type Answer } from './ask/ledger';
import { checkAccess } from './ask/checkin';
import { errText } from './util/log';
export { webTrigger as labS4, consumer as labS4Consumer } from './lab/s4';

type Ctx = { accountId?: string; extension?: Record<string, unknown> };

/** The item a UI module is rendered on, from the secure resolver context. */
function itemFromContext(ctx: Ctx): { product: 'jira' | 'confluence'; externalId: string } | null {
  const ext = ctx.extension ?? {};
  const type = String(ext.type ?? '');
  const issue = ext.issue as { id?: string } | undefined;
  const content = ext.content as { id?: string } | undefined;
  if (type.startsWith('jira:') && issue?.id) return { product: 'jira', externalId: String(issue.id) };
  if (type.startsWith('confluence:') && content?.id) return { product: 'confluence', externalId: String(content.id) };
  return null;
}

function fail(err: unknown) {
  if (err instanceof ForbiddenError) return { ok: false, code: 'forbidden', message: err.message };
  if (err instanceof SealedChainError) return { ok: false, code: 'sealed', message: 'This matter is sealed. Its record takes no more entries.' };
  console.error('resolver error', errText(err));
  return { ok: false, code: 'error', message: 'Something went wrong. Nothing was lost; try again.' };
}

const resolver = new Resolver();

// Called once by the invisible background script each time a Jira issue or Confluence page opens.
resolver.define('itemOpened', async ({ context }) => {
  const ctx = context as Ctx;
  try {
    await ensureSchema();
    if (devToolsEnabled()) await labRecord(fromBeacon(context, nowIso()));
    const target = itemFromContext(ctx);
    if (!ctx.accountId || !target) return { ok: true, flagged: false };
    await markSeen(target.product === 'confluence' ? 'confluence-beacon' : 'beacon');
    const r = await observe({ ...target, accountId: ctx.accountId, source: 'beacon', occurredAt: nowIso() });
    if (!r.flagged || !r.item) return { ok: true, flagged: false };
    // Reason prompts wait until the person has acknowledged, so two dialogs never stack.
    let reasonPrompts: { id: string; toName: string }[] = [];
    if (!r.needsAck) {
      const prompts = await openPromptsFor(r.item.matter_id, ctx.accountId);
      const names = await displayNames(prompts.map((p) => p.to_account));
      reasonPrompts = prompts.map((p) => ({ id: p.id, toName: names.get(p.to_account) ?? 'this person' }));
    }
    return {
      ok: true,
      flagged: true,
      codename: r.item.codename,
      needsAck: r.needsAck,
      isDemo: Boolean(Number(r.item.is_demo)),
      notice: r.needsAck ? noticeFor(r.item.codename) : null,
      reasonPrompts,
    };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('acknowledge', async ({ context }) => {
  const ctx = context as Ctx;
  try {
    const target = itemFromContext(ctx);
    if (!ctx.accountId || !target) return { ok: false, code: 'no-item' };
    return await acknowledge(ctx.accountId, target.product, target.externalId);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('giveReason', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const p = payload as { promptId?: string; text?: string };
    const text = (p.text ?? '').trim().slice(0, 500);
    if (!ctx.accountId || !p.promptId || text.length < 2) return { ok: false, code: 'invalid', message: 'Write a short reason.' };
    const prompt = await getPrompt(p.promptId);
    if (!prompt || prompt.from_account !== ctx.accountId) return { ok: false, code: 'forbidden', message: 'This question is not for you.' };
    if ((await getMatter(prompt.matter_id))?.status !== 'open') return { ok: true, closed: true };
    if (!(await markAnswered(prompt.id, nowIso()))) return { ok: true, already: true };
    await record(prompt.matter_id, {
      type: 'REASON_GIVEN',
      time_basis: 'action',
      actor: ctx.accountId,
      subject: prompt.to_account,
      payload: { text },
      source: 'user-action',
    });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('consoleHome', async ({ context }) => {
  const ctx = context as Ctx;
  try {
    await ensureSchema();
    const { officer, bootstrapped } = await resolveOfficer(ctx.accountId);
    if (!officer) return { ok: true, officer: false, mine: ctx.accountId ? await myBlackouts(ctx.accountId) : null, notice: noticeFor('', 'listed') };
    // An officer sees a suggestion only for an issue they can open themselves; the rest are counted, not shown.
    const open = await openSuggestions();
    let canOpen: Set<string> | null = null;
    try {
      canOpen = await browsableIssues(open.filter((s) => s.product === 'jira').map((s) => s.external_id));
    } catch (err) {
      console.warn('suggestions: permission check failed', errText(err));
    }
    const visible = open.filter((s) => s.product === 'jira' && canOpen?.has(s.external_id));
    const suggestions = visible.map((s) => ({
      id: s.id,
      itemKey: s.item_key,
      reasons: (JSON.parse(s.reasons) as { text: string }[]).map((r) => r.text),
      created_at: s.created_at,
    }));
    const suggestionsHidden = open.length - visible.length;
    const suggestionsUnchecked = canOpen === null && open.length > 0;
    return { ok: true, officer: true, bootstrapped, matters: await matterList(), suggestions, suggestionsHidden, suggestionsUnchecked, limitation: LIMITATION_SHORT, devTools: devToolsEnabled() };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('flagIssue', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const actor = await requireOfficer(ctx.accountId);
    const p = payload as { issue?: string; codename?: string; description?: string; identifiedAt?: string; identifiedNote?: string };
    if (!p.issue || !p.codename) return { ok: false, code: 'invalid', message: 'Give an issue key or page link, and a codename.' };
    const identified = { identifiedAt: p.identifiedAt ?? null, identifiedNote: p.identifiedNote ?? null };
    const pageId = pageIdFrom(p.issue);
    if (pageId) return await flagPage({ actor, pageId, codename: p.codename, description: p.description ?? null, as: 'user', ...identified });
    // A matter whose root is a seeded demo item is a demo matter, whoever flags it.
    const isDemo = await isSeededIssue(p.issue);
    const r = await flagIssue({ actor, issue: p.issue, codename: p.codename, description: p.description ?? null, as: 'user', isDemo, ...identified });
    if (isDemo && r.ok && r.matterId) await linkRun(r.matterId);
    return r;
  } catch (err) {
    const e = err as { status?: number };
    if (e?.status === 404 || e?.status === 403) return { ok: false, code: 'invalid', message: 'That issue or page does not exist, or you cannot see it.' };
    return fail(err);
  }
});

resolver.define('dismissSuggestion', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const by = await requireOfficer(ctx.accountId);
    const p = payload as { id?: string; note?: string };
    const note = (p.note ?? '').trim();
    if (!p.id || note.length < 3) return { ok: false, code: 'invalid', message: 'Say in a few words why this is not inside information.' };
    return { ok: await decide(p.id, 'dismissed', by, note.slice(0, 500), nowIso()) };
  } catch (err) {
    return fail(err);
  }
});

// An officer adds someone the app could not see, for example a person told by phone (F4).
resolver.define('addPerson', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const officer = await requireOfficer(ctx.accountId);
    const p = payload as { matterId?: string; accountId?: string; reason?: string; toldAt?: string };
    const reason = (p.reason ?? '').trim().slice(0, 500);
    if (!p.matterId || !p.accountId || p.accountId.startsWith('sim:') || p.accountId.startsWith('ext:') || reason.length < 3) return { ok: false, code: 'invalid', message: 'Choose a person and say why they were told.' };
    const matter = await getMatter(p.matterId);
    const window = matter ? addWindow(matter) : null;
    if (!matter || !window) return { ok: false, code: 'invalid', message: 'People can be added until the matter is sealed.' };
    const told = checkTold(p.toldAt, window, matter.disclosed_at ?? null, Date.now());
    if (!told.ok) return { ok: false, code: 'invalid', message: told.message };
    await record(matter.id, {
      type: 'INTRODUCED',
      occurred_at: told.at,
      time_basis: 'declared',
      actor: officer,
      subject: p.accountId,
      payload: { via: 'manual' },
      source: 'user-action',
    });
    await record(matter.id, {
      type: 'REASON_GIVEN',
      occurred_at: told.at,
      time_basis: 'declared',
      actor: officer,
      subject: p.accountId,
      payload: { text: reason },
      source: 'user-action',
    });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('addOutsidePerson', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    return await addOutsidePerson(officer, (payload ?? {}) as OutsideInput);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('recordOutsideAck', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; personId?: string };
    return await recordOutsideAck(officer, String(p.matterId ?? ''), String(p.personId ?? ''));
  } catch (err) {
    return fail(err);
  }
});

resolver.define('measureExposure', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const officer = await requireOfficer(ctx.accountId);
    const matterId = String((payload as { matterId?: string }).matterId ?? '');
    const matter = await getMatter(matterId);
    if (!matter) return { ok: false, code: 'not-found' };
    return { ok: true, ...(await measureExposure(matterId, officer)) };
  } catch (err) {
    return fail(err);
  }
});

// Exposure becomes work (F7): a task for whoever runs the project, created as the officer.
resolver.define('exposureTask', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; projectKey?: string };
    return await raiseExposureTask(officer, String(p.matterId ?? ''), String(p.projectKey ?? ''));
  } catch (err) {
    const e = err as { status?: number };
    if (e?.status === 400 || e?.status === 403 || e?.status === 404) return { ok: false, code: 'invalid', message: 'You cannot create issues in that project. Choose another.' };
    return fail(err);
  }
});

resolver.define('taskProjects', async ({ context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    return { ok: true, projects: await projectChoices() };
  } catch (err) {
    return fail(err);
  }
});

// Reminders (F3): who has not acknowledged, and an email from Jira to each of them.
resolver.define('reminders', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    return await reminderState(matterIdOf(payload), officer);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('sendReminders', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    return await sendReminders(officer, matterIdOf(payload));
  } catch (err) {
    const e = err as { status?: number };
    if (e?.status === 403) return { ok: false, code: 'email-off', message: 'Jira could not send email: outgoing email is turned off on this site.' };
    return fail(err);
  }
});

// Anyone on a list can acknowledge from the app page, without opening the work. Identity from the context.
resolver.define('acknowledgeListed', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    if (!ctx.accountId) return { ok: false, message: 'Sign in to acknowledge.' };
    return await acknowledgeListed(ctx.accountId, String((payload as { matter?: string })?.matter ?? ''));
  } catch (err) {
    return fail(err);
  }
});

// Corrections (F4): new entries that say what changed, who changed it and why.
resolver.define('correct', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; kind?: string; accountId?: string; itemId?: string; at?: string; reason?: string };
    const matterId = String(p.matterId ?? '');
    if (p.kind === 'person') return await removePerson(officer, matterId, String(p.accountId ?? ''), p.reason);
    if (p.kind === 'item') return await removeMatterItem(officer, matterId, String(p.itemId ?? ''), p.reason);
    if (p.kind === 'identified') return await changeIdentified(officer, matterId, p.at, p.reason);
    return { ok: false, code: 'invalid', message: 'Unknown correction.' };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('getRegister', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    await requireOfficer(ctx.accountId);
    const matterId = String((payload as { matterId?: string }).matterId ?? '');
    const reg = await readRegister(matterId);
    return reg ? { ok: true, ...reg, me: ctx.accountId, limitation: LIMITATION_SHORT } : { ok: false, code: 'not-found' };
  } catch (err) {
    return fail(err);
  }
});

// The Record tab: every entry in plain words, and the tamper test on a copy (F9). Reads only.
resolver.define('getRecord', async ({ payload, context }) => {
  try {
    const caller = await requireOfficer((context as Ctx).accountId);
    const r = await readRecord(String((payload as { matterId?: string }).matterId ?? ''), caller);
    return r ? { ok: true, ...r } : { ok: false, code: 'not-found' };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('tamperTest', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; seq?: number; mode?: string };
    const r = await runTamperTest(String(p.matterId ?? ''), Number(p.seq ?? 0), p.mode === 'rehash' ? 'rehash' : 'edit');
    return r ? { ok: true, ...r } : { ok: false, code: 'not-found' };
  } catch (err) {
    if (err instanceof Error && /^No entry/.test(err.message)) return { ok: false, code: 'invalid', message: err.message };
    return fail(err);
  }
});

// On the work itself: the issue panel, the issue action and the page byline. The item and the caller come
// from the resolver context, never from the browser.
resolver.define('itemStatus', async ({ context }) => {
  const ctx = context as Ctx;
  try {
    await ensureSchema();
    const target = itemFromContext(ctx);
    if (!ctx.accountId || !target) return { ok: false, code: 'no-item' };
    return await itemStatus(ctx.accountId, target.product, target.externalId);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('flagHere', async ({ payload, context }) => {
  const ctx = context as Ctx;
  try {
    const actor = await requireOfficer(ctx.accountId);
    const target = itemFromContext(ctx);
    const p = payload as { codename?: string; description?: string };
    if (!target || !p.codename) return { ok: false, code: 'invalid', message: 'Give the matter a codename.' };
    if (target.product === 'confluence') return await flagPage({ actor, pageId: target.externalId, codename: p.codename, description: p.description ?? null, as: 'user' });
    const isDemo = await isSeededIssue(target.externalId);
    const r = await flagIssue({ actor, issue: target.externalId, codename: p.codename, description: p.description ?? null, as: 'user', isDemo });
    if (isDemo && r.ok && r.matterId) await linkRun(r.matterId);
    return r;
  } catch (err) {
    return fail(err);
  }
});

resolver.define('devTools', async () => ({ on: devToolsEnabled() }));

resolver.define('labLatest', async ({ context }) => {
  if (!devToolsEnabled() || !(await isOfficer((context as Ctx).accountId))) return [];
  return latest(100);
});

resolver.define('labClear', async ({ context }) => {
  if (!devToolsEnabled() || !(await isOfficer((context as Ctx).accountId))) return { removed: 0 };
  return { removed: await clearAll() };
});

// Trade look-back (F8): pasted trades checked against one matter's record. Nothing pasted is stored.
resolver.define('lookBack', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; text?: string };
    const matter = await getMatter(String(p.matterId ?? ''));
    if (!matter) return { ok: false, code: 'not-found', message: 'No such matter.' };
    const { trades, errors } = parseTrades(String(p.text ?? '').slice(0, 20000));
    const chain = await store.readChain(matter.id);
    const members = [...rebuild(chain).members.values()];
    const names = await displayNames(members.map((m) => m.account_id));
    return { ok: true, rows: lookBack(chain, members, names, trades), errors, max: MAX_TRADES };
  } catch (err) {
    return fail(err);
  }
});

// The console's query box (F8/F11): the same functions as the Rovo actions.
resolver.define('askLedger', async ({ payload, context }) => {
  try {
    const caller = await requireOfficer((context as Ctx).accountId);
    const p = payload as { q?: string; matter?: string; person?: string; time?: string };
    if (p.q === 'person') return await personStatus(caller, p.matter, p.person ?? '');
    return await whoHadAccess(caller, p.matter, p.time ?? '');
  } catch (err) {
    return fail(err);
  }
});

// Unexplained access (F14): the officer records an outcome. Either way an entry is written.
resolver.define('resolveUnexplained', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; accountId?: string; outcome?: string; note?: string };
    const note = (p.note ?? '').trim().slice(0, 500);
    const matter = await getMatter(String(p.matterId ?? ''));
    if (!matter || matter.status !== 'open' || !p.accountId) return { ok: false, code: 'invalid', message: 'This matter is not open.' };
    if (p.outcome === 'explained' && note.length < 3) return { ok: false, code: 'invalid', message: 'Say in a few words why they needed it.' };
    const simulated = p.accountId.startsWith('sim:');
    if (!(await hasEntry(matter.id, p.accountId, 'UNEXPLAINED_FLAGGED'))) {
      await record(matter.id, { type: 'UNEXPLAINED_FLAGGED', time_basis: 'action', actor: officer, subject: p.accountId, payload: { rule: 'no-introduction', note: p.outcome === 'explained' ? null : note || null }, source: 'user-action', simulated });
    }
    if (p.outcome === 'explained') {
      await record(matter.id, { type: 'UNEXPLAINED_RESOLVED', time_basis: 'action', actor: officer, subject: p.accountId, payload: { outcome: `explained: ${note}` }, source: 'user-action', simulated });
    }
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
});

// ---------- close: disclose, end times, close and seal (F9); lost access (F7) ----------

const matterIdOf = (payload: unknown) => String((payload as { matterId?: string })?.matterId ?? '');

resolver.define('lifecycle', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const matterId = matterIdOf(payload);
    const m = await getMatter(matterId);
    if (!m) return { ok: false, code: 'not-found' };
    if (m.status === 'disclosed' && m.close_state === 'none') await ensureEndProposals(matterId);
    const [proposals, losses, chain] = await Promise.all([listEndProposals(matterId), listAccessLoss(matterId), store.readChain(matterId)]);
    const signed = latestAttestation(chain);
    const names = await displayNames([...proposals.map((p) => p.account_id), ...losses.map((l) => l.account_id)]);
    const nm = (id: string) => names.get(id) ?? id;
    return {
      ok: true,
      matter: {
        id: m.id,
        status: m.status,
        closeState: m.close_state,
        anchorState: m.anchor_state,
        anchorDetail: m.anchor_detail ?? null,
        disclosedAt: m.disclosed_at,
        disclosedRef: m.disclosed_ref ?? null,
        endKind: m.end_kind === 'stood-down' ? 'stood-down' : 'announced',
        sealHash: m.seal_hash,
        sealedAt: m.sealed_at ?? null,
        entryCount: m.entry_count ?? null,
        isDemo: Boolean(Number(m.is_demo)),
        archiveKey: m.archive_key ?? null,
        archivedAt: m.archived_at ?? null,
        archiveProject: (await getSettings()).archiveProject,
      },
      channels: CHANNELS,
      attestation: signed
        ? { at: signed.occurred_at, by: signed.actor, line: attestationLine(signed), answers: (signed.payload as { channels?: unknown }).channels ?? [], note: (signed.payload as { note?: string | null }).note ?? null }
        : null,
      proposals: proposals
        .map((p) => ({ accountId: p.account_id, name: nm(p.account_id), at: p.proposed_at, basis: p.basis, detected: Boolean(Number(p.detected)), note: p.note, lostAt: p.lost_at ?? null, simulated: p.account_id.startsWith('sim:') }))
        .sort((a, b) => (a.name < b.name ? -1 : 1)),
      losses: losses
        .filter((l) => l.status === 'proposed')
        .map((l) => ({ accountId: l.account_id, name: nm(l.account_id), detectedAt: l.detected_at, simulated: l.account_id.startsWith('sim:') })),
    };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('attest', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; answers?: unknown; note?: string };
    return await attest(officer, String(p.matterId ?? ''), p.answers, p.note);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('disclose', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; announcedAt?: string; reference?: string };
    return await disclose(String(p.matterId ?? ''), officer, String(p.announcedAt ?? ''), (p.reference ?? '').trim().slice(0, 200) || null);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('standDown', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; endedAt?: string; reason?: string };
    return await standDown(String(p.matterId ?? ''), officer, String(p.endedAt ?? ''), String(p.reason ?? ''));
  } catch (err) {
    return fail(err);
  }
});

resolver.define('adjustEnd', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; accountId?: string; at?: string; note?: string };
    return await adjustEnd(String(p.matterId ?? ''), officer, String(p.accountId ?? ''), String(p.at ?? ''), String(p.note ?? ''));
  } catch (err) {
    return fail(err);
  }
});

resolver.define('closeMatter', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    return await requestClose(matterIdOf(payload), officer);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('decideLoss', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; accountId?: string; decision?: string };
    const matterId = String(p.matterId ?? '');
    const who = String(p.accountId ?? '');
    return p.decision === 'confirm' ? await confirmLoss(matterId, officer, who) : await dismissLoss(matterId, officer, who);
  } catch (err) {
    return fail(err);
  }
});

resolver.define('exportMatter', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const raw = (payload as { asOf?: string })?.asOf;
    const asOf = raw && !Number.isNaN(Date.parse(raw)) ? new Date(Date.parse(raw)).toISOString() : null;
    if (raw && !asOf) return { ok: false, code: 'invalid', message: 'Give a date and time in UTC.' };
    const r = await exportFiles(matterIdOf(payload), asOf);
    return r ? { ok: true, ...r } : { ok: false, code: 'not-found' };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('verifyMatter', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const r = await verifyStored(matterIdOf(payload));
    return r ? { ok: true, report: r } : { ok: false, code: 'not-found' };
  } catch (err) {
    return fail(err);
  }
});

// ---------- setup (F10) ----------

resolver.define('setupHome', async ({ context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const cfg = await getConfig();
    const names = await displayNames(cfg.officers);
    return {
      ok: true,
      capabilities: await capabilities(),
      officers: cfg.officers.map((id) => ({ accountId: id, name: names.get(id) ?? id })),
      company: await getCompany(),
      rules: DEFAULT_RULES,
      settings: await getSettings(),
      history: await settingsHistoryView(),
      projects: await projectChoices().catch(() => []),
    };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('saveSetting', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { pageLinks?: boolean; archiveProject?: string | null };
    if (typeof p.pageLinks === 'boolean') return { ok: true, settings: await setPageLinks(officer, p.pageLinks) };
    if (p.archiveProject === null || (typeof p.archiveProject === 'string' && /^[A-Z][A-Z0-9_]+$/.test(p.archiveProject))) {
      return { ok: true, settings: await setArchiveProject(officer, p.archiveProject) };
    }
    return { ok: false, code: 'invalid', message: 'Nothing to change.' };
  } catch (err) {
    return fail(err);
  }
});

/** The settings history in plain sentences, newest first, with whether its chain checks out. */
async function settingsHistoryView() {
  const { entries, intact } = await settingsHistory();
  const ids = [...new Set(entries.flatMap((e) => [e.actor ?? '', e.subject ?? '']).filter(Boolean))];
  const names = await displayNames(ids);
  const person = (id: string | null) => (id ? (names.get(id) ?? 'someone') : 'The app');
  return {
    intact,
    count: entries.length,
    rows: [...entries]
      .reverse()
      .slice(0, 50)
      .map((e) => ({ seq: e.seq, at: e.occurred_at, text: describeEntry(e, { person, item: () => '' }) })),
  };
}

// Keep a sealed matter's files in a Jira issue, as the officer, so they outlive the app.
resolver.define('archiveMatter', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; projectKey?: string };
    return await archiveSealed(String(p.matterId ?? ''), 'user', p.projectKey ?? null);
  } catch (err) {
    const e = err as { status?: number };
    if (e?.status === 400 || e?.status === 403 || e?.status === 404) return { ok: false, code: 'invalid', message: 'You cannot create issues or add attachments in that project. Choose another.' };
    return fail(err);
  }
});

resolver.define('saveCompany', async ({ payload, context }) => {
  try {
    const officer = await requireOfficer((context as Ctx).accountId);
    const p = payload as { name?: string; address?: string };
    const before = await getCompany();
    await setCompany(String(p.name ?? ''), String(p.address ?? ''));
    const after = await getCompany();
    if (after.name !== before.name || after.address !== before.address) await logSetting(officer, 'company', null, { name: after.name, address: after.address });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('officer', async ({ payload, context }) => {
  try {
    const actor = await requireOfficer((context as Ctx).accountId);
    const p = payload as { accountId?: string; op?: string };
    const id = String(p.accountId ?? '');
    if (!id || id.startsWith('sim:') || id.startsWith('ext:')) return { ok: false, code: 'invalid', message: 'Choose a person.' };
    const was = (await getConfig()).officers.includes(id);
    if (p.op === 'remove') {
      const r = await removeOfficer(id);
      if (!r.ok) return { ok: false, code: 'invalid', message: 'Keep at least one compliance officer.' };
      if (was) await logSetting(actor, 'officer-removed', id);
      return { ok: true };
    }
    await addOfficer(id);
    if (!was) await logSetting(actor, 'officer-added', id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
});

// ---------- judge kit (F10) ----------

resolver.define('demoHome', async ({ context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    let projects: { key: string; name: string; type: string }[] = [];
    try {
      projects = await projectChoices();
    } catch (err) {
      console.warn('demo: projects', errText(err));
    }
    return { ok: true, projects, cast: CAST, ...(await demoState()) };
  } catch (err) {
    return fail(err);
  }
});

resolver.define('demo', async ({ payload, context }) => {
  try {
    const actor = await requireOfficer((context as Ctx).accountId);
    const p = payload as { op?: string; projectKey?: string; matterId?: string };
    const projectKey = String(p.projectKey ?? '');
    // Issues are created as the app, so the project must be one the officer can see.
    if (p.op !== 'play' && !(await projectChoices()).some((x) => x.key === projectKey)) {
      return { ok: false, code: 'invalid', message: 'Choose a project you can see.' };
    }
    if (p.op === 'scenario') {
      const r = await ensureScenario(projectKey);
      return { ok: true, created: r.created, incident: r.run.incident.key, bug: r.run.bug.key };
    }
    if (p.op === 'express') return { ok: true, ...(await expressDemo(actor, projectKey)) };
    if (p.op === 'new-run') return { ok: true, ...(await newDemoRun(actor, projectKey)) };
    if (p.op === 'play') {
      const matterId = String(p.matterId ?? '');
      if (!(await runForMatter(matterId))) return { ok: false, code: 'invalid', message: 'This matter is not a sample incident.' };
      return { ok: true, steps: await playCast(matterId), people: CAST.length, seconds: REPLAY_SECONDS };
    }
    return { ok: false, code: 'invalid', message: 'Unknown action.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/project|issue type|codename|sample/i.test(msg)) return { ok: false, code: 'invalid', message: msg.slice(0, 300) };
    return fail(err);
  }
});

resolver.define('simulate', async ({ payload, context }) => {
  try {
    await requireOfficer((context as Ctx).accountId);
    const p = payload as { matterId?: string; name?: string; action?: SimAction; by?: string | null };
    const action: SimAction = p.action === 'mention' || p.action === 'assign' ? p.action : 'open';
    return await simulatePerson(String(p.matterId ?? ''), String(p.name ?? ''), action, p.by ?? null);
  } catch (err) {
    return fail(err);
  }
});

export const handler = resolver.getDefinitions();

/** Queue consumer for slow work: the close job and the demo cast. */
export async function onJob(event: AsyncEvent<JobBody>): Promise<void> {
  await ensureSchema();
  const b = event.body;
  if (b.kind === 'close') await runClose(b.matterId);
  else if (b.kind === 'demo-step') await runDemoStep(b.matterId, Number(b.step ?? 0));
}

/** Hourly: lost access, stale guards, unfinished closes and seal copies. */
export async function onHourly(): Promise<void> {
  await ensureSchema();
  await hourly();
}

/** Product view events: a second, independent witness of access. */
export async function onView(event: unknown, context: unknown): Promise<void> {
  const rec = fromViewEvent(event, context, nowIso());
  if (devToolsEnabled()) await labRecord(rec);
  const e = (event ?? {}) as { user?: { accountType?: string } };
  if (!rec.accountId || !rec.itemId || (e.user?.accountType && e.user.accountType !== 'atlassian')) return;
  if (rec.product !== 'jira' && rec.product !== 'confluence') return;
  try {
    await ensureSchema();
    await markSeen('view-event');
    await observe({
      product: rec.product,
      externalId: rec.itemId,
      accountId: rec.accountId,
      source: 'event',
      occurredAt: rec.sourceTime ?? rec.receivedAt,
      detail: rec.name,
    });
  } catch (err) {
    console.error('onView: observe failed', errText(err));
    throw err;
  }
}

/** Mentions and assignments on flagged issues: who brought whom in. */
export async function onAttribution(event: unknown): Promise<void> {
  const intros = introductionsFromEvent(event);
  if (intros.length === 0) return;
  try {
    await ensureSchema();
    const n = await recordIntroductions(intros);
    if (n) console.log('attribution: recorded', n);
  } catch (err) {
    console.error('onAttribution failed', errText(err));
    throw err;
  }
}

/** New issues, issues whose rule fields changed, and new links: suggestion rules, then inheritance. */
export async function onIssueChange(event: unknown): Promise<void> {
  const e = (event ?? {}) as { eventType?: string; issue?: { id?: string } };
  const relations = relationsFromEvent(event, nowIso());
  const rules = Boolean(e.issue?.id) && ruleFieldsTouched(event);
  if (!relations.length && !rules) return; // nothing this event can change: no reads, no writes
  try {
    await ensureSchema();
    for (const rel of relations) await applyRelation(rel);
    if (rules) {
      // Labels and components are not in the event payload, so one read fills them in.
      const full = await getIssueForRules(String(e.issue!.id));
      if ((await suggestFromIssue(full)) === 'suggested') console.log('rules: suggested an issue');
    }
  } catch (err) {
    console.error('onIssueChange failed', errText(err));
  }
}

/** Confluence pages created or edited: a page linking to a flagged root issue joins its matter. */
export async function onPageChange(event: unknown): Promise<void> {
  const e = (event ?? {}) as { atlassianId?: string; eventCreatedDate?: string; content?: { id?: string | number }; selfGenerated?: boolean };
  if (e.selfGenerated || !e.content?.id) return;
  try {
    if (!(await getSettings()).pageLinks) return; // an officer turned page links off: no page is read
    await ensureSchema();
    await inheritPageFromLinks(String(e.content.id), e.atlassianId ?? null, e.eventCreatedDate ? new Date(e.eventCreatedDate).toISOString() : nowIso());
  } catch (err) {
    console.error('onPageChange failed', errText(err));
  }
}

// ---------- Rovo actions (F11). Identity comes from the invocation context, never from the inputs. ----------

type ActionContext = { principal?: { accountId?: string }; accountId?: string };
const callerOf = (context: unknown) => {
  const c = (context ?? {}) as ActionContext;
  return c.principal?.accountId ?? c.accountId ?? '';
};
type ActionPayload = { matter?: string; time?: string; person?: string };

async function action(context: unknown, run: (caller: string) => Promise<Answer>): Promise<Answer> {
  const caller = callerOf(context);
  if (!caller) return { ok: false, message: 'The ledger could not tell who is asking, so it cannot answer.' };
  try {
    await ensureSchema();
    return await run(caller);
  } catch (err) {
    console.error('action failed', errText(err));
    return { ok: false, message: 'The ledger could not answer just now. Nothing was changed.' };
  }
}

export const actWhoHadAccess = (payload: ActionPayload, context: unknown) => action(context, (c) => whoHadAccess(c, payload?.matter, payload?.time ?? ''));
export const actPersonStatus = (payload: ActionPayload, context: unknown) => action(context, (c) => personStatus(c, payload?.matter, payload?.person ?? 'me'));
export const actMatterSummary = (payload: ActionPayload, context: unknown) => action(context, (c) => matterSummary(c, payload?.matter));
export const actMyBlackouts = (_payload: unknown, context: unknown) => action(context, (c) => myBlackouts(c));
export const actCheckAccess = (payload: { item?: string }, context: unknown) => action(context, (c) => checkAccess(c, payload?.item ?? ''));
