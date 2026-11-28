// The simulated cast and their scenario (F10). Pure data. Every step goes through the same ledger path as
// real events, with simulated = true and time basis "scenario". Scenario times are the real flag time plus an
// offset, so "who had access before 11:20" means something even though the replay takes about a minute.
// Names, roles and firms are invented for the demo.
//
// The story: ransomware on the payments cluster. Three people worked the alert before compliance flagged it.
// Over the next three and a half hours the incident reaches 20 people through five Jira items: engineers,
// legal, finance, the board, a forensics firm, outside counsel and a PR agency. Some were mentioned, some
// assigned work, some told by phone; two opened it with nobody bringing them in; an AI agent checked in for
// two people; a contractor lost access before the announcement. Fifteen more people could open the incident
// through the project's roles and have no record (EXPOSURE_EXTRA).

export interface CastMember {
  id: string;
  name: string;
  role: string;
  /** Set for people outside the company: insider lists name advisers and vendors too. */
  external?: string;
}

export const CAST: CastMember[] = [
  { id: 'sim:priya', name: 'Priya Nair', role: 'Security operations analyst' },
  { id: 'sim:ana', name: 'Ana Lindqvist', role: 'Security engineer' },
  { id: 'sim:ben', name: 'Ben Okafor', role: 'Site reliability engineer, on call' },
  { id: 'sim:tomas', name: 'Tomás Reyes', role: 'Incident commander' },
  { id: 'sim:lee', name: 'Lee Park', role: 'Legal counsel' },
  { id: 'sim:dana', name: 'Dana Whitfield', role: 'Chief information security officer' },
  { id: 'sim:marcus', name: 'Marcus Chen', role: 'Head of infrastructure' },
  { id: 'sim:sofia', name: 'Sofia Rossi', role: 'Forensics consultant', external: 'Forensics firm' },
  { id: 'sim:mira', name: 'Mira Shah', role: 'Finance, investor relations' },
  { id: 'sim:hannah', name: 'Hannah Berg', role: 'Company secretary' },
  { id: 'sim:david', name: 'David Osei', role: 'Chief financial officer' },
  { id: 'sim:kai', name: 'Kai Moreno', role: 'Platform engineer' },
  { id: 'sim:jo', name: 'Jo Harlow', role: 'Communications' },
  { id: 'sim:elena', name: 'Elena Petrova', role: 'Customer support lead' },
  { id: 'sim:ravi', name: 'Ravi Iyer', role: 'Network engineer', external: 'Contractor' },
  { id: 'sim:omar', name: 'Omar Haddad', role: 'Data engineer' },
  { id: 'sim:grace', name: 'Grace Liu', role: 'Board member, audit committee chair' },
  { id: 'sim:felix', name: 'Felix Wagner', role: 'Outside counsel', external: 'Law firm' },
  { id: 'sim:noah', name: 'Noah Kim', role: 'PR adviser', external: 'PR agency' },
  { id: 'sim:isabel', name: 'Isabel Cruz', role: 'Payments product manager' },
];

export const castMember = (id: string) => CAST.find((c) => c.id === id);
export const castName = (id: string) => castMember(id)?.name ?? id.replace(/^sim:/, '');

/** Which demo issue a step happens on. Missing issues (a project with no sub-task type) fall back to the incident. */
export type Target = 'root' | 'disclosure' | 'forensics' | 'credentials' | 'schemes';

export type Via = 'comment-mention' | 'assign' | 'mention' | 'manual';

export type Step =
  | { kind: 'backfill'; at: number; who: string; basis: string; target: Target }
  | { kind: 'introduce'; at: number; who: string; by: string; via: Via; target: Target }
  | { kind: 'reason'; at: number; who: string; by: string; text: string }
  /** First open. Seen by the in-page check and, unless `paths` says otherwise, by Jira's view event too. */
  | { kind: 'open'; at: number; who: string; target: Target; paths?: 'page' | 'both' }
  /** A later open: evidence only (it feeds the "opened N times in ten minutes" question). */
  | { kind: 'reopen'; at: number; who: string; target: Target }
  | { kind: 'ack'; at: number; who: string; target: Target }
  | { kind: 'checkin'; at: number; who: string; target: Target }
  /** Removed from the project role; the loss is detected at this time. */
  | { kind: 'lose'; at: number; who: string };

