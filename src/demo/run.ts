// Judge kit (F10): seed the scenario, run the express demo, replay the simulated cast, simulate a person.
// Real matters can never contain simulated people: every simulated write checks the matter is a demo matter.

import { kvs } from '@forge/kvs';
import { claimStep } from '../db/lifecycle';
import { findLiveItem, getMatter, hasEntry, insertEvidence, upsertPerson } from '../db/repo';
import { recordFirstAccess } from '../capture/observe';
import { record } from '../ledger/service';
import { flagIssue } from '../matter/flag';
import { noticeFor } from '../notice/text';
import { suggestFromIssue } from '../rules/onIssueChange';
import {
  createIssue,
  getIssueForRules,
  linkIssues,
  listProjects,
  projectIssueTypes,
  setIssueProperty,
  type JiraIssueType,
} from '../platform/jira';
import { nowIso, ulid } from '../util/ids';
import { jobs } from '../lifecycle/close';
import { CAST, DEMO_CODENAMES, SCRIPT, STEP_SECONDS, castName, scenarioTime, type Step, type Target } from './script';

export const SEED_PROPERTY = 'insider-ledger-seed';
const RUNS_KEY = 'demo-runs';

interface IssueRef {
  id: string;
  key: string;
}

export interface DemoRun {
  n: number;
  projectKey: string;
  incident: IssueRef;
  subtask: IssueRef | null;
  linked: IssueRef;
  bug: IssueRef;
  createdAt: string;
  matterId?: string;
  codename?: string;
  flagAt?: string;
}

async function getRuns(): Promise<DemoRun[]> {
  const v = (await kvs.get(RUNS_KEY)) as { runs?: DemoRun[] } | undefined;
  return v?.runs ?? [];
}

async function saveRun(run: DemoRun): Promise<void> {
  const runs = (await getRuns()).filter((r) => r.n !== run.n);
  runs.push(run);
  runs.sort((a, b) => a.n - b.n);
  await kvs.set(RUNS_KEY, { runs: runs.slice(-30) });
}

/**
 * Whether an issue was created by the demo seed. Decided from the app's own storage, which users cannot write,
 * not from the issue property alone (anyone who can edit an issue can set a property on it).
 */
export async function isSeededIssue(issue: string): Promise<boolean> {
  const k = issue.trim().toUpperCase();
  return (await getRuns()).some((r) => [r.incident, r.subtask, r.linked, r.bug].some((i) => i && (i.key.toUpperCase() === k || i.id === issue.trim())));
}

export async function runForMatter(matterId: string): Promise<DemoRun | undefined> {
  return (await getRuns()).find((r) => r.matterId === matterId);
}

export async function demoState() {
  const runs = await getRuns();
  return { runs: runs.map((r) => ({ n: r.n, projectKey: r.projectKey, incident: r.incident.key, bug: r.bug.key, matterId: r.matterId ?? null, codename: r.codename ?? null })) };
}

/** Projects the caller can see, for the "where to create the scenario" picker. */
export async function projectChoices() {
  return (await listProjects('user')).map((p) => ({ key: p.key, name: p.name, type: p.projectTypeKey }));
}

function pickTypes(types: JiraIssueType[]) {
  const std = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const by = (...names: string[]) => names.map((n) => std.find((t) => t.name.toLowerCase() === n)).find(Boolean);
  const main = by('incident', 'task', 'story') ?? std[0];
  return { main, bug: by('bug') ?? main, task: by('task') ?? main, sub: types.find((t) => t.subtask) ?? null };
}

/**
 * Creates the scenario issues in a project: the incident, a sub-task, a linked task and an ordinary bug that the
 * rules do not match. Uses only standard fields. Each seeded issue carries a marker property.
 */
export async function createScenario(projectKey: string): Promise<DemoRun> {
  const types = pickTypes(await projectIssueTypes(projectKey));
  if (!types.main) throw new Error('This project has no issue type the demo can use.');
  const runs = await getRuns();
  const n = (runs[runs.length - 1]?.n ?? 0) + 1;
  const tag = n > 1 ? ` (demo run ${n})` : ' (demo)';
  const incident = await createIssue({
    projectKey,
    issueTypeId: types.main.id,
    summary: `Ransomware detected on the payments cluster${tag}`,
    description:
      'Demo scenario created by Insider Ledger. Encrypted files were found on three payment servers; card data may be affected. Simulated people and scenario times are labelled in the app.',
    labels: ['security', 'incident', 'insider-ledger-demo'],
    priority: 'Highest',
  });
  let subtask: IssueRef | null = null;
  if (types.sub) {
    try {
      subtask = await createIssue({ projectKey, issueTypeId: types.sub.id, summary: `Assess disclosure obligations${tag}`, parentKey: incident.key });
    } catch (err) {
      console.warn('seed: sub-task not created', err instanceof Error ? err.message : String(err));
    }
  }
  const linked = await createIssue({ projectKey, issueTypeId: types.task!.id, summary: `Rotate payment gateway credentials${tag}`, labels: ['insider-ledger-demo'] });
  const bug = await createIssue({ projectKey, issueTypeId: types.bug!.id, summary: `Login page shows the wrong logo on mobile${tag}`, labels: ['insider-ledger-demo'], priority: 'Low' });
  await linkIssues(incident.key, linked.key);
  for (const i of [incident, subtask, linked, bug]) if (i) await setIssueProperty(i.id, SEED_PROPERTY, { run: n, demo: true });

  // Show the rules at work: the incident is suggested, the ordinary bug is not. (The app's own issue events are
  // filtered out of triggers, so the rules run here directly.)
  for (const i of [incident, bug]) {
    try {
      await suggestFromIssue(await getIssueForRules(i.id));
    } catch (err) {
      console.warn('seed: rules failed', err instanceof Error ? err.message : String(err));
    }
  }
  const run: DemoRun = { n, projectKey, incident, subtask, linked, bug, createdAt: nowIso() };
  await saveRun(run);
  return run;
}

