import { describe, expect, it } from 'vitest';
import { append } from '../src/ledger/append';
import { evidenceDigest, sha256Hex } from '../src/ledger/hash';
import { evidenceForDigest } from '../src/ledger/evidence';
import type { Membership } from '../src/ledger/projection';
import { beganAfterEnd, lostAccess, proposeEndTimes, stepTime } from '../src/lifecycle/endTimes';
import { announcementText, basisText, buildEvidenceJson, buildInsiderListCsv, buildSummaryHtml, csvCell, identifiedFrom, lastListUpdate, prefixOf, splitName, statusText, utc, type ExportInput } from '../src/export/build';
import { EVIDENCE_FORMAT, evidenceDigestAsync, tamperEdit, tamperRecompute, verifyFile, type EvidenceFile } from '../src/verifier/core';
import { simIdFor } from '../src/demo/run';
import { sealFromComments } from '../src/export/service';
import { SCRIPT, scenarioTime } from '../src/demo/script';
import { input, MemoryStore } from './ledger/helpers';

const sha = async (t: string) => sha256Hex(t);
const M = '01JMATTERKESTREL0000000000';

function member(id: string, o: Partial<Membership> = {}): Membership {
  return {
    matter_id: M,
    account_id: id,
    status: 'active',
    notified_at: null,
    notified_via: null,
    introduced_by: null,
    first_access_at: '2026-11-17T14:00:00.000Z',
    first_access_item_id: 'i1',
    first_access_basis: 'opened',
    access_sources: null,
    reason: null,
    reason_by: null,
    reason_at: null,
    ack_at: null,
    ack_text_version: null,
    ended_at: null,
    ended_basis: null,
    ended_confirmed_by: null,
    unexplained: false,
    unexplained_outcome: null,
    agent_checkins: 0,
    simulated: false,
    last_seq: 1,
    ...o,
  };
}

describe('end times', () => {
  const announced = '2026-11-18T09:00:00.000Z';
  it('proposes the announcement for everyone, and keeps a detected loss of access as a note', () => {
    const ms = [member('a'), member('b'), member('c', { status: 'ended' })];
    const p = proposeEndTimes(ms, new Map([['b', '2026-11-17T20:00:00.000Z']]), announced);
    expect(p).toEqual([
      { account_id: 'a', proposed_at: announced, basis: 'disclosed', detected: false, lost_at: null },
      { account_id: 'b', proposed_at: announced, basis: 'disclosed', detected: false, lost_at: '2026-11-17T20:00:00.000Z' },
    ]);
  });
  it('closing without an announcement ends access at that time, with its own basis', () => {
    const p = proposeEndTimes([member('a'), member('b')], new Map([['b', '2026-11-17T20:00:00.000Z']]), announced, 'stood-down');
    expect(p.map((x) => x.basis)).toEqual(['stood-down', 'stood-down']);
    expect(p.map((x) => x.proposed_at)).toEqual([announced, announced]);
    expect(p[1].lost_at).toBe('2026-11-17T20:00:00.000Z');
  });
  it('ignores a loss detected before the person started or after the announcement', () => {
    const p = proposeEndTimes([member('a'), member('b')], new Map([['a', '2026-11-17T13:00:00.000Z'], ['b', '2026-11-18T10:00:00.000Z']]), announced);
    expect(p.map((x) => x.lost_at)).toEqual([null, null]);
  });
  it('someone whose access began after the announcement is marked, ends at their start, and is left off the list', () => {
    const late = member('d', { first_access_at: '2026-11-18T10:00:00.000Z' });
    const [p] = proposeEndTimes([late], new Map(), announced);
    expect(p).toMatchObject({ proposed_at: '2026-11-18T10:00:00.000Z', basis: 'after-end' });
    expect(beganAfterEnd(late, announced)).toBe(true);
    expect(beganAfterEnd(member('a'), announced)).toBe(false);
    expect(beganAfterEnd(member('n', { first_access_at: null, notified_at: '2026-11-18T09:00:00.000Z' }), announced)).toBe(true);
    expect(beganAfterEnd(member('e', { ended_basis: 'after-end' }), null)).toBe(true);
  });
  it('finds real people who lost access, never simulated ones or people who never opened', () => {
    const ms = [member('a'), member('b'), member('sim:x', { simulated: true }), member('n', { first_access_at: null, status: 'notified' })];
    expect(lostAccess(ms, new Set(['a']))).toEqual(['b']);
  });
});

