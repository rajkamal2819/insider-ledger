// Who can learn what through "Ask the ledger" and the demo checks. Storage and Jira are replaced by fakes.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { append } from '../src/ledger/append';
import type { Entry } from '../src/ledger/types';
import { input, MemoryStore } from './ledger/helpers';
import { personStatus, whoHadAccess } from '../src/ask/ledger';
import { isSeededIssue } from '../src/demo/run';

const chains = new Map<string, Entry[]>();
const officers = new Set<string>();
const kv = new Map<string, unknown>();

vi.mock('../src/db/repo', () => ({
  listMatters: async () => [
    { id: 'm-falcon', codename: 'Falcon', status: 'open', is_demo: 0 },
    { id: 'm-heron', codename: 'Heron', status: 'open', is_demo: 0 },
  ],
  getMatter: async (id: string) => ({ id }),
}));
vi.mock('../src/ledger/service', () => ({ store: { readChain: async (id: string) => chains.get(id) ?? [] } }));
vi.mock('../src/matter/register', () => ({ displayNames: async () => new Map([['sam', 'Sam'], ['nina', 'Nina']]) }));
vi.mock('../src/auth/guard', () => ({ resolveOfficer: async (id: string) => ({ officer: officers.has(id), bootstrapped: false }) }));
vi.mock('@forge/kvs', () => ({ kvs: { get: async (k: string) => kv.get(k), set: async (k: string, v: unknown) => void kv.set(k, v) } }));


async function chainFor(matterId: string, subject: string): Promise<Entry[]> {
  const mem = new MemoryStore();
  await append(mem, matterId, input({ type: 'ACCESS_FIRST', subject, actor: subject, item_id: 'i1', occurred_at: '2026-11-17T10:00:00.000Z' }));
  return mem.rows.get(matterId) ?? [];
}

beforeEach(async () => {
  chains.clear();
  officers.clear();
  kv.clear();
  chains.set('m-falcon', await chainFor('m-falcon', 'sam'));
  chains.set('m-heron', await chainFor('m-heron', 'nina'));
});

describe('ask the ledger: what a person who is not an officer can learn', () => {
  it('never lists the codenames of matters they are not on', async () => {
    const r = await personStatus('sam', 'nonexistent', 'me');
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('Heron');
  });

  it('gets the same answer for a matter they are not on as for one that does not exist', async () => {
    const real = await personStatus('sam', 'Heron', 'me');
    const fake = await personStatus('sam', 'Nothing', 'me');
    expect(real.message?.replace('Heron', 'X')).toBe(fake.message?.replace('Nothing', 'X'));
  });

  it('can ask about themselves, and finds their only matter without a codename', async () => {
    const r = await personStatus('sam', undefined, 'me');
    expect(r.ok).toBe(true);
    expect(r.matter).toBe('Falcon');
    expect(r.status).toBeDefined();
  });

  it('cannot ask about someone else', async () => {
    const r = await personStatus('sam', 'Falcon', 'Nina');
    expect(r.ok).toBe(false);
  });

  it('cannot ask who had access', async () => {
    const r = await whoHadAccess('sam', 'Falcon', '2026-11-18 10:00 UTC');
    expect(r.ok).toBe(false);
  });

  it('an officer can ask about anyone on any matter', async () => {
    officers.add('olivia');
    const r = await personStatus('olivia', 'Heron', 'Nina');
    expect(r.ok).toBe(true);
    expect(r.found).toBe(true);
  });
});

describe('demo status comes from the app, not from the issue', () => {
  it('only issues the seed created count as demo items', async () => {
    kv.set('demo-runs', {
      runs: [{ n: 1, projectKey: 'ENG', incident: { id: '10', key: 'ENG-4' }, subtask: null, linked: { id: '11', key: 'ENG-5' }, bug: { id: '12', key: 'ENG-6' }, createdAt: '' }],
    });
    expect(await isSeededIssue('ENG-4')).toBe(true);
    expect(await isSeededIssue(' eng-5 ')).toBe(true);
    expect(await isSeededIssue('12')).toBe(true);
    expect(await isSeededIssue('INC-1')).toBe(false);
  });
});

import { isLatestAlias } from '../src/ask/ledger';

describe('the latest matter alias', () => {
  it('reads "latest" and "the most recent matter" as the newest matter, and nothing else', () => {
    for (const s of ['latest', 'Latest', 'the most recent matter', 'most recent', 'newest matter', 'last']) expect(isLatestAlias(s)).toBe(true);
    for (const s of ['', 'Kestrel', 'latest news', 'Lastly']) expect(isLatestAlias(s)).toBe(false);
  });
});