/** "Create scenario" is idempotent: it reuses the first run that has not been flagged yet. */
export async function ensureScenario(projectKey: string): Promise<{ run: DemoRun; created: boolean }> {
  const open = (await getRuns()).find((r) => !r.matterId);
  if (open) return { run: open, created: false };
  return { run: await createScenario(projectKey), created: true };
}

/** Flags a run's incident as a demo matter in the caller's name, trying codenames until one is free. */
export async function flagRun(run: DemoRun, actor: string, as: 'user' | 'app' = 'user'): Promise<{ matterId: string; codename: string }> {
  for (const name of DEMO_CODENAMES) {
    const r = await flagIssue({
      actor,
      issue: run.incident.key,
      codename: run.n > DEMO_CODENAMES.length ? `${name} ${run.n}` : name,
      description: 'Demo scenario: ransomware on the payments cluster may need to be disclosed to the market.',
      as,
      isDemo: true,
    });
    if (r.ok) {
      const m = await getMatter(r.matterId);
      Object.assign(run, { matterId: r.matterId, codename: r.codename, flagAt: m?.identified_at ?? nowIso() });
      await saveRun(run);
      return { matterId: r.matterId, codename: r.codename };
    }
    if (r.code === 'already-flagged' && r.matterId) {
      Object.assign(run, { matterId: r.matterId });
      await saveRun(run);
      return { matterId: r.matterId, codename: run.codename ?? '' };
    }
    if (r.code !== 'codename-taken') throw new Error(r.message);
  }
  throw new Error('No free demo codename.');
}

/** Queues the cast: one step every few seconds. */
export async function playCast(matterId: string): Promise<number> {
  const matter = await getMatter(matterId);
  if (!matter || !Number(matter.is_demo)) throw new Error('The cast plays only in a demo matter.');
  const now = nowIso();
  for (const c of CAST) await upsertPerson(c.id, `${c.name} (simulated)`, 'simulated', now);
  const batch = SCRIPT.map((_, i) => ({ body: { kind: 'demo-step' as const, matterId, step: i }, delayInSeconds: Math.min(900, 2 + i * STEP_SECONDS) }));
  for (let i = 0; i < batch.length; i += 50) await jobs.push(batch.slice(i, i + 50));
  return SCRIPT.length;
}

export async function expressDemo(actor: string, projectKey: string) {
  const { run } = await ensureScenario(projectKey);
  const flagged = await flagRun(run, actor);
  const steps = await playCast(flagged.matterId);
  return { ...flagged, steps, incident: run.incident.key };
}

export async function newDemoRun(actor: string, projectKey: string) {
  const run = await createScenario(projectKey);
  const flagged = await flagRun(run, actor);
  const steps = await playCast(flagged.matterId);
  return { ...flagged, steps, incident: run.incident.key };
}

async function itemFor(run: DemoRun, target: Target): Promise<string | null> {
  const ref = target === 'subtask' ? (run.subtask ?? run.incident) : target === 'linked' ? run.linked : run.incident;
  return (await findLiveItem('jira', ref.id))?.item_id ?? (await findLiveItem('jira', run.incident.id))?.item_id ?? null;
}

