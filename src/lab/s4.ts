// Spike S4: does the unique-key append hold under real concurrency in Forge SQL?
// Driven by a static web trigger (so it can be run from a terminal) and an async-event consumer
// (so appends really run in separate invocations). Results go to the app log with the prefix "s4:".
// See workspace/plan/05_spikes.md, S4.

import { Queue, type AsyncEvent } from '@forge/events';
import { append } from '../ledger/append';
import { verifyChain } from '../ledger/verify';
import { SqlLedgerStore } from '../db/ledgerStore';
import { ensureSchema, listMigrations } from '../db/migrations';
import { nowIso, ulid } from '../util/ids';
import { flagIssue } from '../matter/flag';
import { flagPage } from '../matter/pages';
import { measureExposure } from '../exposure/measure';
import { readRegister } from '../matter/register';
import { disclose, hourly, requestClose, standDown } from '../lifecycle/close';
import { attest, CHANNELS } from '../lifecycle/attest';
import { addOutsidePerson, recordOutsideAck } from '../matter/outside';
import { exportFiles, verifyStored } from '../export/service';
import { ensureScenario, flagRun, playCast } from '../demo/run';
import { matterSummary, myBlackouts, personStatus, whoHadAccess } from '../ask/ledger';

interface S4Body extends Record<string, unknown> {
  matterId: string;
  i: number;
  runId: string;
}

const queue = new Queue<S4Body>({ key: 's4-append' });
const store = new SqlLedgerStore();

async function appendOne(matterId: string, i: number, mode: string) {
  const started = Date.now();
  const { entry, attempts } = await append(store, matterId, {
    id: ulid(),
    type: 'NOTE',
    occurred_at: nowIso(),
    time_basis: 'action',
    actor: null,
    subject: null,
    item_id: null,
    payload: { lab: 's4', i, mode },
    source: 'lab-s4',
    simulated: false,
  });
  console.log(`s4:append matter=${matterId} i=${i} seq=${entry.seq} attempts=${attempts} ms=${Date.now() - started} mode=${mode}`);
  return attempts;
}

export async function verifyMatter(matterId: string): Promise<void> {
  const chain = await store.readChain(matterId);
  const r = verifyChain(matterId, chain);
  const seqs = chain.map((e) => e.seq).join(',');
  console.log(
    `s4:verify matter=${matterId} ok=${r.ok} count=${r.count} problem=${r.problem ?? '-'} firstBadSeq=${r.firstBadSeq ?? '-'} seqs=${seqs}`,
  );
}

interface WebTriggerRequest {
  userPath?: string;
  queryParameters?: Record<string, string[]>;
}

