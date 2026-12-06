import { describe, expect, it } from 'vitest';
import { evaluate, factsFromIssue } from '../src/rules/suggest';
import { ruleFieldsTouched } from '../src/rules/onIssueChange';
import { rootsLinkedFrom } from '../src/matter/pages';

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

describe('which events reach the rules', () => {
  const upd = (...items: { field?: string; fieldId?: string }[]) => ({ eventType: 'avi:jira:updated:issue', issue: { id: '10001' }, changelog: { items } });
  it('runs for every new issue', () => {
    expect(ruleFieldsTouched({ eventType: 'avi:jira:created:issue', issue: { id: '10001' } })).toBe(true);
  });
  it('runs for an update only when a field the rules read changed', () => {
    expect(ruleFieldsTouched(upd({ field: 'summary', fieldId: 'summary' }))).toBe(true);
    expect(ruleFieldsTouched(upd({ field: 'labels', fieldId: 'labels' }))).toBe(true);
    expect(ruleFieldsTouched(upd({ field: 'Component', fieldId: 'components' }))).toBe(true);
    expect(ruleFieldsTouched(upd({ field: 'description', fieldId: 'description' }))).toBe(false);
    expect(ruleFieldsTouched(upd({ field: 'status', fieldId: 'status' }, { field: 'assignee', fieldId: 'assignee' }))).toBe(false);
    expect(ruleFieldsTouched(upd())).toBe(false);
  });
  it('ignores link events and anything else', () => {
    expect(ruleFieldsTouched({ eventType: 'avi:jira:created:issuelink' })).toBe(false);
    expect(ruleFieldsTouched(null)).toBe(false);
  });
});

describe('a page joins a matter only through an open root it links to', () => {
  const roots = [
    { item_id: 'i1', matter_id: 'm1', item_key: 'INC-1' },
    { item_id: 'i2', matter_id: 'm1', item_key: 'INC-9' },
    { item_id: 'i3', matter_id: 'm2', item_key: 'ENG-4' },
  ];
  it('matches browse links and Jira macros against the open roots, one root per matter', () => {
    const body = '<p>See <a href="https://example.atlassian.net/browse/INC-9">INC-9</a> and INC-1 and ' +
      '<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">ENG-4</ac:parameter></ac:structured-macro>' +
      ' and /browse/INC-1</p>';
    expect(rootsLinkedFrom(body, roots).map((r) => r.item_key)).toEqual(['INC-1', 'ENG-4']);
  });
  it('finds nothing in a page that links to no open root', () => {
    expect(rootsLinkedFrom('<p>/browse/OPS-12, and INC-1 written as text</p>', roots)).toEqual([]);
  });
});
