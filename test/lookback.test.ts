// Trade look-back: parsing pasted trades and answering each from the record.
import { describe, expect, it } from 'vitest';
import { append } from '../src/ledger/append';
import { rebuild } from '../src/ledger/projection';
import { exampleTrades, lookBack, parseTrades } from '../src/queries/lookback';
import { input, MemoryStore } from './ledger/helpers';

const M = '01JMATTERLOOKBACK000000000';

describe('trade look-back', () => {
  it('reads names and UTC times in the usual separators, and says what it could not read', () => {
    const { trades, errors } = parseTrades('Lee Park, 2026-12-06 10:30\nKai Moreno\t2026-12-06T09:00:15Z\nAna; 2026-12-06 08:00 UTC\n\nno time here\n, 2026-12-06 10:00');
    expect(trades).toEqual([
      { line: 1, who: 'Lee Park', at: '2026-12-06T10:30:00.000Z' },
      { line: 2, who: 'Kai Moreno', at: '2026-12-06T09:00:15.000Z' },
      { line: 3, who: 'Ana', at: '2026-12-06T08:00:00.000Z' },
    ]);
    expect(errors.map((e) => e.line)).toEqual([5, 6]);
  });

  it('answers each trade from the record and cites its rows', async () => {
    const store = new MemoryStore();
    let t = Date.UTC(2026, 11, 6, 9, 0, 0);
    const opts = { now: () => new Date((t += 1000)), sleep: async () => {} };
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 6, h, m)).toISOString();
    await append(store, M, input({ type: 'INTRODUCED', actor: 'ana', subject: 'lee', occurred_at: at(9, 5), payload: { via: 'mention' } }), opts);
    await append(store, M, input({ type: 'ACCESS_FIRST', actor: 'lee', subject: 'lee', occurred_at: at(9, 12) }), opts);
    await append(store, M, input({ type: 'INTRODUCED', actor: 'ana', subject: 'sam', occurred_at: at(9, 20), payload: { via: 'mention' } }), opts);
    await append(store, M, input({ type: 'ACCESS_FIRST', actor: 'kai', subject: 'kai', occurred_at: at(11, 0) }), opts);
    await append(store, M, input({ type: 'ACCESS_FIRST', actor: 'jo', subject: 'jo', occurred_at: at(8, 0) }), opts);
    await append(store, M, input({ type: 'ACCESS_CEASED', actor: 'o', subject: 'jo', occurred_at: at(9, 30), payload: { basis: 'manual' } }), opts);
    const chain = store.rows.get(M)!;
    const members = [...rebuild(chain).members.values()];
    const names = new Map([['lee', 'Lee Park'], ['sam', 'Sam Ito'], ['kai', 'Kai Moreno (simulated)'], ['jo', 'Jo Harlow']]);
    const { trades } = parseTrades(['lee park, 2026-12-06 10:30', 'Sam Ito, 2026-12-06 10:00', 'Kai Moreno, 2026-12-06 10:00', 'Jo Harlow, 2026-12-06 10:00', 'Nobody Here, 2026-12-06 10:00'].join('\n'));
    const r = lookBack(chain, members, names, trades);
    expect(r.map((x) => x.verdict)).toEqual(['had-access', 'told-not-opened', 'after-trade', 'ended-before', 'no-record']);
    expect(r[0].text).toBe('Had recorded access before the trade: from 2026-12-06 09:12 UTC.');
    expect(r[0].rows).toEqual([1, 2]);
    expect(r[1].rows).toEqual([3]);
    expect(r[2].person).toBe('Kai Moreno (simulated)');
    expect(r.every((x) => !/knew/i.test(x.text))).toBe(true);
  });

  it('asks for a check by hand when two people share the name', async () => {
    const store = new MemoryStore();
    await append(store, M, input({ subject: 'a' }), { sleep: async () => {} });
    await append(store, M, input({ subject: 'b' }), { sleep: async () => {} });
    const chain = store.rows.get(M)!;
    const r = lookBack(chain, [...rebuild(chain).members.values()], new Map([['a', 'Lee Park'], ['b', 'Lee Park']]), parseTrades('Lee Park, 2026-12-06 10:30').trades);
    expect(r[0].verdict).toBe('ambiguous');
  });
});

describe('the example trades', () => {
  it('come from the matter itself: one after the first open, one before a later open', () => {
    const row = (id: string, name: string, at: string | null) => ({ account_id: id, display_name: name, first_access_at: at }) as never;
    const rows = [row('me', 'You', '2027-01-10T09:00:00.000Z'), row('lee', 'Lee Park (simulated)', '2027-01-10T09:12:00.000Z'), row('kai', 'Kai Moreno (simulated)', '2027-01-10T10:40:00.000Z'), row('told', 'Told Only', null)];
    expect(exampleTrades(rows, 'me')).toBe('Lee Park, 2027-01-10 09:22\nKai Moreno, 2027-01-10 10:25');
    expect(exampleTrades([row('me', 'You', '2027-01-10T09:00:00.000Z')], 'me')).toBe('');
  });
});
