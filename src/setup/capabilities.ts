// What this site can do, stated neutrally, and what the app does instead when the answer is no (F10 setup).
// Capture paths are reported from what the app has actually seen on this site, not assumed.

import { kvs } from '@forge/kvs';
import { confluenceAvailable } from '../platform/confluence';
import { errText } from '../util/log';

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
    console.warn('capabilities: could not record', path, errText(err));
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
  const when = (k: string) => (seen[k] ? `${seen[k].slice(0, 16).replace('T', ' ')} UTC` : '');
  return [
    {
      key: 'beacon',
      label: 'Capture on open',
      state: seen.beacon ? 'yes' : 'not-yet',
      detail: seen.beacon ? `Working since ${when('beacon')}.` : 'Open any Jira issue once to start it.',
    },
    {
      key: 'view-event',
      label: 'View events',
      state: seen['view-event'] ? 'yes' : 'not-yet',
      detail: seen['view-event'] ? `Working since ${when('view-event')}. They corroborate each open.` : 'Not seen yet. Capture on open works without them.',
    },
    {
      key: 'live',
      label: 'Live updates',
      state: 'yes',
      detail: 'On. Falls back to a refresh every 15 seconds.',
    },
    {
      key: 'confluence',
      label: 'Confluence',
      state: confluence ? 'yes' : 'no',
      detail: confluence ? 'Pages can be flagged, and pages that link to a flagged incident join it.' : 'Not installed. Jira works on its own.',
    },
    {
      key: 'restrict',
      label: 'Restrict access',
      state: 'not-used',
      detail: 'Not in this build. The Exposure tab lists who to remove.',
    },
    {
      key: 'rovo',
      label: 'Rovo agent',
      state: 'not-yet',
      detail: 'Appears in Rovo chat when Rovo is on for this site.',
    },
    {
      key: 'mcp',
      label: 'Agent check-ins (MCP)',
      state: 'not-yet',
      detail: 'Off until a site admin enables the tools under Connected apps.',
    },
  ];
}
