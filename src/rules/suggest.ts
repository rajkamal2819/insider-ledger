// Suggestion rules (F1). Plain code, no model: they only suggest; a compliance officer decides.
// Uses fields every Jira issue has, so it works in plain Jira as well as service projects.
// See workspace/plan/04_feature_specs.md F1.

export interface IssueFacts {
  priority: string | null;
  issueType: string | null;
  labels: string[];
  components: string[];
  summary: string;
}

export interface RuleConfig {
  securityLabels: string[];
  keywords: string[];
  revenueSystems: string[];
  threshold: number;
}

export const DEFAULT_RULES: RuleConfig = {
  securityLabels: ['security', 'sec', 'incident', 'breach', 'data-breach', 'cyber'],
  keywords: [
    'breach',
    'ransomware',
    'credential',
    'exfiltration',
    'unauthorised access',
    'unauthorized access',
    'data leak',
    'compromise',
    'fraud',
    'outage',
    'sev-1',
    'sev1',
  ],
  revenueSystems: ['payments', 'payment', 'checkout', 'billing', 'trading', 'ledger'],
  threshold: 3,
};

export interface Reason {
  rule: 'severity' | 'nature' | 'keywords' | 'revenue';
  weight: number;
  text: string;
}

export interface Evaluation {
  suggest: boolean;
  score: number;
  reasons: Reason[];
}

const lower = (s: string) => s.toLowerCase();

export function evaluate(f: IssueFacts, cfg: RuleConfig = DEFAULT_RULES): Evaluation {
  const reasons: Reason[] = [];
  const summary = lower(f.summary);

  const prio = lower(f.priority ?? '');
  if (prio === 'highest' || prio === 'blocker' || /sev[- ]?[12]\b/.test(summary)) {
    reasons.push({ rule: 'severity', weight: 2, text: `Severity is ${f.priority && prio === 'highest' ? 'Highest' : f.priority ?? 'SEV-1/2'}` });
  }

  const labels = f.labels.map(lower);
  const comps = f.components.map(lower);
  const securityTag = [...labels, ...comps].find((l) => cfg.securityLabels.includes(l));
  const isIncidentType = lower(f.issueType ?? '').includes('incident');
  if (securityTag || isIncidentType) {
    reasons.push({
      rule: 'nature',
      weight: 2,
      text: securityTag ? `Tagged "${securityTag}"` : `It is an ${f.issueType}`,
    });
  }

  const kw = cfg.keywords.find((k) => summary.includes(k));
  if (kw) reasons.push({ rule: 'keywords', weight: 1, text: `Summary mentions "${kw}"` });

  const revenue = cfg.revenueSystems.find((r) => summary.includes(r) || comps.includes(r) || labels.includes(r));
  if (revenue) reasons.push({ rule: 'revenue', weight: 1, text: `Touches a revenue system ("${revenue}")` });

  const score = reasons.reduce((s, r) => s + r.weight, 0);
  const qualifies = reasons.some((r) => r.rule === 'nature' || r.rule === 'keywords');
  return { suggest: score >= cfg.threshold && qualifies, score, reasons };
}

/** Builds facts from a Jira event or REST issue payload. */
export function factsFromIssue(issue: unknown): IssueFacts | null {
  if (typeof issue !== 'object' || issue === null) return null;
  const fields = ((issue as { fields?: Record<string, unknown> }).fields ?? {}) as Record<string, unknown>;
  const name = (v: unknown) => (typeof v === 'object' && v !== null && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : null);
  const labels = Array.isArray(fields.labels) ? fields.labels.filter((x): x is string => typeof x === 'string') : [];
  const components = Array.isArray(fields.components) ? fields.components.map(name).filter((x): x is string => Boolean(x)) : [];
  return {
    priority: name(fields.priority),
    issueType: name(fields.issuetype),
    labels,
    components,
    summary: typeof fields.summary === 'string' ? fields.summary : '',
  };
}
