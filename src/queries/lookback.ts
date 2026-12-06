// Trade look-back (F8): a surveillance alert names people and the times they traded. For each trade the record
// answers whether that person had recorded access to the matter before it, citing the entries it used. Pure, and
// nothing pasted is stored. "Had recorded access" means the app saw them open the work or found them in its history;
// it never says what anyone knew.

import type { Membership } from '../ledger/projection';
import type { Entry } from '../ledger/types';

export interface Trade {
  line: number;
  who: string;
  at: string;
}

export interface TradeError {
  line: number;
  raw: string;
  message: string;
}

export type Verdict = 'had-access' | 'told-not-opened' | 'after-trade' | 'ended-before' | 'no-record' | 'ambiguous';

export interface LookbackRow {
  line: number;
  who: string;
  at: string;
  person: string | null;
  verdict: Verdict;
  text: string;
  rows: number[];
}

export const MAX_TRADES = 200;

const TIME = /(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:Z|UTC)?\s*$/i;

/** Pure: one trade per line, "name, 2026-12-06 10:30" (comma, tab or semicolon; times in UTC). */
export function parseTrades(text: string): { trades: Trade[]; errors: TradeError[] } {
  const trades: Trade[] = [];
  const errors: TradeError[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    if (!s || trades.length >= MAX_TRADES) return;
    const m = TIME.exec(s);
    if (!m) return void errors.push({ line, raw: s, message: 'No time found. Write it as 2026-12-06 10:30 (UTC).' });
    const who = s.slice(0, m.index).replace(/[,;\t]+\s*$/, '').trim();
    if (who.length < 2) return void errors.push({ line, raw: s, message: 'No name before the time.' });
    const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4] ?? '00'}.000Z`;
    if (Number.isNaN(Date.parse(iso))) return void errors.push({ line, raw: s, message: 'That date does not exist.' });
    trades.push({ line, who, at: new Date(iso).toISOString() });
  });
  return { trades, errors };
}

const norm = (s: string) => s.toLowerCase().replace(/\(simulated\)/g, '').replace(/\s+/g, ' ').trim();
const hm = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

function firstSeq(chain: Entry[], subject: string, types: string[]): number | null {
  const e = chain.find((x) => x.subject === subject && types.includes(x.type));
  return e ? e.seq : null;
}

/** Pure: the answer for each trade, from the matter's chain and its members. */
export function lookBack(chain: Entry[], members: Membership[], names: Map<string, string>, trades: Trade[]): LookbackRow[] {
  const byName = new Map<string, Membership[]>();
  for (const m of members) {
    const key = norm(names.get(m.account_id) ?? m.account_id);
    byName.set(key, [...(byName.get(key) ?? []), m]);
  }
  return trades.map((t) => {
    const base = { line: t.line, who: t.who, at: t.at };
    const found = byName.get(norm(t.who)) ?? [];
    if (found.length > 1) {
      return { ...base, person: null, verdict: 'ambiguous' as const, text: `${found.length} people on this matter have this name; check each on the Register.`, rows: [] };
    }
    const m = found[0];
    if (!m) return { ...base, person: null, verdict: 'no-record' as const, text: 'No record of this person on this matter.', rows: [] };
    const person = names.get(m.account_id) ?? m.account_id;
    const accessSeq = firstSeq(chain, m.account_id, ['ACCESS_FIRST', 'ACCESS_BACKFILLED']);
    const toldSeq = firstSeq(chain, m.account_id, ['INTRODUCED']);
    const endSeq = firstSeq(chain, m.account_id, ['ACCESS_CEASED']);
    const cite = (...xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
    if (m.first_access_at && m.first_access_at < t.at) {
      if (m.ended_at && m.ended_at <= t.at) {
        return { ...base, person, verdict: 'ended-before' as const, text: `Had recorded access from ${hm(m.first_access_at)}, which ended ${hm(m.ended_at)}, before the trade.`, rows: cite(accessSeq, endSeq) };
      }
      return { ...base, person, verdict: 'had-access' as const, text: `Had recorded access before the trade: from ${hm(m.first_access_at)}.`, rows: cite(toldSeq, accessSeq) };
    }
    if (m.notified_at && m.notified_at < t.at) {
      return { ...base, person, verdict: 'told-not-opened' as const, text: `Was told before the trade (${hm(m.notified_at)}), with no recorded open before it.`, rows: cite(toldSeq) };
    }
    const start = m.first_access_at ?? m.notified_at;
    if (start) return { ...base, person, verdict: 'after-trade' as const, text: `Recorded access began after the trade: ${hm(start)}.`, rows: cite(accessSeq ?? toldSeq) };
    return { ...base, person, verdict: 'no-record' as const, text: 'On the list, with no recorded access time.', rows: [] };
  });
}

/** Pure: two example trades from the matter itself: one after someone's first open, one before another's. */
export function exampleTrades(rows: { account_id: string; display_name: string; first_access_at: string | null }[], me?: string): string {
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const plainName = (r: { display_name: string }) => r.display_name.replace(/\s*\(simulated\)\s*$/, '');
  const opened = rows.filter((r) => r.first_access_at && r.account_id !== me).sort((a, b) => (a.first_access_at! < b.first_access_at! ? -1 : 1));
  if (!opened.length) return '';
  const first = opened[0];
  const later = opened[opened.length - 1];
  const lines = [`${plainName(first)}, ${fmt(Date.parse(first.first_access_at!) + 10 * 60_000)}`];
  if (later !== first) lines.push(`${plainName(later)}, ${fmt(Date.parse(later.first_access_at!) - 15 * 60_000)}`);
  return lines.join('\n');
}
