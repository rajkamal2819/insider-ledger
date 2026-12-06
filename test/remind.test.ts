// Reminders: who can be reminded, how often, and what the email says.
import { describe, expect, it } from 'vitest';
import { lastReminders, reminderEmail, reminderTargets, REMIND_GAP_MS } from '../src/matter/remind';
import { noticeFor } from '../src/notice/text';
import type { Membership } from '../src/ledger/projection';
import type { Entry } from '../src/ledger/types';

function member(id: string, o: Partial<Membership> = {}): Membership {
  return {
    matter_id: 'm', account_id: id, status: 'pending_ack', notified_at: '2026-12-06T08:00:00.000Z', notified_via: 'mention', introduced_by: 'x',
    first_access_at: '2026-12-06T09:00:00.000Z', first_access_item_id: 'i1', first_access_basis: 'opened', access_sources: null,
    reason: null, reason_by: null, reason_at: null, ack_at: null, ack_text_version: null, ended_at: null, ended_basis: null,
    ended_confirmed_by: null, unexplained: false, unexplained_outcome: null, agent_checkins: 0, simulated: false, last_seq: 1, ...o,
  };
}
const NOW = Date.parse('2026-12-06T12:00:00.000Z');

describe('reminders', () => {
  it('goes only to real people still on the list who have not acknowledged, never to the officer', () => {
    const members = [
      member('pending'),
      member('told', { first_access_at: null, status: 'notified' }),
      member('done', { ack_at: '2026-12-06T09:01:00.000Z', status: 'active' }),
      member('ended', { status: 'ended' }),
      member('officer'),
      member('sim:kai', { simulated: true }),
      member('ext:01JEXT0000000000000000000A'),
    ];
    const r = reminderTargets(members, new Map(), 'officer', NOW);
    expect(r.due.map((d) => [d.accountId, d.why])).toEqual([
      ['pending', 'not-acknowledged'],
      ['told', 'not-opened'],
    ]);
    expect(r.skipped).toBe(2);
  });
  it('waits a day before reminding the same person again', () => {
    const recent = new Map([['pending', new Date(NOW - REMIND_GAP_MS + 60_000).toISOString()]]);
    const old = new Map([['pending', new Date(NOW - REMIND_GAP_MS - 60_000).toISOString()]]);
    expect(reminderTargets([member('pending')], recent, 'o', NOW).waiting.map((w) => w.accountId)).toEqual(['pending']);
    expect(reminderTargets([member('pending')], old, 'o', NOW).due.map((w) => w.accountId)).toEqual(['pending']);
  });
  it('reads the last reminder per person from the record', () => {
    const e = (subject: string, at: string) => ({ type: 'REMINDER_SENT', subject, occurred_at: at }) as Entry;
    expect([...lastReminders([e('a', '2026-12-05T10:00:00.000Z'), e('a', '2026-12-06T10:00:00.000Z')]).entries()]).toEqual([['a', '2026-12-06T10:00:00.000Z']]);
  });
  it('the email names the codename and issue key, not what the matter is about', () => {
    const m = reminderEmail('Falcon', 'INC-14');
    expect(m.subject).toBe('Insider Ledger · Falcon: please acknowledge your insider notice');
    expect(m.text).toContain('open INC-14, or open Insider Ledger from the Apps menu');
    expect(m.html.startsWith('<p>')).toBe(true);
  });
  it('the notice shown on the app page has its own wording and version', () => {
    const opened = noticeFor('Falcon');
    const listed = noticeFor('Falcon', 'listed');
    expect(listed.intro).toContain('put you on the insider list');
    expect(listed.version).not.toBe(opened.version);
    expect(listed.duties).toEqual(opened.duties);
  });
});