/** Offsets are minutes after the flag. Each inner array is one replay moment. */
export const MOMENTS: Step[][] = [
  // Before the flag: the alert, the assignee, an on-call comment. Found in the issue's history at flag time.
  [
    { kind: 'backfill', at: -48, who: 'sim:priya', basis: 'reporter', target: 'root' },
    { kind: 'backfill', at: -41, who: 'sim:ana', basis: 'assignee', target: 'root' },
    { kind: 'backfill', at: -33, who: 'sim:ben', basis: 'commenter', target: 'root' },
  ],
  [{ kind: 'ack', at: 2, who: 'sim:ana', target: 'root' }],
  [
    { kind: 'introduce', at: 3, who: 'sim:tomas', by: 'sim:ana', via: 'comment-mention', target: 'root' },
    { kind: 'reason', at: 3, who: 'sim:tomas', by: 'sim:ana', text: 'Incident commander for the response.' },
  ],
  [
    { kind: 'open', at: 5, who: 'sim:tomas', target: 'root' },
    { kind: 'ack', at: 6, who: 'sim:tomas', target: 'root' },
  ],
  [
    { kind: 'introduce', at: 8, who: 'sim:lee', by: 'sim:tomas', via: 'assign', target: 'disclosure' },
    { kind: 'reason', at: 8, who: 'sim:lee', by: 'sim:tomas', text: 'Must assess whether this is inside information and whether disclosure can be delayed.' },
  ],
  [
    { kind: 'introduce', at: 10, who: 'sim:dana', by: 'sim:tomas', via: 'comment-mention', target: 'root' },
    { kind: 'reason', at: 10, who: 'sim:dana', by: 'sim:tomas', text: 'Leads the security response and briefs the board.' },
    { kind: 'open', at: 11, who: 'sim:lee', target: 'disclosure' },
    { kind: 'ack', at: 12, who: 'sim:lee', target: 'disclosure' },
  ],
  [
    { kind: 'open', at: 12, who: 'sim:dana', target: 'root' },
    { kind: 'ack', at: 13, who: 'sim:dana', target: 'root' },
    { kind: 'ack', at: 14, who: 'sim:priya', target: 'root' },
  ],
  [
    { kind: 'introduce', at: 15, who: 'sim:marcus', by: 'sim:ana', via: 'assign', target: 'credentials' },
    { kind: 'reason', at: 15, who: 'sim:marcus', by: 'sim:ana', text: 'Rotates the payment gateway credentials.' },
  ],
  [
    { kind: 'open', at: 18, who: 'sim:marcus', target: 'credentials' },
    { kind: 'ack', at: 19, who: 'sim:marcus', target: 'credentials' },
  ],
  [
    { kind: 'introduce', at: 20, who: 'sim:sofia', by: 'sim:dana', via: 'assign', target: 'forensics' },
    { kind: 'reason', at: 20, who: 'sim:sofia', by: 'sim:dana', text: 'External forensics firm, under an engagement letter.' },
  ],
  [{ kind: 'checkin', at: 21, who: 'sim:marcus', target: 'credentials' }],
  [
    { kind: 'open', at: 26, who: 'sim:sofia', target: 'forensics', paths: 'page' },
    { kind: 'ack', at: 27, who: 'sim:sofia', target: 'forensics' },
  ],
  [
    { kind: 'introduce', at: 35, who: 'sim:mira', by: 'sim:lee', via: 'comment-mention', target: 'disclosure' },
    { kind: 'reason', at: 35, who: 'sim:mira', by: 'sim:lee', text: 'Finance prepares the market announcement.' },
  ],
  [
    { kind: 'introduce', at: 38, who: 'sim:hannah', by: 'sim:lee', via: 'manual', target: 'disclosure' },
    { kind: 'reason', at: 38, who: 'sim:hannah', by: 'sim:lee', text: 'Briefed by phone to convene the disclosure committee.' },
  ],
  [
    { kind: 'open', at: 44, who: 'sim:hannah', target: 'disclosure' },
    { kind: 'ack', at: 45, who: 'sim:hannah', target: 'disclosure' },
  ],
  [{ kind: 'checkin', at: 47, who: 'sim:ben', target: 'root' }],
  [
    { kind: 'introduce', at: 50, who: 'sim:david', by: 'sim:mira', via: 'manual', target: 'root' },
    { kind: 'reason', at: 50, who: 'sim:david', by: 'sim:mira', text: 'Briefed in person for the disclosure decision.' },
  ],
  [
    { kind: 'open', at: 52, who: 'sim:mira', target: 'root' },
    { kind: 'ack', at: 53, who: 'sim:mira', target: 'root' },
  ],
  // Nobody brought Kai in: a question for compliance, not a finding.
  [
    { kind: 'open', at: 75, who: 'sim:kai', target: 'credentials', paths: 'page' },
    { kind: 'ack', at: 76, who: 'sim:kai', target: 'credentials' },
  ],
  [
    { kind: 'introduce', at: 80, who: 'sim:jo', by: 'sim:mira', via: 'comment-mention', target: 'root' },
    { kind: 'reason', at: 80, who: 'sim:jo', by: 'sim:mira', text: 'Drafts the press statement.' },
  ],
  [
    { kind: 'introduce', at: 90, who: 'sim:elena', by: 'sim:tomas', via: 'comment-mention', target: 'root' },
    { kind: 'reason', at: 90, who: 'sim:elena', by: 'sim:tomas', text: 'Prepares the notice to card holders.' },
  ],
  [
    { kind: 'open', at: 95, who: 'sim:jo', target: 'root' },
    { kind: 'ack', at: 96, who: 'sim:jo', target: 'root' },
  ],
  [
    { kind: 'introduce', at: 100, who: 'sim:ravi', by: 'sim:marcus', via: 'assign', target: 'credentials' },
    { kind: 'reason', at: 100, who: 'sim:ravi', by: 'sim:marcus', text: 'Changes the firewall rules on the payment network.' },
  ],
  // Elena opens it and has not acknowledged yet.
  [{ kind: 'open', at: 101, who: 'sim:elena', target: 'root' }],
  [
    { kind: 'open', at: 110, who: 'sim:ravi', target: 'credentials' },
    { kind: 'ack', at: 111, who: 'sim:ravi', target: 'credentials' },
  ],
  // Omar opens the incident four times in nine minutes with no introduction: the stronger question.
  [
    { kind: 'open', at: 130, who: 'sim:omar', target: 'root', paths: 'page' },
    { kind: 'reopen', at: 133, who: 'sim:omar', target: 'root' },
    { kind: 'reopen', at: 136, who: 'sim:omar', target: 'root' },
    { kind: 'reopen', at: 139, who: 'sim:omar', target: 'root' },
  ],
  [
    { kind: 'introduce', at: 140, who: 'sim:grace', by: 'sim:dana', via: 'manual', target: 'root' },
    { kind: 'reason', at: 140, who: 'sim:grace', by: 'sim:dana', text: 'Briefed by phone as audit committee chair.' },
  ],
  [
    { kind: 'introduce', at: 150, who: 'sim:felix', by: 'sim:lee', via: 'comment-mention', target: 'disclosure' },
    { kind: 'reason', at: 150, who: 'sim:felix', by: 'sim:lee', text: 'Outside counsel advising on the announcement.' },
  ],
  [
    { kind: 'open', at: 165, who: 'sim:felix', target: 'disclosure' },
    { kind: 'ack', at: 166, who: 'sim:felix', target: 'disclosure' },
  ],
  [
    { kind: 'introduce', at: 170, who: 'sim:noah', by: 'sim:jo', via: 'mention', target: 'root' },
    { kind: 'reason', at: 170, who: 'sim:noah', by: 'sim:jo', text: 'PR agency preparing the holding statement.' },
  ],
  [
    { kind: 'introduce', at: 180, who: 'sim:isabel', by: 'sim:marcus', via: 'assign', target: 'schemes' },
    { kind: 'reason', at: 180, who: 'sim:isabel', by: 'sim:marcus', text: 'Confirms which merchants and card schemes to notify.' },
  ],
  [{ kind: 'open', at: 186, who: 'sim:isabel', target: 'schemes' }],
  // The contractor is taken out of the project role before the announcement.
  [{ kind: 'lose', at: 205, who: 'sim:ravi' }],
];

