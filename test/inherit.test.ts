import { describe, expect, it } from 'vitest';
import { relationsFromEvent } from '../src/inheritance/inherit';

const NOW = '2026-11-17T09:00:00.000Z';
describe('relations from Jira events', () => {
  it('reads a link with both sides', () => {
    expect(relationsFromEvent({ eventType: 'avi:jira:created:issuelink', id: '1', sourceIssueId: '10000', destinationIssueId: '10001' }, NOW)).toEqual([
      { a: '10000', b: '10001', via: 'link', actor: null, linkId: '1', occurredAt: NOW },
    ]);
  });
  it('reads a sub-task and a clone with the creator', () => {
    const r = relationsFromEvent(
      { eventType: 'avi:jira:created:issue', atlassianId: 'nina', issue: { id: '20', fields: { parent: { id: '10000' }, issuetype: { subtask: true } } }, clonedFrom: { id: '10000' } },
      NOW,
    );
    expect(r.map((x: { a: string; b: string; via: string; actor: string | null }) => [x.a, x.b, x.via, x.actor])).toEqual([
      ['10000', '20', 'subtask', 'nina'],
      ['10000', '20', 'clone', 'nina'],
    ]);
  });
  it('does not treat an epic child (non-sub-task parent) as inheritance', () => {
    expect(relationsFromEvent({ eventType: 'avi:jira:created:issue', issue: { id: '21', fields: { parent: { id: '5' }, issuetype: { subtask: false } } } }, NOW)).toEqual([]);
  });
});
