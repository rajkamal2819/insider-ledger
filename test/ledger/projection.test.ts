import { describe, expect, it } from 'vitest';
import { applyEntry, emptyProjection, hadAccessBefore, rebuild } from '../../src/ledger/projection';
import type { Entry, EntryType, JsonObject } from '../../src/ledger/types';

const M = 'MATTER';
let seq = 0;
function e(type: EntryType, actor: string | null, subject: string | null, at: string, payload: JsonObject = {}, simulated = false): Entry {
  seq++;
  return {
    matter_id: M, seq, id: `E${seq}`, type, occurred_at: `2026-11-17T${at}:00.000Z`, recorded_at: `2026-11-17T${at}:01.000Z`,
    time_basis: 'action', actor, subject, item_id: 'ITEM-1', payload, source: 'test', simulated, prev_hash: 'p', hash: 'h',
  };
}

function story(): Entry[] {
  seq = 0;
  return [
    e('MATTER_OPENED', 'mira', null, '14:02', { codename: 'Falcon' }),
    e('ACCESS_FIRST', 'mira', 'mira', '14:02', { basis: 'flagged' }),
    e('INTRODUCED', 'dev', 'nina', '14:05', { via: 'assign' }),
    e('ACCESS_FIRST', 'nina', 'nina', '14:07', { basis: 'opened', sources: ['beacon', 'event'] }),
    e('ACKNOWLEDGED', 'nina', 'nina', '14:07', { text_version: 'v1' }),
    e('INTRODUCED', 'nina', 'sam', '14:11', { via: 'comment-mention' }),
    e('REASON_GIVEN', 'nina', 'sam', '14:12', { text: 'Needs the auth logs' }),
    e('ACCESS_FIRST', 'sam', 'sam', '14:13', { basis: 'opened', sources: ['beacon'] }),
    e('ACCESS_FIRST', 'raj', 'raj', '14:20', { basis: 'opened', sources: ['beacon'] }),
    e('INTRODUCED', 'sam', 'raj', '14:25', { via: 'comment-mention' }),
    e('AGENT_CHECKIN', 'nina', 'nina', '14:30', { tool: 'check-access' }),
    e('ACCESS_CEASED', 'mira', 'nina', '16:45', { basis: 'disclosed', confirmed_by: 'mira' }),
  ];
}

describe('register projection', () => {
  const p = rebuild(story());
  const nina = p.members.get('nina')!;
  const sam = p.members.get('sam')!;
  const raj = p.members.get('raj')!;

  it('records who brought someone in, how, and why', () => {
    expect(sam).toMatchObject({ introduced_by: 'nina', notified_via: 'comment-mention', reason: 'Needs the auth logs', reason_by: 'nina' });
    expect(sam.notified_at).toBe('2026-11-17T14:11:00.000Z');
    expect(sam.first_access_at).toBe('2026-11-17T14:13:00.000Z');
  });

  it('moves a person through notified, pending acknowledgment, active and ended', () => {
    expect(sam.status).toBe('pending_ack');
    expect(nina).toMatchObject({ status: 'ended', ack_text_version: 'v1', ended_basis: 'disclosed', access_sources: 'beacon,event' });
    expect(p.members.get('mira')!.status).toBe('pending_ack');
  });

  it('keeps a self-discovered person unattributed even if introduced later', () => {
    expect(raj.introduced_by).toBeNull();
    expect(raj.notified_at).toBeNull();
    expect(p.edges.filter((x) => x.to_account === 'raj')).toHaveLength(1);
  });

  it('counts an agent check-in without treating it as access', () => {
    expect(nina.agent_checkins).toBe(1);
    expect(nina.first_access_at).toBe('2026-11-17T14:07:00.000Z');
  });

  it('puts the reason on the edge', () => {
    expect(p.edges.find((x) => x.to_account === 'sam')!.reason).toBe('Needs the auth logs');
  });

  it('gives the same result incrementally as in one rebuild, and ignores repeats', () => {
    const entries = story();
    let inc = emptyProjection();
    for (const x of entries) inc = applyEntry(inc, x);
    inc = applyEntry(inc, entries[3]);
    const full = rebuild(entries);
    expect([...inc.members.entries()]).toEqual([...full.members.entries()]);
    expect(inc.edges).toEqual(full.edges);
  });

  it('answers "had access before" strictly', () => {
    expect(hadAccessBefore(sam, '2026-11-17T14:13:00.000Z')).toBe(false);
    expect(hadAccessBefore(sam, '2026-11-17T14:13:00.001Z')).toBe(true);
    expect(hadAccessBefore(p.members.get('mira')!, '2026-11-17T14:02:00.000Z')).toBe(false);
  });

  it('marks simulated people', () => {
    seq = 0;
    const q = rebuild([e('ACCESS_FIRST', 'x', 'sim:jo', '15:00', { basis: 'opened' }, true)]);
    expect(q.members.get('sim:jo')!.simulated).toBe(true);
  });
});
