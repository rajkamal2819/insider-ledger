// What this site can do, stated neutrally, and what the app does instead when the answer is no (F10 setup).
// Capture paths are reported from what the app has actually seen on this site, not assumed.

import { kvs } from '@forge/kvs';
import { confluenceAvailable } from '../platform/confluence';

const SEEN_KEY = 'cap-seen';

export type SeenPath = 'beacon' | 'view-event' | 'confluence-beacon';

let seenCache: Record<string, string> | null = null;

/** Records the first time a capture path is seen. Cheap: one read per function instance. */
export async function markSeen(path: SeenPath): Promise<void> {
  try {
    if (!seenCache) seenCache = ((await kvs.get(SEEN_KEY)) as Record<string, string> | undefined) ?? {};
    if (seenCache[path]) return;
    seenCache[path] = new Date().toISOString();
    await kvs.set(SEEN_KEY, seenCache);
  } catch (err) {
    console.warn('capabilities: could not record', path, err instanceof Error ? err.message : String(err));
  }
}

export interface Capability {
  key: string;
  label: string;
  state: 'yes' | 'no' | 'not-yet' | 'not-used';
  detail: string;
}

export async function capabilities(): Promise<Capability[]> {
  const seen = ((await kvs.get(SEEN_KEY)) as Record<string, string> | undefined) ?? {};
  const confluence = await confluenceAvailable();
  const when = (k: string) => (seen[k] ? `first seen ${seen[k].slice(0, 16).replace('T', ' ')} UTC` : '');
  return [
    {
      key: 'beacon',
      label: 'Capture when a flagged item opens (in-page check)',
      state: seen.beacon ? 'yes' : 'not-yet',
      detail: seen.beacon ? `Working: ${when('beacon')}.` : 'Not seen yet. Open any Jira issue once; it starts working on its own.',
    },
    {
      key: 'view-event',
      label: "Capture by Jira's and Confluence's own view events",
      state: seen['view-event'] ? 'yes' : 'not-yet',
      detail: seen['view-event']
        ? `Working: ${when('view-event')}. Used to corroborate the in-page check; events can arrive up to a few minutes late.`
        : 'Not seen yet. The in-page check records access on its own; events only corroborate it.',
    },
    {
      key: 'live',
      label: 'Live updates in the console',
      state: 'yes',
      detail: 'Changes are pushed as they are recorded. If the push channel is unavailable, the console refreshes every 15 seconds.',
    },
    {
      key: 'confluence',
      label: 'Confluence installed',
      state: confluence ? 'yes' : 'no',
      detail: confluence
        ? 'Pages can be flagged, and pages that link to a flagged incident join its matter.'
        : 'Not installed. Everything in Jira and Jira Service Management works; install the app in Confluence to cover pages.',
    },
    {
      key: 'restrict',
      label: 'Restrict a flagged issue',
      state: 'not-used',
      detail:
        'This build does not change permissions. The Exposure tab lists exactly who can open the work and is not on the list, with the steps to remove them. Applying restrictions needs a paid Jira plan and is planned.',
    },
    {
      key: 'rovo',
      label: 'Ask the ledger in Rovo',
      state: 'not-yet',
      detail:
        'The Insider Ledger agent is included and appears in Rovo chat when Rovo is on for this site. Without Rovo, the same questions are answered in the Spread and time tab.',
    },
  ];
}
