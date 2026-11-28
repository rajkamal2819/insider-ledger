import { describe, expect, it } from 'vitest';
import { suggestAnnouncement } from '../src/frontend/suggest';

const at = (s: string) => Date.parse(s);

describe('suggested announcement time', () => {
  it('suggests the current minute for a real matter, not a time in the future', () => {
    expect(suggestAnnouncement(at('2026-11-28T15:02:40Z'), '2026-11-28T14:58:00.000Z', false)).toBe('2026-11-28T15:02:00.000Z');
  });
  it('never suggests a time before the last recorded access', () => {
    expect(suggestAnnouncement(at('2026-11-28T15:02:40Z'), '2026-11-28T15:02:30.000Z', false)).toBe('2026-11-28T15:03:00.000Z');
  });
  it('follows the scenario clock on a demo matter', () => {
    expect(suggestAnnouncement(at('2026-11-28T15:00:00Z'), '2026-11-28T17:31:00.000Z', true)).toBe('2026-11-28T17:45:00.000Z');
  });
});
