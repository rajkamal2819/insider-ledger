// The announcement time the Close tab suggests (F9). Pure, so it is tested without Forge.
//  - Real matters: the current minute, rounded down, but never before the minute after the last recorded access.
//    Announcements are recorded after they happen, so the suggestion must not lie in the future.
//  - Demo matters: the scenario clock runs ahead of real time, so ten minutes after the last scenario event,
//    rounded up to five minutes.
export function suggestAnnouncement(nowMs: number, lastSeenIso: string, isDemo: boolean): string {
  const last = Date.parse(lastSeenIso);
  if (isDemo) {
    const ms = Math.max(nowMs, last + 10 * 60_000);
    return new Date(Math.ceil(ms / 300_000) * 300_000).toISOString();
  }
  const floorNow = Math.floor(nowMs / 60_000) * 60_000;
  const afterLast = Math.ceil((last + 1) / 60_000) * 60_000;
  return new Date(Math.max(floorNow, afterLast)).toISOString();
}
