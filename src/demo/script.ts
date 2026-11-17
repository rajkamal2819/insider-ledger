// The simulated cast and their scenario (F10). Pure data. Every step goes through the same ledger path as
// real events, with simulated = true and time basis "scenario". Scenario times are the real flag time plus an
// offset, so "who had access before 14:02" means something even though the replay takes a minute.
// Names are invented for the demo.

export interface CastMember {
  id: string;
  name: string;
  role: string;
}

export const CAST: CastMember[] = [
  { id: 'sim:ana', name: 'Ana Lindqvist', role: 'Security engineer' },
  { id: 'sim:tomas', name: 'Tomás Reyes', role: 'Incident commander' },
  { id: 'sim:lee', name: 'Lee Park', role: 'Legal counsel' },
  { id: 'sim:mira', name: 'Mira Shah', role: 'Finance, investor relations' },
  { id: 'sim:kai', name: 'Kai Moreno', role: 'Platform engineer' },
  { id: 'sim:jo', name: 'Jo Harlow', role: 'Communications' },
  { id: 'sim:ravi', name: 'Ravi Iyer', role: 'Contractor, network team' },
];

export const castName = (id: string) => CAST.find((c) => c.id === id)?.name ?? id.replace(/^sim:/, '');

export type Target = 'root' | 'subtask' | 'linked';

export type Step =
  | { kind: 'backfill'; at: number; who: string; basis: string; target: Target }
  | { kind: 'introduce'; at: number; who: string; by: string; via: 'comment-mention' | 'assign' | 'mention'; target: Target }
  | { kind: 'reason'; at: number; who: string; by: string; text: string }
  | { kind: 'open'; at: number; who: string; target: Target }
  | { kind: 'ack'; at: number; who: string; target: Target };

/** Offsets are minutes after the flag. About two and a half hours of scenario time in all. */
export const SCRIPT: Step[] = [
  { kind: 'backfill', at: -25, who: 'sim:ana', basis: 'assignee', target: 'root' },
  { kind: 'introduce', at: 3, who: 'sim:tomas', by: 'sim:ana', via: 'comment-mention', target: 'root' },
  { kind: 'reason', at: 4, who: 'sim:tomas', by: 'sim:ana', text: 'Incident commander for the response.' },
  { kind: 'open', at: 5, who: 'sim:tomas', target: 'root' },
  { kind: 'ack', at: 6, who: 'sim:tomas', target: 'root' },
  { kind: 'introduce', at: 11, who: 'sim:lee', by: 'sim:tomas', via: 'assign', target: 'subtask' },
  { kind: 'reason', at: 12, who: 'sim:lee', by: 'sim:tomas', text: 'Must assess whether this is inside information and if disclosure can be delayed.' },
  { kind: 'open', at: 14, who: 'sim:lee', target: 'subtask' },
  { kind: 'ack', at: 15, who: 'sim:lee', target: 'subtask' },
  { kind: 'introduce', at: 40, who: 'sim:mira', by: 'sim:lee', via: 'comment-mention', target: 'subtask' },
  { kind: 'reason', at: 41, who: 'sim:mira', by: 'sim:lee', text: 'Finance has to prepare the market announcement.' },
  { kind: 'open', at: 52, who: 'sim:mira', target: 'root' },
  { kind: 'ack', at: 53, who: 'sim:mira', target: 'root' },
  { kind: 'open', at: 75, who: 'sim:kai', target: 'linked' },
  { kind: 'ack', at: 76, who: 'sim:kai', target: 'linked' },
  { kind: 'introduce', at: 110, who: 'sim:jo', by: 'sim:mira', via: 'comment-mention', target: 'root' },
  { kind: 'reason', at: 111, who: 'sim:jo', by: 'sim:mira', text: 'Drafting the press statement.' },
  { kind: 'open', at: 125, who: 'sim:jo', target: 'root' },
  { kind: 'ack', at: 126, who: 'sim:jo', target: 'root' },
  { kind: 'introduce', at: 150, who: 'sim:ravi', by: 'sim:tomas', via: 'assign', target: 'linked' },
];

/** Seconds between replayed steps: the whole cast plays in about a minute. */
export const STEP_SECONDS = 3;

export function scenarioTime(flagAt: string, offsetMinutes: number): string {
  return new Date(Date.parse(flagAt) + offsetMinutes * 60_000).toISOString();
}

export const SCENARIO_END_MINUTES = Math.max(...SCRIPT.map((s) => s.at));

/** Codenames for demo runs, tried in order until one is free. */
export const DEMO_CODENAMES = ['Kestrel', 'Orchid', 'Cobalt', 'Willow', 'Atlas', 'Lumen', 'Sparrow', 'Granite', 'Tidal', 'Aurora', 'Cedar', 'Quartz'];
