// People outside Atlassian on an insider list: the form check, how the record treats them, and the export.
import { describe, expect, it } from 'vitest';
import { append } from '../src/ledger/append';
import { rebuild } from '../src/ledger/projection';
import { describeEntry, type Names } from '../src/ledger/describe';
import { lostAccess } from '../src/lifecycle/endTimes';
import { checkOutside } from '../src/matter/outside';
import { buildInsiderListCsv, reasonText } from '../src/export/build';
import { isAtlassianId, isOutsideId } from '../src/util/ids';
import { input, MemoryStore } from './ledger/helpers';

const M = '01JMATTEROUTSIDE0000000000';
const NOW = Date.parse('2026-12-06T10:00:00.000Z');
const OFFICER = 'acct-lee';
const EXT = 'ext:01JEXT00000000000000000001';

const form = (over: Record<string, string> = {}) => ({
  matterId: M,
  name: ' Alex   Morgan ',
  firm: 'Example Law LLP',
  role: 'Outside counsel',
  phone: '+44 20 7946 0000',
  toldBy: OFFICER,
  toldAt: '2026-12-06T09:30:00.000Z',
  reason: 'Advising on the disclosure obligations',
  ...over,
});

describe('adding someone outside Atlassian: the form', () => {
  it('accepts a complete form and tidies the name', () => {
    const r = checkOutside(form(), NOW, false);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.v.name).toBe('Alex Morgan');
  });
  it('needs a name, a reason and who told them', () => {
    expect(checkOutside(form({ name: 'A' }), NOW, false)).toEqual({ ok: false, message: 'Type the person’s full name.' });
    expect(checkOutside(form({ reason: '' }), NOW, false)).toEqual({ ok: false, message: 'Say why they were told.' });
    expect(checkOutside(form({ toldBy: '' }), NOW, false)).toEqual({ ok: false, message: 'Choose who told them.' });
  });
  it('rejects a phone with letters, and a time in the future on a real matter', () => {
    expect(checkOutside(form({ phone: 'call me' }), NOW, false).ok).toBe(false);
    expect(checkOutside(form({ toldAt: '2026-12-06T12:00:00.000Z' }), NOW, false)).toEqual({ ok: false, message: 'That time is in the future.' });
    expect(checkOutside(form({ toldAt: '2026-12-06T12:00:00.000Z' }), NOW, true).ok).toBe(true);
  });
  it('tells outside and simulated IDs apart from Atlassian accounts', () => {
    expect(isOutsideId(EXT)).toBe(true);
    expect(isAtlassianId(EXT)).toBe(false);
    expect(isAtlassianId('sim:ana')).toBe(false);
    expect(isAtlassianId('557058:00000000-0000-0000-0000-000000000001')).toBe(true);
  });
});

async function chainWithOutsider(acknowledged: boolean) {
  const store = new MemoryStore();
  let t = Date.parse('2026-12-06T12:00:00.000Z');
  const opts = { now: () => new Date((t += 1000)), sleep: async () => {} };
  const add = (o: Parameters<typeof input>[0]) => append(store, M, input(o), opts);
  await add({ type: 'ACCESS_FIRST', actor: OFFICER, subject: OFFICER, payload: { basis: 'flagged' }, occurred_at: '2026-12-06T09:00:00.000Z' });
  await add({ type: 'INTRODUCED', actor: OFFICER, subject: EXT, item_id: null, time_basis: 'declared', payload: { via: 'outside', name: 'Alex Morgan', firm: 'Example Law LLP' }, occurred_at: '2026-12-06T09:30:00.000Z' });
  await add({ type: 'ACCESS_FIRST', actor: OFFICER, subject: EXT, item_id: null, time_basis: 'declared', payload: { basis: 'told' }, occurred_at: '2026-12-06T09:30:00.000Z' });
  await add({ type: 'REASON_GIVEN', actor: OFFICER, subject: EXT, item_id: null, time_basis: 'declared', payload: { text: 'Advising on the disclosure obligations' }, occurred_at: '2026-12-06T09:31:00.000Z' });
  if (acknowledged) {
    await add({ type: 'ACKNOWLEDGED', actor: OFFICER, subject: EXT, item_id: null, time_basis: 'declared', payload: { surface: 'recorded-by-officer', text_version: null }, occurred_at: '2026-12-06T11:00:00.000Z' });
  }
  return store.rows.get(M) ?? [];
}

