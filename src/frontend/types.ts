// Shapes the console reads from the resolvers.
import type { MemberStatus } from './labels';

export interface Row {
  account_id: string;
  display_name: string;
  status: MemberStatus;
  notified_at: string | null;
  notified_via: string | null;
  introduced_by: string | null;
  first_access_at: string | null;
  first_access_basis: string | null;
  access_sources: string | null;
  reason: string | null;
  ack_at: string | null;
  ended_at: string | null;
  unexplained?: boolean;
  unexplained_outcome?: string | null;
  simulated: boolean;
  evidence_beacon: number;
  evidence_event: number;
  agent_checkins?: number;
  /** The item where they first had access. */
  first_item?: string | null;
  /** Simulated people: their role in the scenario. People outside Atlassian: the role typed in. */
  role?: string | null;
  /** The firm, for people outside the company. */
  external?: string | null;
  /** Someone outside Atlassian, typed in by an officer. */
  outside?: boolean;
  work_phone?: string | null;
}

export interface Unexplained {
  account_id: string;
  name: string;
  text: string;
  firstAccessAt?: string;
  opens?: number;
  burst?: number;
  strong: boolean;
  state: 'new' | 'under-review';
  simulated: boolean;
}

export interface Register {
  ok: boolean;
  message?: string;
  me?: string;
  matter?: {
    id: string;
    codename: string;
    status: string;
    description: string | null;
    created_at: string;
    created_by: string;
    created_by_name: string;
    is_demo: boolean;
    identified_at?: string;
    disclosed_at?: string | null;
    end_kind?: 'announced' | 'stood-down' | null;
    end_note?: string | null;
    close_state?: string;
  };
  items?: { id: string; product?: string; key: string | null; title: string | null; origin: string }[];
  rows?: Row[];
  introducedByNames?: Record<string, string>;
  chain?: { ok: boolean; count: number; head: string | null; problem: string | null };
  limitation?: string;
  unexplained?: Unexplained[];
  lastExposure?: { at: string; couldOpen: number; onList: number; unrecorded: number; notMeasured: number; simulatedCouldOpen?: number; simulatedUnrecorded?: number } | null;
  /** Times the spread map marks: agent check-ins and detected loss of access, by person. */
  marks?: { checkins: Record<string, string[]>; lost: Record<string, string> };
}

/** Things a viewer has done in this session that the record does not show (for the demo guide). */
export interface Visited {
  spread: boolean;
  tamper: boolean;
  verify: boolean;
}
