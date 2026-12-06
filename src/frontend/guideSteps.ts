// The demo guide's steps (F10), worked out from the record so they tick themselves. Pure, so it is tested
// without Forge. A step the record cannot show (looking at a tab) comes from what the viewer did this session.

export type GuideAction = 'open-item' | 'play' | 'spread' | 'exposure' | 'record' | 'close';

export interface GuideStep {
  id: string;
  label: string;
  done: boolean;
  next: string;
  action: { label: string; kind: GuideAction };
}

export interface GuideInput {
  status: string;
  rootKey: string | null;
  acknowledged: boolean;
  hasSimulated: boolean;
  measured: boolean;
  visited: { spread: boolean; tamper: boolean; verify: boolean };
}

export function guideSteps(x: GuideInput): GuideStep[] {
  const open = x.status === 'open';
  const item = x.rootKey ?? 'the incident';
  return [
    { id: 'flag', label: 'Flag', done: true, next: '', action: { label: '', kind: 'open-item' } },
    {
      id: 'cast',
      label: 'Replay',
      done: x.hasSimulated || !open,
      next: 'Replay the morning of the incident: simulated people join through the same rules as real work.',
      action: { label: 'Replay the morning', kind: 'play' },
    },
    {
      id: 'notice',
      label: 'Notice',
      done: x.acknowledged || !open,
      next: `Open ${item} as an engineer would. Acknowledge the notice, then come back: your row turns Active.`,
      action: { label: `Open ${item}`, kind: 'open-item' },
    },
    {
      id: 'spread',
      label: 'Spread',
      done: x.visited.spread,
      next: 'Press Play on the spread map to watch the incident reach people, then drag to any moment.',
      action: { label: 'Show the spread', kind: 'spread' },
    },
    {
      id: 'exposure',
      label: 'Exposure',
      done: x.measured,
      next: 'Compare who could open the work with who is on the list.',
      action: { label: 'Show exposure', kind: 'exposure' },
    },
    {
      id: 'tamper',
      label: 'Tamper test',
      done: x.visited.tamper,
      next: 'Change an entry in a copy of the record and watch the check catch it.',
      action: { label: 'Open the record', kind: 'record' },
    },
    {
      id: 'seal',
      label: 'Seal',
      done: x.status === 'closed',
      next: 'Record the announcement, review each end time, sign off what the app cannot see, then seal.',
      action: { label: 'Close and seal', kind: 'close' },
    },
    {
      id: 'verify',
      label: 'Verify',
      done: x.visited.verify,
      next: 'Download the list and verify the record against the seal kept in Jira.',
      action: { label: 'Export and verify', kind: 'close' },
    },
  ];
}

/** The first step not done yet, or null when the guide is complete. */
export const nextStep = (steps: GuideStep[]) => steps.find((s) => !s.done) ?? null;
