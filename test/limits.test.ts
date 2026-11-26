// P6-03 limits: a matter with 200 people (about 1,000 entries) must rebuild, verify and draw quickly, because the
// register is rebuilt from the chain on every read. Times are printed so they can be recorded in the plan.
import { describe, expect, it } from 'vitest';
import { append } from '../src/ledger/append';
import { rebuild } from '../src/ledger/projection';
import { verifyChain } from '../src/ledger/verify';
import { spreadTree } from '../src/queries/spread';
import { input, MemoryStore } from './ledger/helpers';

const M = 'm-limits';
const PEOPLE = 200;

async function bigChain() {
  const mem = new MemoryStore();
  const t = (min: number) => new Date(Date.UTC(2026, 10, 17, 8, 0) + min * 60_000).toISOString();
  const fast = { sleep: async () => {} };
  for (let i = 0; i < PEOPLE; i++) {
    const who = `p${i}`;
    const by = i === 0 ? null : `p${Math.floor((i - 1) / 3)}`;
    if (by) await append(mem, M, input({ type: 'INTRODUCED', actor: by, subject: who, item_id: 'i1', occurred_at: t(i * 2), payload: { via: 'mention' } }), fast);
    await append(mem, M, input({ type: 'ACCESS_FIRST', actor: who, subject: who, item_id: 'i1', occurred_at: t(i * 2 + 1), payload: { basis: 'opened' } }), fast);
    await append(mem, M, input({ type: 'ACKNOWLEDGED', actor: who, subject: who, item_id: 'i1', occurred_at: t(i * 2 + 1), payload: { notice_hash: 'h' } }), fast);
    if (by) await append(mem, M, input({ type: 'REASON_GIVEN', actor: by, subject: who, occurred_at: t(i * 2 + 1), payload: { text: 'needed for the fix' } }), fast);
    await append(mem, M, input({ type: 'ACCESS_CEASED', actor: 'officer', subject: who, occurred_at: t(1000), payload: { basis: 'announced' } }), fast);
  }
  return mem.rows.get(M) ?? [];
}

describe('limits: 200 people', () => {
  it('rebuilds, verifies and builds the spread tree well inside a resolver call', async () => {
    const chain = await bigChain();
    expect(chain.length).toBeGreaterThan(900);
    const t0 = performance.now();
    const p = rebuild(chain);
    const t1 = performance.now();
    const v = verifyChain(M, chain);
    const t2 = performance.now();
    const tree = spreadTree([...p.members.values()].map((m) => ({ ...m, display_name: m.account_id })));
    const t3 = performance.now();
    console.log(`limits: entries=${chain.length} rebuild=${(t1 - t0).toFixed(1)}ms verify=${(t2 - t1).toFixed(1)}ms spread=${(t3 - t2).toFixed(1)}ms`);
    expect(p.members.size).toBe(PEOPLE);
    expect(v.ok).toBe(true);
    expect(tree.length).toBe(PEOPLE);
    expect(t2 - t0).toBeLessThan(2000);
  });
});
