import { describe, expect, it } from 'vitest';
import { guideSteps, nextStep } from '../src/frontend/guideSteps';

const base = { status: 'open', rootKey: 'ENG-12', acknowledged: false, hasSimulated: false, measured: false, visited: { spread: false, tamper: false, verify: false } };

describe('demo guide', () => {
  it('starts with the cast after an ordinary flag', () => {
    expect(nextStep(guideSteps(base))?.id).toBe('cast');
  });
  it('moves to the notice once the cast has played (the express demo)', () => {
    const s = nextStep(guideSteps({ ...base, hasSimulated: true }));
    expect(s?.id).toBe('notice');
    expect(s?.action.label).toBe('Open ENG-12');
  });
  it('ticks steps from the record and from what the viewer did', () => {
    const steps = guideSteps({ ...base, hasSimulated: true, acknowledged: true, measured: true, visited: { spread: true, tamper: false, verify: false } });
    expect(nextStep(steps)?.id).toBe('tamper');
    expect(steps.filter((x) => x.done).map((x) => x.id)).toEqual(['flag', 'cast', 'notice', 'spread', 'exposure']);
  });
  it('does not ask for a notice or a cast on a sealed matter', () => {
    const steps = guideSteps({ ...base, status: 'closed', visited: { spread: true, tamper: true, verify: false } });
    expect(nextStep(steps)?.id).toBe('exposure');
    expect(steps.find((x) => x.id === 'seal')?.done).toBe(true);
  });
  it('is complete when every step is done', () => {
    expect(nextStep(guideSteps({ ...base, status: 'closed', measured: true, visited: { spread: true, tamper: true, verify: true } }))).toBeNull();
  });
});