async function sealedFile(): Promise<EvidenceFile> {
  const store = new MemoryStore();
  let t = Date.UTC(2026, 10, 17, 14, 0, 0, 0);
  const opts = { now: () => new Date((t += 1000)), sleep: async () => {} };
  for (let i = 0; i < 5; i++) await append(store, M, input({ id: `01JE${String(i).padStart(22, '0')}`, type: i === 2 ? 'ACCESS_FIRST' : 'NOTE' }), opts);
  const evidence = [1, 2, 3].map((i) => ({
    id: `01JV${String(i).padStart(22, '0')}`,
    matter_id: M,
    item_id: 'i1',
    account_id: 'a',
    kind: 'view-beacon',
    occurred_at: '2026-11-17T14:00:00.000Z',
    received_at: '2026-11-17T14:00:01.000Z',
    detail: null,
    simulated: false,
  }));
  const d = evidenceDigest(evidence.map(evidenceForDigest), evidence[2].id);
  await append(
    store,
    M,
    input({ id: '01JSEAL0000000000000000000', type: 'SEALED', subject: null, payload: { entry_count: 6, evidence_digest: d.digest, evidence_max_id: evidence[2].id, evidence_count: d.count } }),
    opts,
  );
  const entries = store.rows.get(M)!;
  return { format: EVIDENCE_FORMAT, matter: { id: M, codename: 'Kestrel' }, entries, evidence };
}

describe('verifier (the same code as the offline tool)', () => {
  it('passes all three checks on an untouched file with the right seal', async () => {
    const f = await sealedFile();
    const seal = f.entries[f.entries.length - 1].hash;
    const r = await verifyFile(sha, f, seal);
    expect(r.ok).toBe(true);
    expect(r.chain.count).toBe(6);
    expect(r.evidence).toMatchObject({ checked: true, ok: true, covered: 3 });
  });
  it('without a seal, reports check 1 only and does not claim success', async () => {
    const r = await verifyFile(sha, await sealedFile(), null);
    expect(r.chain.ok).toBe(true);
    expect(r.seal.matches).toBeNull();
    expect(r.ok).toBe(false);
  });
  it('tamper test 1: an edited value fails check 1 at that entry', async () => {
    const f = await sealedFile();
    const seal = f.entries[f.entries.length - 1].hash;
    const r = await verifyFile(sha, tamperEdit(f, 3), seal);
    expect(r.chain.ok).toBe(false);
    expect(r.chain.firstBadSeq).toBe(3);
  });
  it('tamper test 2: edit and recompute passes check 1 and fails check 2', async () => {
    const f = await sealedFile();
    const seal = f.entries[f.entries.length - 1].hash;
    const r = await verifyFile(sha, await tamperRecompute(sha, f, 3), seal);
    expect(r.chain.ok).toBe(true);
    expect(r.seal.matches).toBe(false);
    expect(r.ok).toBe(false);
  });
  it('an edited evidence row fails check 3', async () => {
    const f = await sealedFile();
    const seal = f.entries[f.entries.length - 1].hash;
    f.evidence[1].account_id = 'someone-else';
    const r = await verifyFile(sha, f, seal);
    expect(r.evidence.ok).toBe(false);
    expect(r.ok).toBe(false);
  });
  it('the browser digest equals the server digest', async () => {
    const f = await sealedFile();
    const server = evidenceDigest(f.evidence.map(evidenceForDigest), 'Z');
    const browser = await evidenceDigestAsync(sha, f.evidence, 'Z');
    expect(browser).toEqual(server);
  });
});

