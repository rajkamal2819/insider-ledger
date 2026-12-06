// Projections: the register (one row per person per matter) and the spread edges, derived from the
// chain. The same reducer serves incremental updates and full rebuilds, so they cannot disagree.
// See workspace/plan/03_data_model.md sections 3.6, 3.7 and 5.2.

import type { Entry, JsonObject } from './types';

export type MemberStatus = 'notified' | 'pending_ack' | 'active' | 'ended';

export interface Membership {
  matter_id: string;
  account_id: string;
  status: MemberStatus;
  notified_at: string | null;
  notified_via: string | null;
  introduced_by: string | null;
  first_access_at: string | null;
  first_access_item_id: string | null;
  first_access_basis: string | null;
  access_sources: string | null;
  reason: string | null;
  reason_by: string | null;
  reason_at: string | null;
  ack_at: string | null;
  ack_text_version: string | null;
  ended_at: string | null;
  ended_basis: string | null;
  ended_confirmed_by: string | null;
  unexplained: boolean;
  unexplained_outcome: string | null;
  agent_checkins: number;
  simulated: boolean;
  last_seq: number;
}

export interface Edge {
  id: string;
  matter_id: string;
  from_account: string | null;
  to_account: string;
  via: string;
  item_id: string | null;
  occurred_at: string;
  reason: string | null;
  entry_seq: number;
}

export interface Projection {
  members: Map<string, Membership>;
  edges: Edge[];
  lastSeq: number;
}

export function emptyProjection(): Projection {
  return { members: new Map(), edges: [], lastSeq: 0 };
}

const str = (p: JsonObject, k: string): string | null => (typeof p[k] === 'string' ? (p[k] as string) : null);

function blank(matterId: string, accountId: string, status: MemberStatus, seq: number, simulated: boolean): Membership {
  return {
    matter_id: matterId,
    account_id: accountId,
    status,
    notified_at: null,
    notified_via: null,
    introduced_by: null,
    first_access_at: null,
    first_access_item_id: null,
    first_access_basis: null,
    access_sources: null,
    reason: null,
    reason_by: null,
    reason_at: null,
    ack_at: null,
    ack_text_version: null,
    ended_at: null,
    ended_basis: null,
    ended_confirmed_by: null,
    unexplained: false,
    unexplained_outcome: null,
    agent_checkins: 0,
    simulated,
    last_seq: seq,
  };
}

/** Applies one entry. Entries must be applied in sequence order; a repeated or older seq is ignored. */
export function applyEntry(state: Projection, e: Entry): Projection {
  if (e.seq <= state.lastSeq) return state;
  state.lastSeq = e.seq;
  const subject = e.subject;
  if (!subject) return state;

  const existing = state.members.get(subject);
  const touch = (m: Membership) => {
    m.last_seq = e.seq;
    m.simulated = m.simulated || e.simulated;
    state.members.set(subject, m);
  };
  const p = e.payload;

  switch (e.type) {
    case 'INTRODUCED':
    case 'AGENT_CHECKIN': {
      const via = e.type === 'AGENT_CHECKIN' ? 'agent-checkin' : str(p, 'via') ?? 'unknown';
      const introducer = e.type === 'AGENT_CHECKIN' ? null : e.actor;
      const m = existing ?? blank(e.matter_id, subject, 'notified', e.seq, e.simulated);
      // The earliest introduction is "brought in by", but only if it came before the person's own first access.
      if (m.notified_at === null && m.first_access_at === null) {
        m.notified_at = e.occurred_at;
        m.notified_via = via;
        m.introduced_by = introducer;
      }
      if (e.type === 'AGENT_CHECKIN') m.agent_checkins += 1;
      touch(m);
      if (e.type === 'INTRODUCED') {
        state.edges.push({
          id: e.id,
          matter_id: e.matter_id,
          from_account: introducer,
          to_account: subject,
          via,
          item_id: e.item_id,
          occurred_at: e.occurred_at,
          reason: null,
          entry_seq: e.seq,
        });
      }
      return state;
    }

    case 'ACCESS_FIRST':
    case 'ACCESS_BACKFILLED': {
      const m = existing ?? blank(e.matter_id, subject, 'pending_ack', e.seq, e.simulated);
      if (m.first_access_at === null) {
        m.first_access_at = e.occurred_at;
        m.first_access_item_id = e.item_id;
        m.first_access_basis = str(p, 'basis') ?? (e.type === 'ACCESS_BACKFILLED' ? 'history' : 'opened');
        const sources = Array.isArray(p.sources) ? (p.sources as unknown[]).filter((s) => typeof s === 'string') : [];
        m.access_sources = sources.length ? (sources as string[]).join(',') : null;
      }
      if (m.status === 'notified') m.status = 'pending_ack';
      touch(m);
      return state;
    }

    case 'REASON_GIVEN': {
      if (!existing) return state;
      existing.reason = str(p, 'text');
      existing.reason_by = e.actor;
      existing.reason_at = e.occurred_at;
      for (const edge of state.edges) {
        if (edge.to_account === subject && edge.from_account === e.actor && edge.reason === null) edge.reason = existing.reason;
      }
      touch(existing);
      return state;
    }

    case 'ACKNOWLEDGED': {
      const m = existing ?? blank(e.matter_id, subject, 'active', e.seq, e.simulated);
      if (m.ack_at === null) {
        m.ack_at = e.occurred_at;
        m.ack_text_version = str(p, 'text_version');
      }
      if (m.status !== 'ended') m.status = 'active';
      touch(m);
      return state;
    }

    case 'AMENDMENT': {
      // A correction that takes someone off the list (added in error). Their entries stay in the record; if they
      // open the work again, a new first access puts them back.
      if (str(p, 'kind') === 'person-removed') state.members.delete(subject);
      return state;
    }

    case 'ACCESS_CEASED': {
      if (!existing) return state;
      existing.status = 'ended';
      existing.ended_at = e.occurred_at;
      existing.ended_basis = str(p, 'basis');
      existing.ended_confirmed_by = str(p, 'confirmed_by') ?? e.actor;
      touch(existing);
      return state;
    }

    case 'UNEXPLAINED_FLAGGED': {
      if (!existing) return state;
      existing.unexplained = true;
      touch(existing);
      return state;
    }

    case 'UNEXPLAINED_RESOLVED': {
      if (!existing) return state;
      existing.unexplained_outcome = str(p, 'outcome');
      touch(existing);
      return state;
    }

    default:
      return state;
  }
}

/** Rebuilds the projection from the whole chain. */
export function rebuild(entries: Entry[]): Projection {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  return sorted.reduce(applyEntry, emptyProjection());
}

/** True when a person counts as having had recorded access before the given time (strictly earlier). */
export function hadAccessBefore(m: Membership, isoTime: string): boolean {
  return m.first_access_at !== null && m.first_access_at < isoTime;
}
