// The sealed record kept in Jira: what its issue says.
import { describe, expect, it } from 'vitest';
import { archiveBody } from '../src/lifecycle/archive';

describe('the sealed record issue', () => {
  it('carries the seal, how to check it, and a warning to keep it private', () => {
    const json = JSON.stringify(archiveBody({ codename: 'Falcon', seal: 'ab'.repeat(32), entries: 42, sealedAt: '2026-12-06T10:15:00.000Z', rootKey: 'INC-14', demo: false }));
    expect(json).toContain('The sealed insider list for Falcon, kept in Jira so it outlives the app.');
    expect(json).toContain('ab'.repeat(32));
    expect(json).toContain('42 entries · sealed 2026-12-06 10:15 UTC');
    expect(json).toContain('from the comment on INC-14');
    expect(json).toContain('only compliance can see it');
    expect(json).not.toContain('Sample incident');
  });
  it('marks the record of a sample incident', () => {
    expect(JSON.stringify(archiveBody({ codename: 'Tidal', seal: 'x', entries: 1, sealedAt: null, rootKey: null, demo: true }))).toContain('Sample incident: simulated people and scripted times.');
  });
});