/** Applies one scripted step through the real ledger path, as simulated and on the scenario clock. */
async function applyStep(matterId: string, run: DemoRun, s: Step, i: number, flagAt: string): Promise<void> {
  const at = scenarioTime(flagAt, s.at);
  const itemId = 'target' in s ? await itemFor(run, s.target) : null;
  const common = { time_basis: 'scenario' as const, source: 'scenario', simulated: true };
  switch (s.kind) {
    case 'backfill':
      if (itemId) await recordFirstAccess({ matterId, itemId, accountId: s.who, type: 'ACCESS_BACKFILLED', basis: s.basis, occurredAt: at, timeBasis: 'scenario', source: 'scenario', actor: null, simulated: true });
      return;
    case 'introduce':
      await record(matterId, { ...common, type: 'INTRODUCED', occurred_at: at, actor: s.by, subject: s.who, item_id: itemId, payload: { via: s.via } });
      return;
    case 'reason':
      await record(matterId, { ...common, type: 'REASON_GIVEN', occurred_at: at, actor: s.by, subject: s.who, payload: { text: s.text } });
      return;
    case 'open':
      if (!itemId) return;
      await insertEvidence({ id: ulid(), matter_id: matterId, item_id: itemId, account_id: s.who, kind: 'view-beacon', occurred_at: at, received_at: nowIso(), detail: 'simulated', dedupe_key: `sim|${matterId}|${i}`, simulated: true });
      await recordFirstAccess({ matterId, itemId, accountId: s.who, type: 'ACCESS_FIRST', basis: 'opened', occurredAt: at, timeBasis: 'scenario', source: 'scenario', actor: s.who, simulated: true });
      return;
    case 'ack':
      if (await hasEntry(matterId, s.who, 'ACKNOWLEDGED')) return;
      await record(matterId, { ...common, type: 'ACKNOWLEDGED', occurred_at: at, actor: s.who, subject: s.who, item_id: itemId, payload: { text_version: noticeFor(run.codename ?? '').version, surface: 'simulated' } });
      return;
  }
}

/** Queue consumer for one step. Catches up any earlier step that has not run, so order is kept. */
export async function runDemoStep(matterId: string, step: number): Promise<void> {
  const matter = await getMatter(matterId);
  if (!matter || !Number(matter.is_demo) || matter.status !== 'open') return;
  const run = await runForMatter(matterId);
  if (!run) return;
  const flagAt = run.flagAt ?? matter.identified_at;
  for (let j = 0; j <= Math.min(step, SCRIPT.length - 1); j++) {
    if (!(await claimStep(`demo|${matterId}|${j}`, nowIso()))) continue;
    try {
      await applyStep(matterId, run, SCRIPT[j], j, flagAt);
    } catch (err) {
      console.error('demo: step failed', j, err instanceof Error ? err.message : String(err));
    }
  }
}

// ---------- simulate a person ----------

export type SimAction = 'open' | 'mention' | 'assign';

export function simIdFor(name: string): string | null {
  const known = CAST.find((c) => c.id === name || c.name.toLowerCase() === name.trim().toLowerCase());
  if (known) return known.id;
  const slug = name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return slug.length >= 2 ? `sim:${slug}` : null;
}

/**
 * Runs one action for a simulated person through the real rules: an open with no introduction is
 * self-discovered; a mention or assignment by someone makes them "brought in by".
 */
export async function simulatePerson(matterId: string, name: string, action: SimAction, by: string | null) {
  const matter = await getMatter(matterId);
  if (!matter || !Number(matter.is_demo)) return { ok: false as const, message: 'Simulated people can only be added to a demo matter.' };
  if (matter.status !== 'open') return { ok: false as const, message: 'This demo matter is no longer open.' };
  const who = simIdFor(name);
  if (!who) return { ok: false as const, message: 'Give the simulated person a name.' };
  const run = await runForMatter(matterId);
  const itemId = run ? await itemFor(run, 'root') : null;
  if (!itemId) return { ok: false as const, message: 'The demo incident is not in this matter.' };
  const display = CAST.find((c) => c.id === who)?.name ?? name.trim();
  const now = nowIso();
  await upsertPerson(who, `${display} (simulated)`, 'simulated', now);
  if (action === 'open') {
    await insertEvidence({ id: ulid(), matter_id: matterId, item_id: itemId, account_id: who, kind: 'view-beacon', occurred_at: now, received_at: now, detail: 'simulated', dedupe_key: `sim|${matterId}|${who}|${now}`, simulated: true });
    const first = await recordFirstAccess({ matterId, itemId, accountId: who, type: 'ACCESS_FIRST', basis: 'opened', occurredAt: now, timeBasis: 'scenario', source: 'simulate-panel', actor: who, simulated: true });
    return { ok: true as const, message: first ? `${display} opened the incident. With no introduction, they show as self-discovered.` : `${display} opened it again; only the first access is recorded.` };
  }
  const byId = by && (by.startsWith('sim:') ? by : simIdFor(by));
  await record(matterId, {
    type: 'INTRODUCED',
    occurred_at: now,
    time_basis: 'scenario',
    actor: byId ?? null,
    subject: who,
    item_id: itemId,
    payload: { via: action === 'assign' ? 'assign' : 'comment-mention' },
    source: 'simulate-panel',
    simulated: true,
  });
  return { ok: true as const, message: `${display} was ${action === 'assign' ? 'assigned' : 'mentioned'}${byId ? ` by ${castName(byId)}` : ''}: Notified until they open it.` };
}