describe('someone outside Atlassian in the record', () => {
  it('is brought in by whoever told them, with access from that moment, pending until the acknowledgment is recorded', async () => {
    const p = rebuild(await chainWithOutsider(false));
    const m = p.members.get(EXT)!;
    expect(m.introduced_by).toBe(OFFICER);
    expect(m.notified_via).toBe('outside');
    expect(m.first_access_at).toBe('2026-12-06T09:30:00.000Z');
    expect(m.first_access_basis).toBe('told');
    expect(m.status).toBe('pending_ack');
    expect(p.edges.find((e) => e.to_account === EXT)?.reason).toBe('Advising on the disclosure obligations');
  });
  it('becomes Active when the officer records the written acknowledgment', async () => {
    expect(rebuild(await chainWithOutsider(true)).members.get(EXT)?.status).toBe('active');
  });
  it('is never proposed as having lost access: they could never open Jira', async () => {
    const members = [...rebuild(await chainWithOutsider(true)).members.values()];
    expect(lostAccess(members, new Set([OFFICER]))).toEqual([]);
  });
  it('reads plainly in the record', async () => {
    const names: Names = { person: (id) => (id === EXT ? 'Alex Morgan' : id === OFFICER ? 'Lee' : 'someone'), item: () => 'the item' };
    const lines = (await chainWithOutsider(true)).map((e) => describeEntry(e, names));
    expect(lines).toContain('Lee told Alex Morgan (Example Law LLP), outside Atlassian.');
    expect(lines).toContain('Alex Morgan had access from when they were told.');
    expect(lines).toContain('Lee recorded that Alex Morgan acknowledged in writing.');
  });
  it('says who recorded the reason when someone else told them', async () => {
    const names: Names = { person: (id) => ({ [OFFICER]: 'Lee', 'acct-ana': 'Ana', [EXT]: 'Alex Morgan' })[id ?? ''] ?? 'someone', item: () => '' };
    const e = (await chainWithOutsider(false))[3];
    const line = describeEntry({ ...e, actor: 'acct-ana', payload: { text: 'Forensic review', recorded_by: OFFICER } }, names);
    expect(line).toBe('Lee recorded why Ana told Alex Morgan: "Forensic review"');
  });
});

describe('someone outside Atlassian in the export', () => {
  it('fills their role, firm and work phone, and marks them as not an Atlassian account', async () => {
    const entries = await chainWithOutsider(true);
    const members = [...rebuild(entries).members.values()].map((m) =>
      m.account_id === EXT
        ? { ...m, display_name: 'Alex Morgan', job_function: 'Outside counsel, Example Law LLP', work_phone: '+44 20 7946 0000' }
        : { ...m, display_name: 'Lee Chen', job_function: null, work_phone: null },
    );
    const names = { [OFFICER]: 'Lee Chen', [EXT]: 'Alex Morgan' };
    const ext = members.find((m) => m.account_id === EXT)!;
    expect(reasonText(ext, names)).toBe(
      'Outside counsel, Example Law LLP. Brought in by Lee Chen, told outside Atlassian: Advising on the disclosure obligations. Access: from when they were told.',
    );
    const csv = buildInsiderListCsv({
      matter: { id: M, codename: 'Basalt', description: null, template: 'eu_uk_insider_list', status: 'open', identified_at: '2026-12-06T09:00:00.000Z', disclosed_at: null, disclosed_ref: null, seal_hash: null, sealed_at: null, is_demo: false, anchor: null },
      company: { name: 'Example Holdings plc', address: '1 Example Street' },
      items: [],
      members,
      names,
      entries,
      evidence: [],
      generatedAt: '2026-12-06T12:00:00.000Z',
      appVersion: 'test',
      limitation: 'Records access in Atlassian only.',
    });
    const row = csv.split('\r\n').find((l) => l.startsWith('Alex'))!;
    expect(row).toContain('Morgan');
    expect(row).toContain('+44 20 7946 0000');
    expect(row).toContain('"2026-12-06, 09:30"');
    expect(row).toContain('outside Atlassian');
  });
});
