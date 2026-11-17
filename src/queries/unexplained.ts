// Unexplained access (F14): people with recorded access whom nobody brought in, raised as a question for
// compliance. Plain code, no model. The card states only facts from the record and never accuses.

export interface UnexplainedInput {
  account_id: string;
  display_name: string;
  introduced_by: string | null;
  notified_at: string | null;
  first_access_at: string | null;
  first_access_basis: string | null;
  unexplained: boolean;
  unexplained_outcome: string | null;
  simulated?: boolean;
}

export interface UnexplainedCard {
  account_id: string;
  name: string;
  firstAccessAt: string;
  opens: number;
  burst: number;
  strong: boolean;
  state: 'new' | 'under-review';
  text: string;
  simulated: boolean;
}

export const BURST_WINDOW_MS = 10 * 60_000;
export const BURST_COUNT = 3;

/** The most opens within any ten-minute window. */
export function maxBurst(times: string[], windowMs = BURST_WINDOW_MS): number {
  const t = times.map((x) => Date.parse(x)).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  let best = 0;
  let lo = 0;
  for (let hi = 0; hi < t.length; hi++) {
    while (t[hi] - t[lo] > windowMs) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}

/**
 * A person is raised when they opened the work with no earlier introduction, did not flag it, and were not found
 * in the item's history. Explained people are not raised again.
 */
export function unexplainedCards(rows: UnexplainedInput[], opensByPerson: Map<string, string[]>, fmt: (iso: string) => string): UnexplainedCard[] {
  const out: UnexplainedCard[] = [];
  for (const r of rows) {
    if (!r.first_access_at || r.first_access_basis !== 'opened') continue;
    if (r.introduced_by || (r.notified_at && r.notified_at <= r.first_access_at)) continue;
    if (r.unexplained_outcome) continue;
    const times = opensByPerson.get(r.account_id) ?? [];
    const opens = Math.max(times.length, 1);
    const burst = maxBurst(times);
    const strong = burst >= BURST_COUNT;
    out.push({
      account_id: r.account_id,
      name: r.display_name,
      firstAccessAt: r.first_access_at,
      opens,
      burst,
      strong,
      state: r.unexplained ? 'under-review' : 'new',
      simulated: Boolean(r.simulated) || r.account_id.startsWith('sim:'),
      text:
        `${r.display_name} first opened this work at ${fmt(r.first_access_at)}. The record shows nobody brought them in: no mention, assignment or link before that time. ` +
        `They opened it ${opens} time${opens === 1 ? '' : 's'}${strong ? `, ${burst} of them within ten minutes` : ''}. Do you know why they needed it?`,
    });
  }
  return out.sort((a, b) => (a.firstAccessAt < b.firstAccessAt ? -1 : 1));
}
