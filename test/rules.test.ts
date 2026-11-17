import { describe, expect, it } from 'vitest';
import { evaluate, factsFromIssue } from '../src/rules/suggest';

describe('suggestion rules', () => {
  it('suggests a highest-priority security incident on a revenue system, with readable reasons', () => {
    const r = evaluate({
      priority: 'Highest',
      issueType: 'Incident',
      labels: ['security'],
      components: [],
      summary: 'SEV-1: credential stuffing on the payments API',
    });
    expect(r.suggest).toBe(true);
    expect(r.reasons.map((x) => x.rule)).toEqual(['severity', 'nature', 'keywords', 'revenue']);
    expect(r.score).toBe(6);
  });

  it('does not suggest an ordinary bug', () => {
    expect(evaluate({ priority: 'Medium', issueType: 'Bug', labels: [], components: [], summary: 'Dashboard date picker shows the wrong month' }).suggest).toBe(false);
  });

  it('needs the nature or a keyword, not severity alone', () => {
    const r = evaluate({ priority: 'Highest', issueType: 'Task', labels: [], components: ['Payments'], summary: 'Upgrade the build server' });
    expect(r.score).toBe(3);
    expect(r.suggest).toBe(false);
  });

  it('reads facts from an event or REST payload', () => {
    const f = factsFromIssue({
      id: '1',
      fields: { summary: 'x', priority: { name: 'High' }, issuetype: { name: 'Incident' }, labels: ['a'], components: [{ name: 'Billing' }] },
    });
    expect(f).toEqual({ priority: 'High', issueType: 'Incident', labels: ['a'], components: ['Billing'], summary: 'x' });
    expect(factsFromIssue(null)).toBeNull();
  });
});