export async function webTrigger(req: WebTriggerRequest): Promise<{ outputKey: string }> {
  const q = (name: string) => req.queryParameters?.[name]?.[0];
  const expected = process.env.LAB_TOKEN;
  if (process.env.IL_DEV_TOOLS !== '1' || !expected || q('t') !== expected) return { outputKey: 'forbidden' };

  try {
    const migrations = await ensureSchema();
    console.log(`s4:schema applied-now=${JSON.stringify(migrations)} all=${JSON.stringify(await listMigrations())}`);
    const path = req.userPath ?? '';
    const n = Math.min(Math.max(Number(q('n') ?? '10') || 10, 1), 50);

    if (path.startsWith('/race')) {
      const matterId = ulid();
      const runId = ulid();
      const mode = q('mode') === 'inproc' ? 'inproc' : 'queue';
      console.log(`s4:race start matter=${matterId} n=${n} mode=${mode} at=${nowIso()}`);
      if (mode === 'inproc') {
        const results = await Promise.allSettled(Array.from({ length: n }, (_, i) => appendOne(matterId, i, mode)));
        const attempts = results.map((r) => (r.status === 'fulfilled' ? r.value : -1));
        const failed = results.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason));
        console.log(`s4:race done matter=${matterId} maxAttempts=${Math.max(...attempts)} failed=${failed.length} ${failed.slice(0, 2).join(' | ')}`);
        await verifyMatter(matterId);
      } else {
        await queue.push(Array.from({ length: n }, (_, i) => ({ body: { matterId, i, runId } })));
        console.log(`s4:race queued matter=${matterId} n=${n}`);
      }
      return { outputKey: 'accepted' };
    }

    // Developer-only: flag an issue as a named account, using the app's own read access.
    if (path.startsWith('/flag')) {
      const issue = q('issue') ?? '';
      const actor = q('actor');
      if ((!issue && !q('page')) || !actor) return { outputKey: 'bad-request' };
      const pageId = q('page');
      const r = pageId
        ? await flagPage({ actor, pageId, codename: q('codename') ?? 'Falcon', description: q('desc') ?? null, as: 'app' })
        : await flagIssue({ actor, issue, codename: q('codename') ?? 'Falcon', description: q('desc') ?? null, as: 'app', isDemo: q('demo') === '1' });
      console.log(`lab:flag ${JSON.stringify(r)}`);
      return { outputKey: 'accepted' };
    }

    if (path.startsWith('/register')) {
      const matterId = q('matter');
      if (!matterId) return { outputKey: 'bad-request' };
      const reg = await readRegister(matterId);
      if (!reg) {
        console.log(`lab:register matter=${matterId} not found`);
        return { outputKey: 'accepted' };
      }
      for (const e of await store.readChain(matterId)) {
        console.log(`lab:chain seq=${e.seq} type=${e.type} actor=${e.actor} subject=${e.subject} at=${e.occurred_at} payload=${JSON.stringify(e.payload)}`);
      }
      console.log(`lab:register ${reg.matter.codename} status=${reg.matter.status} chain=${JSON.stringify(reg.chain)} items=${reg.items.map((i) => i.key).join(',')} unexplained=${JSON.stringify(reg.unexplained.map((u) => u.text))}`);
      for (const r of reg.rows) {
        console.log(
          `lab:register-row ${r.display_name} status=${r.status} first=${r.first_access_at} basis=${r.first_access_basis} by=${r.introduced_by ?? '-'} ack=${r.ack_at ?? '-'} ev=${r.evidence_beacon}/${r.evidence_event}`,
        );
      }
      return { outputKey: 'accepted' };
    }

    if (path.startsWith('/exposure')) {
      const matterId = q('matter');
      const actor = q('actor');
      if (!matterId || !actor) return { outputKey: 'bad-request' };
      const r = await measureExposure(matterId, actor);
      console.log(`lab:exposure could=${r.couldOpen} onList=${r.onList} unrecorded=${JSON.stringify(r.unrecorded.map((u) => u.name))} lost=${JSON.stringify(r.lostAccess.map((u) => u.name))} measured=${r.itemsMeasured} notMeasured=${r.itemsNotMeasured}`);
      return { outputKey: 'accepted' };
    }

    // Developer-only lifecycle steps, so the close path can be tested from a terminal.
    if (path.startsWith('/disclose')) {
      const matterId = q('matter');
      const actor = q('actor');
      if (!matterId || !actor) return { outputKey: 'bad-request' };
      const r = await disclose(matterId, actor, q('at') ?? new Date().toISOString(), q('ref') ?? null);
      console.log(`lab:disclose ${JSON.stringify(r)}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/outside')) {
      const matterId = q('matter');
      const actor = q('actor');
      if (!matterId || !actor) return { outputKey: 'bad-request' };
      const r = await addOutsidePerson(actor, {
        matterId,
        name: q('name') ?? '',
        firm: q('firm') ?? '',
        role: q('role') ?? '',
        phone: q('phone') ?? '',
        toldBy: q('by') ?? actor,
        toldAt: q('at') ?? new Date().toISOString(),
        reason: q('reason') ?? '',
      });
      console.log(`lab:outside ${JSON.stringify(r)}`);
      if (r.ok && r.id && q('ack') === '1') console.log(`lab:outside-ack ${JSON.stringify(await recordOutsideAck(actor, matterId, r.id))}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/standdown')) {
      const matterId = q('matter');
      const actor = q('actor');
      if (!matterId || !actor) return { outputKey: 'bad-request' };
      const r = await standDown(matterId, actor, q('at') ?? new Date().toISOString(), q('reason') ?? '');
      console.log(`lab:standdown ${JSON.stringify(r)}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/close')) {
      const matterId = q('matter');
      const actor = q('actor');
      if (!matterId || !actor) return { outputKey: 'bad-request' };
      // The developer endpoint signs off the blind spots for the test, as an officer would in the console.
      const all = Object.fromEntries(CHANNELS.map((c) => [c.key, 'not-used']));
      console.log(`lab:attest ${JSON.stringify(await attest(actor, matterId, all, 'developer endpoint test'))}`);
      console.log(`lab:close ${JSON.stringify(await requestClose(matterId, actor))}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/verifystored')) {
      const matterId = q('matter');
      if (!matterId) return { outputKey: 'bad-request' };
      const r = await verifyStored(matterId);
      console.log(`lab:verifystored ok=${r?.ok} summary=${r?.summary} sealFrom=${r?.sealFrom} chain=${JSON.stringify(r?.chain)} evidence=${JSON.stringify(r?.evidence)}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/export')) {
      const matterId = q('matter');
      if (!matterId) return { outputKey: 'bad-request' };
      const r = await exportFiles(matterId, q('asOf') || null);
      for (const f of r?.files ?? []) console.log(`lab:export ${f.name} bytes=${f.content.length}`);
      const csv = r?.files[0]?.content ?? '';
      for (const line of csv.split('\r\n').slice(0, 40)) console.log(`lab:csv ${line.slice(0, 400)}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/demo')) {
      const actor = q('actor');
      const project = q('project');
      if (!actor || !project) return { outputKey: 'bad-request' };
      const { run, created } = await ensureScenario(project);
      console.log(`lab:demo scenario created=${created} incident=${run.incident.key} sub=${run.subtask?.key} linked=${run.linked.key} bug=${run.bug.key}`);
      if (q('flag') === '1') {
        const f = await flagRun(run, actor, 'app');
        console.log(`lab:demo flagged ${JSON.stringify(f)} steps=${await playCast(f.matterId)}`);
      }
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/ask')) {
      const actor = q('actor');
      if (!actor) return { outputKey: 'bad-request' };
      const kind = q('q') ?? 'who';
      const r =
        kind === 'who'
          ? await whoHadAccess(actor, q('matter'), q('time') ?? '')
          : kind === 'person'
            ? await personStatus(actor, q('matter'), q('person') ?? 'me')
            : kind === 'summary'
              ? await matterSummary(actor, q('matter'))
              : await myBlackouts(actor);
      console.log(`lab:ask ${kind} ${JSON.stringify(r).slice(0, 1500)}`);
      return { outputKey: 'accepted' };
    }
    if (path.startsWith('/hourly')) {
      await hourly();
      console.log('lab:hourly done');
      return { outputKey: 'accepted' };
    }

    if (path.startsWith('/verify')) {
      const matterId = q('matter');
      if (!matterId) return { outputKey: 'bad-request' };
      await verifyMatter(matterId);
      return { outputKey: 'accepted' };
    }

    return { outputKey: 'bad-request' };
  } catch (err) {
    console.error('s4:error', err instanceof Error ? `${err.name}: ${err.message}` : JSON.stringify(err));
    return { outputKey: 'error' };
  }
}

export async function consumer(event: AsyncEvent<S4Body>): Promise<void> {
  await ensureSchema();
  const { matterId, i } = event.body;
  try {
    await appendOne(matterId, i, 'queue');
  } catch (err) {
    console.error(`s4:append-failed matter=${matterId} i=${i}`, err instanceof Error ? err.message : JSON.stringify(err));
    throw err;
  }
}
