import { describe, expect, it } from 'vitest';
import { CAST, EXPOSURE_EXTRA, MOMENTS, REPLAY_SECONDS, SCRIPT, castName, scenarioTime } from '../src/demo/script';
import { simulatedExposure } from '../src/exposure/measure';
import { rebuild } from '../src/ledger/projection';
import type { Entry, EntryType, JsonObject } from '../src/ledger/types';
import { originOf, type Origin } from '../src/queries/spread';
import { unexplainedCards } from '../src/queries/unexplained';

const M = '01JMATTERDEMO0000000000000';
const FLAG = '2026-11-29T09:52:00.000Z';
const YOU = 'acct-you';

/** The scenario as the ledger would hold it: the same rules as applyStep, without SQL (first access and acknowledgment once each). */
function replay() {
  const entries: Entry[] = [];
  const add = (type: EntryType, at: string, actor: string | null, subject: string | null, payload: JsonObject) =>
    entries.push({
      matter_id: M,
      seq: entries.length + 1,
      id: `e${entries.length + 1}`,
      type,
      occurred_at: at,
      recorded_at: at,
      time_basis: 'scenario',
      actor,
      subject,
      item_id: 'item-root',
      payload,
      source: 'scenario',
      simulated: subject?.startsWith('sim:') ?? false,
      prev_hash: '',
      hash: '',
    });
  const first = new Set<string>();
  const acked = new Set<string>();
  const opens = new Map<string, string[]>();
  const lost = new Set<string>();
  add('ACCESS_FIRST', FLAG, YOU, YOU, { basis: 'flagged' });
  first.add(YOU);
  for (const s of SCRIPT) {
    const at = scenarioTime(FLAG, s.at);
    if (s.kind === 'backfill' && !first.has(s.who)) {
      first.add(s.who);
      add('ACCESS_BACKFILLED', at, null, s.who, { basis: s.basis });
    } else if (s.kind === 'introduce') add('INTRODUCED', at, s.by, s.who, { via: s.via });
    else if (s.kind === 'reason') add('REASON_GIVEN', at, s.by, s.who, { text: s.text });
    else if (s.kind === 'open' || s.kind === 'reopen') {
      opens.set(s.who, [...(opens.get(s.who) ?? []), at]);
      if (s.kind === 'open' && !first.has(s.who)) {
        first.add(s.who);
        add('ACCESS_FIRST', at, s.who, s.who, { basis: 'opened' });
      }
    } else if (s.kind === 'ack' && !acked.has(s.who)) {
      acked.add(s.who);
      add('ACKNOWLEDGED', at, s.who, s.who, { text_version: 'v1' });
    } else if (s.kind === 'checkin') add('AGENT_CHECKIN', at, s.who, s.who, { tool: 'check-access' });
    else if (s.kind === 'lose') lost.add(s.who);
  }
  return { projection: rebuild(entries), opens, lost };
}

describe('demo scenario (F10)', () => {
  const { projection, opens, lost } = replay();
  const members = [...projection.members.values()];
  const rows = members.map((m) => ({ ...m, display_name: m.account_id === YOU ? 'You' : castName(m.account_id) }));
  const count = <T extends string>(xs: T[]) => xs.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {} as Record<T, number>);

  it('puts every cast member on the list, with every status', () => {
    expect(members).toHaveLength(CAST.length + 1);
    // The flagger stays Pending until they open the incident and acknowledge, as the guide asks them to.
    const sim = members.filter((m) => m.account_id !== YOU);
    expect(count(sim.map((m) => m.status))).toEqual({ active: 13, pending_ack: 4, notified: 3 });
    expect(members.filter((m) => m.status === 'notified').map((m) => m.account_id).sort()).toEqual(['sim:david', 'sim:grace', 'sim:noah']);
  });

  it('shows every way onto the list', () => {
    expect(count(rows.map((r) => originOf(r)))).toEqual({ flagged: 1, 'before-the-flag': 3, 'brought-in': 12, 'self-discovered': 2, 'notified-only': 3 } satisfies Record<Origin, number>);
    const vias = new Set(projection.edges.map((e) => e.via));
    expect([...vias].sort()).toEqual(['assign', 'comment-mention', 'manual', 'mention']);
    // A reason is given for every introduction.
    expect(members.filter((m) => m.introduced_by && !m.reason)).toHaveLength(0);
  });

  it('raises two questions: one plain, one stronger', () => {
    const cards = unexplainedCards(rows, opens, (iso) => iso.slice(11, 16));
    expect(cards.map((c) => [c.account_id, c.strong, c.burst])).toEqual([
      ['sim:kai', false, 1],
      ['sim:omar', true, 4],
    ]);
  });

  it('records agent check-ins apart from access, and one lost access', () => {
    expect(members.filter((m) => m.agent_checkins > 0).map((m) => m.account_id).sort()).toEqual(['sim:ben', 'sim:marcus']);
    expect([...lost]).toEqual(['sim:ravi']);
  });

  it('adds the scenario share to exposure only once the cast has played', () => {
    const sim = simulatedExposure(members, lost)!;
    const extra = EXPOSURE_EXTRA.reduce((a, g) => a + g.count, 0);
    // 17 cast members opened something; the contractor lost access.
    expect(sim).toEqual({ couldOpen: 16 + extra, unrecorded: extra, groups: EXPOSURE_EXTRA });
    expect(simulatedExposure(members.filter((m) => !m.account_id.startsWith('sim:')), new Set())).toBeNull();
  });

  it('replays in about a minute and keeps scenario time in order within the script', () => {
    expect(REPLAY_SECONDS).toBeLessThanOrEqual(75);
    const t = MOMENTS.map((m) => Math.min(...m.map((s) => s.at)));
    expect([...t].sort((a, b) => a - b)).toEqual(t);
  });
});