describe('export', () => {
  it('formats UTC as the template asks', () => {
    expect(utc('2026-11-17T14:02:59.123Z')).toBe('2026-11-17, 14:02');
    expect(utc(null)).toBe('');
  });
  it('splits names on a best-effort basis', () => {
    expect(splitName('Ana Lindqvist (simulated)')).toEqual({ first: 'Ana', last: 'Lindqvist' });
    expect(splitName('Mary Ann de Vries')).toEqual({ first: 'Mary Ann de', last: 'Vries' });
    expect(splitName('Cher')).toEqual({ first: 'Cher', last: '' });
  });
  it('quotes CSV cells and neutralises formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });

  async function exportInput(): Promise<ExportInput> {
    const f = await sealedFile();
    return {
      matter: {
        id: M,
        codename: 'Kestrel',
        description: 'Ransomware',
        template: 'eu_uk_insider_list',
        status: 'closed',
        identified_at: '2026-11-17T14:00:00.000Z',
        disclosed_at: '2026-11-18T09:00:00.000Z',
        disclosed_ref: 'RNS 1234',
        seal_hash: f.entries[5].hash,
        sealed_at: '2026-11-18T09:10:00.000Z',
        is_demo: true,
        anchor: 'jira:INC-9',
      },
      company: { name: 'Example Holdings plc', address: '1 Example Street' },
      items: [{ id: 'i1', product: 'jira', key: 'INC-9', title: 'Ransomware', origin: 'root' }],
      members: [
        { ...member('sim:tomas', { simulated: true, introduced_by: 'sim:ana', notified_via: 'comment-mention', reason: 'Incident commander.', ended_at: '2026-11-18T09:00:00.000Z' }), display_name: 'Tomás Reyes (simulated)' },
      ],
      names: { 'sim:ana': 'Ana Lindqvist (simulated)' },
      entries: f.entries,
      evidence: f.evidence,
      generatedAt: '2026-11-18T09:11:00.000Z',
      appVersion: 'test',
      limitation: 'Records access in Atlassian only.',
    };
  }

  it('writes the template columns, UTC times, blanks for fields not held, and the sample watermark', async () => {
    const csv = buildInsiderListCsv(await exportInput());
    const lines = csv.replace('﻿', '').split('\r\n');
    expect(lines[0]).toBe('SAMPLE INCIDENT: simulated people and scripted times. This is not a real insider list.');
    const header = lines.find((l) => l.startsWith('First name(s)'))!;
    expect(header).toContain('Professional telephone number(s)');
    expect(header).toContain('Ceased (the date and time');
    expect(csv).toContain('left blank: Professional telephone number(s); National Identification Number or otherwise Date of Birth.');
    const row = lines.find((l) => l.startsWith('Tomás'))!;
    expect(row).toContain('Reyes');
    expect(row).toContain('Brought in by Ana Lindqvist (simulated), mentioned in a comment: Incident commander. Access: opened a flagged item.');
    expect(row).toContain('"2026-11-17, 14:00"');
    expect(row).toContain('"2026-11-18, 09:00"');
    expect(row).toContain('SIMULATED');
    expect(csv).toContain('Not held in Atlassian');
  });
  it('says when a matter closed without an announcement, and why', async () => {
    const x = await exportInput();
    x.matter.end_kind = 'stood-down';
    x.matter.disclosed_ref = 'Not inside information after review.';
    expect(announcementText(x)).toBe('None. Closed without an announcement at 2026-11-18, 09:00 UTC: Not inside information after review.');
    const csv = buildInsiderListCsv(x);
    expect(csv).toContain('Public announcement,"None. Closed without an announcement');
    expect(buildSummaryHtml(x)).toContain('Closed without an announcement 2026-11-18, 09:00 UTC (Not inside information after review.)');
    expect(buildSummaryHtml(x)).not.toContain('Announced 2026');
  });
  it('dates "last update" by the last change to the list, not the seal or a measurement', async () => {
    const x = await exportInput();
    // The fixture's only list change is one ACCESS_FIRST; notes and the seal come after it.
    const access = x.entries.find((e) => e.type === 'ACCESS_FIRST')!;
    expect(lastListUpdate(x.entries, 'fallback')).toBe(access.recorded_at);
    expect(access.recorded_at < x.entries[x.entries.length - 1].recorded_at).toBe(true);
    expect(lastListUpdate(x.entries.filter((e) => e.type === 'SEALED'), 'fallback')).toBe('fallback');
  });
  it('dates "last update" of a sample incident by its scripted clock when that runs ahead, and a real matter by when it was recorded', async () => {
    const x = await exportInput();
    const i = x.entries.findIndex((e) => e.type === 'ACCESS_FIRST');
    const ahead = '2026-11-18T23:05:00.000Z';
    const entries = x.entries.map((e, n) => (n === i ? { ...e, occurred_at: ahead } : e));
    expect(lastListUpdate(entries, 'fallback', true)).toBe(ahead);
    expect(lastListUpdate(entries, 'fallback', false)).toBe(x.entries[i].recorded_at);
    expect(buildInsiderListCsv({ ...x, entries })).toContain('"2026-11-18, 23:05"');
  });
  it('says where each time came from in plain words, not the stored codes', async () => {
    const x = await exportInput();
    const i = x.entries.findIndex((e) => e.type === 'ACCESS_FIRST');
    x.entries = x.entries.map((e, n) => (n === i ? { ...e, subject: 'sim:tomas', time_basis: 'scenario' } : e));
    const row = buildInsiderListCsv(x).split('\r\n').find((l) => l.startsWith('Tomás'))!;
    expect(row).toContain(',scripted,');
    expect(row).not.toContain('scenario');
    expect(basisText('beacon')).toBe('in-page check');
    expect(basisText('event')).toBe('Jira or Confluence event');
    expect(basisText('something-new')).toBe('something-new');
  });
  it('shows statuses in the register\'s words in the list and the summary, and keeps the codes in the evidence file', async () => {
    const x = await exportInput();
    x.members[0] = { ...x.members[0], status: 'pending_ack' };
    expect(buildInsiderListCsv(x)).toContain(',Pending acknowledgment,');
    expect(buildInsiderListCsv(x)).not.toContain('pending_ack');
    expect(buildSummaryHtml(x)).toContain('<td>Pending acknowledgment</td>');
    expect(statusText('ended')).toBe('Ended');
  });
  it('leaves off the list people whose access began after the announcement, and says so', async () => {
    const x = await exportInput();
    x.members.push({ ...member('late', { first_access_at: '2026-11-18T10:00:00.000Z' }), display_name: 'Late Reader' });
    const csv = buildInsiderListCsv(x);
    expect(csv).not.toContain('Late,Reader');
    expect(csv).toContain('Not listed,"1 person first had access at or after 2026-11-18, 09:00 UTC, when it was announced.');
    expect(buildSummaryHtml(x)).toContain('1 person first had access at or after');
    expect(buildSummaryHtml(x)).not.toContain('Late Reader');
  });
  it('carries the settings history up to the seal, and still verifies', async () => {
    const x = await exportInput();
    const store = new MemoryStore();
    await append(store, 'settings-log', input({ type: 'SETTING_CHANGED', actor: 'sim:ana', subject: 'sim:ana', payload: { change: 'first-officer' } }), { sleep: async () => {} });
    x.settings = { intact: true, entries: store.rows.get('settings-log')! };
    const html = buildSummaryHtml(x);
    expect(html).toContain('Settings changes up to the seal');
    expect(html).toContain('Ana Lindqvist (simulated) became the first compliance officer');
    const file = JSON.parse(buildEvidenceJson(x)) as EvidenceFile & { settings_history: { entries: unknown[] } };
    expect(file.settings_history.entries).toHaveLength(1);
    expect((await verifyFile(sha, file, x.matter.seal_hash)).ok).toBe(true);
  });
  it('prints the blind-spot sign-off, or says it is missing', async () => {
    const x = await exportInput();
    expect(buildInsiderListCsv(x)).toContain('Channels the app cannot see,Not signed off');
    const store = new MemoryStore();
    await append(store, M, input({ type: 'ATTESTED', actor: 'sim:ana', subject: null, payload: { channels: [{ channel: 'email', answer: 'not-used' }, { channel: 'calls', answer: 'on-list' }], note: null } }), { sleep: async () => {} });
    x.entries = [...x.entries, ...store.rows.get(M)!];
    const csv = buildInsiderListCsv(x);
    expect(csv).toContain('by Ana Lindqvist (simulated): email: not used; calls and meetings: used, everyone told is on the list');
    expect(buildSummaryHtml(x)).toContain('What the app cannot see');
  });
  it('stamps a list as at a past time with its entry range and last hash instead of the seal', async () => {
    const x = await exportInput();
    const cut = prefixOf(x.entries, x.entries[2].recorded_at);
    x.entries = cut.entries;
    x.prefix = { asOf: x.entries[2].recorded_at, count: cut.count, lastHash: cut.lastHash, total: 6 };
    const csv = buildInsiderListCsv(x);
    expect(csv).toContain(`entries 1–3 of 6. Entry 3 has the hash ${cut.lastHash}`);
    expect(csv).not.toContain('Seal (last hash of the record)');
    expect(buildSummaryHtml(x)).toContain('The list as the record stood at');
  });
  it('the evidence file verifies with the offline verifier', async () => {
    const x = await exportInput();
    const file = JSON.parse(buildEvidenceJson(x)) as EvidenceFile;
    const r = await verifyFile(sha, file, x.matter.seal_hash);
    expect(r.ok).toBe(true);
  });
});

describe('demo', () => {
  it('maps names to stable simulated IDs', () => {
    expect(simIdFor('Tomás Reyes')).toBe('sim:tomas');
    expect(simIdFor('  Zoë  Quinn ')).toBe('sim:zoe-quinn');
    expect(simIdFor('!')).toBeNull();
  });
  it('the script introduces people before they open, and runs on the scenario clock', () => {
    const firstOpen = new Map<string, number>();
    const firstIntro = new Map<string, number>();
    SCRIPT.forEach((s, i) => {
      if (s.kind === 'open' && !firstOpen.has(s.who)) firstOpen.set(s.who, i);
      if (s.kind === 'introduce' && !firstIntro.has(s.who)) firstIntro.set(s.who, i);
    });
    for (const [who, i] of firstIntro) if (firstOpen.has(who)) expect(i).toBeLessThan(firstOpen.get(who)!);
    expect(scenarioTime('2026-11-17T14:00:00.000Z', 3)).toBe('2026-11-17T14:03:00.000Z');
    const times = SCRIPT.map((s) => s.at);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

import { maxBurst, unexplainedCards } from '../src/queries/unexplained';

describe('unexplained access (F14)', () => {
  const base = { display_name: 'Kai', notified_at: null, unexplained: false, unexplained_outcome: null };
  const fmt = (iso: string) => iso.slice(11, 16);
  it('raises a self-discovered person, not an introduced one, the flagger or history', () => {
    const rows = [
      { ...base, account_id: 'kai', introduced_by: null, first_access_at: '2026-11-17T14:00:00.000Z', first_access_basis: 'opened' },
      { ...base, account_id: 'tom', introduced_by: 'ana', notified_at: '2026-11-17T13:00:00.000Z', first_access_at: '2026-11-17T13:05:00.000Z', first_access_basis: 'opened' },
      { ...base, account_id: 'me', introduced_by: null, first_access_at: '2026-11-17T12:00:00.000Z', first_access_basis: 'flagged' },
      { ...base, account_id: 'ana', introduced_by: null, first_access_at: '2026-11-17T11:00:00.000Z', first_access_basis: 'assignee' },
    ];
    const cards = unexplainedCards(rows, new Map(), fmt);
    expect(cards.map((c) => c.account_id)).toEqual(['kai']);
    expect(cards[0].text).toContain('No mention, assignment or link came first');
    expect(cards[0].text).not.toMatch(/knew|leak|suspicious/i);
  });
  it('is stronger for three opens within ten minutes, and gone once explained', () => {
    const r = { ...base, account_id: 'kai', introduced_by: null, first_access_at: '2026-11-17T14:00:00.000Z', first_access_basis: 'opened' };
    const opens = new Map([['kai', ['2026-11-17T14:00:00.000Z', '2026-11-17T14:04:00.000Z', '2026-11-17T14:09:00.000Z', '2026-11-17T16:00:00.000Z']]]);
    expect(unexplainedCards([r], opens, fmt)[0]).toMatchObject({ strong: true, burst: 3, opens: 4 });
    expect(unexplainedCards([{ ...r, unexplained_outcome: 'explained: on call' }], opens, fmt)).toEqual([]);
    expect(maxBurst(['2026-11-17T14:00:00.000Z', '2026-11-17T14:11:00.000Z'])).toBe(1);
  });
});

import { parseQuestionTime } from '../src/ask/ledger';

describe('ask the ledger: times', () => {
  it('needs a date and a zone, and never guesses', () => {
    expect(parseQuestionTime('2026-11-17T15:00:00Z')).toEqual({ iso: '2026-11-17T15:00:00.000Z' });
    expect(parseQuestionTime('2026-11-17 15:00 UTC')).toEqual({ iso: '2026-11-17T15:00:00.000Z' });
    expect(parseQuestionTime('2026-11-17T16:00+01:00')).toEqual({ iso: '2026-11-17T15:00:00.000Z' });
    expect(parseQuestionTime('15:00 UTC')).toMatchObject({ missing: expect.stringContaining('date') });
    expect(parseQuestionTime('2026-11-17 15:00')).toMatchObject({ missing: expect.stringContaining('zone') });
  });
});

import { checkinBucket, parseItem } from '../src/ask/checkin';

describe('check-access (F12)', () => {
  it('finds an issue key or a page in what the agent passed', () => {
    expect(parseItem('please look at INC-12 now')).toEqual({ product: 'jira', key: 'INC-12' });
    expect(parseItem('https://x.atlassian.net/browse/ENG-4')).toEqual({ product: 'jira', key: 'ENG-4' });
    expect(parseItem('https://x.atlassian.net/wiki/spaces/IS/pages/425986/Plan')).toEqual({ product: 'confluence', id: '425986' });
    expect(parseItem('hello')).toBeNull();
  });
  it('buckets check-ins by ten minutes', () => {
    expect(checkinBucket('2026-11-17T14:01:00.000Z')).toBe(checkinBucket('2026-11-17T14:09:59.000Z'));
    expect(checkinBucket('2026-11-17T14:09:59.000Z')).not.toBe(checkinBucket('2026-11-17T14:10:00.000Z'));
  });
});


describe('the list as it stood at a time', () => {
  it('keeps only the entries recorded by then and names the last hash', async () => {
    const f = await sealedFile();
    const asOf = f.entries[2].recorded_at;
    const p = prefixOf(f.entries, asOf);
    expect(p.count).toBe(3);
    expect(p.lastHash).toBe(f.entries[2].hash);
    expect(prefixOf(f.entries, '2000-01-01T00:00:00.000Z')).toEqual({ entries: [], count: 0, lastHash: null });
  });
  it('reads the identification time as the record said it then', () => {
    const e = (type: string, payload: Record<string, string>) => ({ type, payload }) as unknown as Parameters<typeof identifiedFrom>[0][number];
    const opened = e('MATTER_OPENED', { identified_at: '2026-12-06T07:30:00.000Z' });
    const fixed = e('AMENDMENT', { kind: 'identified-at', to: '2026-12-06T06:00:00.000Z' });
    expect(identifiedFrom([opened], 'x')).toBe('2026-12-06T07:30:00.000Z');
    expect(identifiedFrom([opened, fixed], 'x')).toBe('2026-12-06T06:00:00.000Z');
    expect(identifiedFrom([], 'fallback')).toBe('fallback');
  });
});

describe('the seal kept in Jira', () => {
  it('is read from the newest seal comment', () => {
    const a = 'a'.repeat(64);
    const b = 'b'.repeat(64);
    expect(sealFromComments(['Insider Ledger · Kestrel is closed and sealed. Closed by Lee.\nSeal: ' + a, 'unrelated', 'Insider Ledger · Kestrel is closed and sealed.\nSeal: ' + b])).toBe(b);
    expect(sealFromComments(['Seal: ' + a])).toBeNull();
    expect(sealFromComments([])).toBeNull();
  });
});

describe('when an officer step is recorded on a sample incident', () => {
  const entries = [{ occurred_at: '2026-12-09T18:57:00.000Z' }, { occurred_at: '2026-12-09T23:05:00.000Z' }, { occurred_at: '2026-12-09T19:47:00.000Z' }];
  it('follows the scripted clock while it runs ahead of real time, so the seal is not before the announcement', () => {
    expect(stepTime('2026-12-09T19:47:30.000Z', entries, true)).toEqual({ at: '2026-12-09T23:05:00.000Z', scripted: true });
  });
  it('uses the real time once the scripted clock is behind it, and always on a real matter', () => {
    expect(stepTime('2026-12-10T08:00:00.000Z', entries, true)).toEqual({ at: '2026-12-10T08:00:00.000Z', scripted: false });
    expect(stepTime('2026-12-09T19:47:30.000Z', entries, false)).toEqual({ at: '2026-12-09T19:47:30.000Z', scripted: false });
    expect(stepTime('2026-12-09T19:47:30.000Z', [], true)).toEqual({ at: '2026-12-09T19:47:30.000Z', scripted: false });
  });
});
