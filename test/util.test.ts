import { describe, expect, it } from 'vitest';
import { isDuplicateKey, rowToEntry } from '../src/db/ledgerStore';
import { ulid } from '../src/util/ids';

describe('ulid', () => {
  it('is 26 Crockford characters and sorts by time', () => {
    const a = ulid(1_700_000_000_000);
    const b = ulid(1_700_000_000_001);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a.slice(0, 10) < b.slice(0, 10)).toBe(true);
  });
});

describe('SQL store helpers', () => {
  it('recognises duplicate-key errors in the shapes Forge SQL may use', () => {
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: "Duplicate entry 'x-1' for key 'PRIMARY'" })).toBe(true);
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: 'error', debug: { code: 'ER_DUP_ENTRY', errno: 1062 } })).toBe(true);
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: 'error', context: { debug: { errno: 1062 } } })).toBe(true);
    expect(isDuplicateKey({ code: 'QUERY_TIMED_OUT', message: 'timeout' })).toBe(false);
    expect(isDuplicateKey(null)).toBe(false);
  });
  it('turns a row back into an entry exactly', () => {
    const e = rowToEntry({
      matter_id: 'M', seq: '3', id: 'I', type: 'NOTE', occurred_at: '2026-11-17T06:40:57.189Z',
      recorded_at: '2026-11-17T06:40:57.200Z', time_basis: 'action', actor: null, subject: null, item_id: null,
      payload: '{"i":1}', source: 'lab-s4', simulated: '0', prev_hash: 'p', hash: 'h',
    });
    expect(e).toMatchObject({ seq: 3, payload: { i: 1 }, simulated: false });
  });
});

import { retryDelayMs, withRetry } from '../src/platform/retry';

describe('rate-limit retry', () => {
  it('honours Retry-After, capped', () => {
    expect(retryDelayMs(1, '2')).toBe(2000);
    expect(retryDelayMs(1, '120')).toBe(8000);
  });
  it('backs off exponentially without Retry-After', () => {
    expect(retryDelayMs(1, null, () => 0)).toBe(500);
    expect(retryDelayMs(3, null, () => 0)).toBe(2000);
  });
  it('retries a 429 and returns the first success; gives up after three retries', async () => {
    const res = (status: number) => ({ status, headers: { get: () => null } });
    const seq = [429, 429, 200];
    const r = await withRetry(async () => res(seq.shift()!), async () => {});
    expect(r.status).toBe(200);
    let calls = 0;
    const r2 = await withRetry(async () => (calls++, res(429)), async () => {});
    expect(r2.status).toBe(429);
    expect(calls).toBe(4);
  });
});
