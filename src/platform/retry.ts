// Rate limits: Jira and Confluence answer 429 (and sometimes 503) when an app calls too fast. Calls are retried a
// few times, honouring Retry-After when it is given, with a cap so a function never waits past its time limit.

export const MAX_RETRIES = 3;
const CAP_MS = 8_000;

export const retryable = (status: number) => status === 429 || status === 503;

/** Pure: how long to wait before retry `attempt` (1-based). */
export function retryDelayMs(attempt: number, retryAfter: string | null | undefined, random: () => number = Math.random): number {
  const secs = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, CAP_MS);
  const base = 500 * 2 ** (attempt - 1);
  return Math.min(base + Math.floor(random() * 250), CAP_MS);
}

type Res = { status: number; headers: { get(name: string): string | null } };

/** Runs a request, retrying on rate limits. */
export async function withRetry<R extends Res>(send: () => Promise<R>, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<R> {
  let res = await send();
  for (let attempt = 1; attempt <= MAX_RETRIES && retryable(res.status); attempt++) {
    await sleep(retryDelayMs(attempt, res.headers.get('Retry-After')));
    res = await send();
  }
  return res;
}
