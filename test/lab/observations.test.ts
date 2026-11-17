import { describe, expect, it } from 'vitest';
import { delayBetween, labKey } from '../../src/lab/log';
import { fromBeacon, fromViewEvent } from '../../src/lab/observations';

const RECEIVED = '2026-11-17T09:00:05.000Z';

describe('view events', () => {
  it('reads a Jira viewed-issue event (shape from the official docs)', () => {
    const r = fromViewEvent(
      {
        eventType: 'avi:jira:viewed:issue',
        issue: { id: '10073', key: 'SP-10', fields: {} },
        atlassianId: 'acct-1',
        user: { accountId: 'acct-1', accountType: 'atlassian' },
      },
      { cloudId: 'c', moduleKey: 'on-view' },
      RECEIVED,
    );
    expect(r).toMatchObject({ kind: 'event', product: 'jira', itemId: '10073', itemKey: 'SP-10', accountId: 'acct-1' });
    expect(r.shape).toContain('event[atlassianId,eventType,issue,user]');
  });

  it('reads a Confluence viewed-page event and its own timestamp', () => {
    const r = fromViewEvent(
      {
        eventType: 'avi:confluence:viewed:page',
        atlassianId: 'acct-2',
        eventCreatedDate: '2026-11-17T09:00:02.000Z',
        content: { id: '458754', title: 'Customer notice' },
      },
      {},
      RECEIVED,
    );
    expect(r).toMatchObject({ product: 'confluence', itemId: '458754', accountId: 'acct-2', delayMs: 3000 });
  });

  it('reads a numeric timestamp in seconds or milliseconds', () => {
    const ms = Date.parse('2026-11-17T09:00:01.000Z');
    expect(fromViewEvent({ eventType: 'avi:jira:viewed:issue', timestamp: ms }, {}, RECEIVED).delayMs).toBe(4000);
    expect(fromViewEvent({ eventType: 'avi:jira:viewed:issue', timestamp: ms / 1000 }, {}, RECEIVED).delayMs).toBe(4000);
    expect(fromViewEvent({ eventType: 'avi:jira:viewed:issue', timestamp: String(ms) }, {}, RECEIVED).delayMs).toBe(4000);
  });

  it('does not fail on an unexpected payload', () => {
    expect(fromViewEvent(null, null, RECEIVED)).toMatchObject({ name: 'unknown-event', itemId: null, delayMs: null });
  });
});

describe('beacon', () => {
  it('takes identity and item from the resolver context', () => {
    const r = fromBeacon(
      { accountId: 'acct-3', extension: { type: 'jira:issueViewBackgroundScript', issue: { id: '1', key: 'FAL-1' } } },
      RECEIVED,
    );
    expect(r).toMatchObject({ kind: 'beacon', product: 'jira', itemId: '1', itemKey: 'FAL-1', accountId: 'acct-3' });
  });
  it('handles a Confluence page context', () => {
    const r = fromBeacon({ accountId: 'a', extension: { type: 'confluence:backgroundScript', content: { id: '9' } } }, RECEIVED);
    expect(r).toMatchObject({ product: 'confluence', itemId: '9' });
  });
});

describe('log helpers', () => {
  it('orders keys newest first', () => {
    expect(labKey(2_000, () => 0) < labKey(1_000, () => 0)).toBe(true);
  });
  it('computes delay only when both times are known', () => {
    expect(delayBetween('2026-11-17T09:00:00.000Z', RECEIVED)).toBe(5000);
    expect(delayBetween(null, RECEIVED)).toBeNull();
  });
});
