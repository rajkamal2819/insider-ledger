import { describe, expect, it } from 'vitest';
import { backfillCandidates } from '../src/capture/backfill';
import { dedupeKey } from '../src/capture/observe';
import { claimDecision } from '../src/db/repo';
import { normaliseCodename } from '../src/matter/flag';
import { noticeFor } from '../src/notice/text';
import type { JiraIssue } from '../src/platform/jira';

const issue: JiraIssue = {
  id: '10000',
  key: 'INC-1',
  fields: {
    created: '2026-11-17T06:00:00.000+0000',
    reporter: { accountId: 'rep', accountType: 'atlassian' },
    assignee: { accountId: 'nina', accountType: 'atlassian' },
  },
};

describe('backfill candidates', () => {
  it('takes each person at their earliest action, skips apps and excluded accounts', () => {
    const c = backfillCandidates(
      issue,
      [
        { id: 'c1', author: { accountId: 'sam', accountType: 'atlassian' }, created: '2026-11-17T06:10:00.000+0000' },
        { id: 'c2', author: { accountId: 'sam', accountType: 'atlassian' }, created: '2026-11-17T06:05:00.000+0000' },
        { id: 'c3', author: { accountId: 'bot', accountType: 'app' }, created: '2026-11-17T06:01:00.000+0000' },
      ],
      [{ id: 'h1', author: { accountId: 'mira', accountType: 'atlassian' }, created: '2026-11-17T06:03:00.000+0000', items: [{ field: 'assignee' }] }],
      ['mira'],
    );
    expect(c.map((x) => [x.accountId, x.basis, x.at])).toEqual([
      ['rep', 'reporter', '2026-11-17T06:00:00.000Z'],
      ['nina', 'assignee', '2026-11-17T06:03:00.000Z'],
      ['sam', 'commenter', '2026-11-17T06:05:00.000Z'],
    ]);
  });
  it('uses the creation time for an assignee with no changelog', () => {
    const c = backfillCandidates(issue, [], [], ['rep']);
    expect(c).toEqual([{ accountId: 'nina', basis: 'assignee', at: '2026-11-17T06:00:00.000Z', sourceId: 'issue:10000' }]);
  });
});

describe('first-access guard decisions', () => {
  const t = Date.parse('2026-11-17T08:00:00.000Z');
  it('is done once an entry exists', () => expect(claimDecision({ entry_seq: 4, claimed_at: '2026-11-17T07:00:00.000Z' }, t)).toBe('done'));
  it('waits for a fresh claim', () => expect(claimDecision({ entry_seq: null, claimed_at: '2026-11-17T07:59:50.000Z' }, t)).toBe('busy'));
  it('takes over a stale claim', () => expect(claimDecision({ entry_seq: null, claimed_at: '2026-11-17T07:59:00.000Z' }, t)).toBe('take-over'));
});

describe('small rules', () => {
  it('normalises codenames and rejects bad ones', () => {
    expect(normaliseCodename('  falcon  ')).toBe('Falcon');
    expect(normaliseCodename('x')).toBeNull();
    expect(normaliseCodename('drop table;')).toBeNull();
  });
  it('gives one notice version per wording, whatever the codename', () => {
    expect(noticeFor('Falcon').version).toBe(noticeFor('Heron').version);
    expect(noticeFor('Falcon').title).toContain('Falcon');
    expect(noticeFor('Falcon').title).not.toMatch(/you now have access/i);
  });
  it('dedupes views to the second, per path', () => {
    const o = { product: 'jira' as const, externalId: '1', accountId: 'a', source: 'beacon' as const, occurredAt: '2026-11-17T08:00:00.123Z' };
    expect(dedupeKey(o, 'I')).toBe(dedupeKey({ ...o, occurredAt: '2026-11-17T08:00:00.999Z' }, 'I'));
    expect(dedupeKey(o, 'I')).not.toBe(dedupeKey({ ...o, source: 'event' }, 'I'));
  });
});

import { introductionsFromEvent } from '../src/attribution/introductions';

describe('introductions from Jira events', () => {
  const issue = { id: '10000', key: 'INC-1', fields: {} };
  it('reads a comment mention with its actor and comment id', () => {
    const r = introductionsFromEvent({
      eventType: 'avi:jira:mentioned:comment', issue, atlassianId: 'nina', mentionedAccountIds: ['sam', 'nina'],
      comment: { id: '10042' }, timestamp: '1794897657189',
    });
    expect(r).toEqual([{ issueId: '10000', issueKey: 'INC-1', from: 'nina', to: 'sam', via: 'comment-mention', sourceId: 'comment:10042', occurredAt: '2026-11-17T06:40:57.189Z' }]);
  });
  it('reads an assignment from the changelog', () => {
    const r = introductionsFromEvent({
      eventType: 'avi:jira:assigned:issue', issue, atlassianId: 'dev',
      changelog: { items: [{ field: 'assignee', to: 'nina', from: null }] },
    });
    expect(r.map((x) => [x.from, x.to, x.via])).toEqual([['dev', 'nina', 'assign']]);
  });
  it('ignores unassignment and unrelated events', () => {
    expect(introductionsFromEvent({ eventType: 'avi:jira:assigned:issue', issue, changelog: { items: [{ field: 'assignee', to: null }] } })).toEqual([]);
    expect(introductionsFromEvent({ eventType: 'avi:jira:viewed:issue', issue })).toEqual([]);
  });
});

import { linkedIssueKeys, pageIdFrom } from '../src/platform/confluence';

describe('Confluence helpers', () => {
  it('finds linked Jira issue keys in page storage', () => {
    const body = '<p><a href="https://x.atlassian.net/browse/INC-1">INC-1</a></p><ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">ENG-12</ac:parameter></ac:structured-macro>';
    expect(linkedIssueKeys(body).sort()).toEqual(['ENG-12', 'INC-1']);
  });
  it('reads a page id from a URL or a number, not from an issue key', () => {
    expect(pageIdFrom('https://x.atlassian.net/wiki/spaces/IS/pages/425986/Title')).toBe('425986');
    expect(pageIdFrom('425986')).toBe('425986');
    expect(pageIdFrom('INC-1')).toBeNull();
  });
});

import { isAdminGroupSet } from '../src/platform/jira';

describe('admin groups', () => {
  it('recognises site and Jira admin groups only', () => {
    expect(isAdminGroupSet(['jira-users-example-site', 'jira-admins-example-site'])).toBe(true);
    expect(isAdminGroupSet(['site-admins'])).toBe(true);
    expect(isAdminGroupSet(['jira-users-example-site', 'confluence-users-example-site'])).toBe(false);
  });
});

describe('assignee backfill time', () => {
  it('uses the change that made this person the assignee, not an earlier one for someone else', () => {
    const issue = { id: '10000', key: 'INC-1', fields: { created: '2026-11-17T06:00:00.000+0000', reporter: null, assignee: { accountId: 'nina', accountType: 'atlassian' } } };
    const log = [
      { id: 'h1', author: { accountId: 'app', accountType: 'app' }, created: '2026-11-17T09:00:00.000+0000', items: [{ field: 'assignee', to: 'sam' }] },
      { id: 'h2', author: { accountId: 'app', accountType: 'app' }, created: '2026-11-17T11:00:00.000+0000', items: [{ field: 'assignee', to: 'nina' }] },
    ];
    const c = backfillCandidates(issue as never, [], log as never, []);
    expect(c.find((x) => x.accountId === 'nina')).toMatchObject({ basis: 'assignee', at: '2026-11-17T11:00:00.000Z', sourceId: 'changelog:h2' });
  });
});
