// When people can still be added to a list, and when they were told. Pure, so it is unit tested.
// While a matter is open, anyone told can be added. After recording stops and before the seal, an officer can still
// add someone they find was told before the announcement (for example while signing off the blind spots); someone
// told after it does not belong on the list.

export type AddWindow = 'open' | 'before-seal';

export function addWindow(m: { status: string; close_state?: string | null }): AddWindow | null {
  if (m.status === 'open') return 'open';
  if (m.status === 'disclosed' && (m.close_state ?? 'none') === 'none') return 'before-seal';
  return null;
}

export function checkTold(input: string | null | undefined, window: AddWindow, stoppedAt: string | null, nowMs: number): { ok: true; at: string } | { ok: false; message: string } {
  const raw = (input ?? '').trim();
  if (!raw) {
    if (window === 'before-seal') return { ok: false, message: 'Recording has stopped: say when they were told. It must be before the announcement.' };
    return { ok: true, at: new Date(nowMs).toISOString() };
  }
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return { ok: false, message: 'Give the date and time they were told.' };
  if (ms > nowMs + 5 * 60_000) return { ok: false, message: 'That time is in the future.' };
  const at = new Date(ms).toISOString();
  if (window === 'before-seal' && stoppedAt && at >= stoppedAt) return { ok: false, message: 'They were told after recording stopped, so they do not belong on this list.' };
  return { ok: true, at };
}