/** Every step in replay order. */
export const SCRIPT: Step[] = MOMENTS.flat();

/**
 * People who could open the incident through the scenario's project roles and have no record. Counted, labelled
 * as simulated, on the Exposure tab of a demo matter. Real people are measured from Jira as always.
 */
export const EXPOSURE_EXTRA: { group: string; count: number }[] = [
  { group: 'Service desk agents', count: 9 },
  { group: 'Payments engineering', count: 4 },
  { group: 'Contractors', count: 2 },
];

/** Seconds between replayed moments: the whole cast plays in about a minute. */
export const STEP_SECONDS = 2;

export function scenarioTime(flagAt: string, offsetMinutes: number): string {
  return new Date(Date.parse(flagAt) + offsetMinutes * 60_000).toISOString();
}

export const SCENARIO_END_MINUTES = Math.max(...SCRIPT.map((s) => s.at));

/** How long the replay takes, for the screens that say so. */
export const REPLAY_SECONDS = 2 + MOMENTS.length * STEP_SECONDS;

/** Codenames for demo runs, tried in order until one is free. */
export const DEMO_CODENAMES = ['Kestrel', 'Orchid', 'Cobalt', 'Willow', 'Atlas', 'Lumen', 'Sparrow', 'Granite', 'Tidal', 'Aurora', 'Cedar', 'Quartz'];
