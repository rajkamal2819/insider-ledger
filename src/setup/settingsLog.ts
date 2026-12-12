// The settings history (F10): every change to who the compliance officers are, the company details used in exports
// and the app's switches is an entry in its own hash chain, kept like a matter's record and checked the same way.
// Exports carry the changes made while the matter was open.

import { kvs } from '@forge/kvs';
import { record, store } from '../ledger/service';
import type { Entry, JsonObject } from '../ledger/types';
import { verifyChain } from '../ledger/verify';
import { errText } from '../util/log';

/** The settings chain's id. It is not a matter: no matter row has it, so it never appears in the matter list. */
export const SETTINGS_CHAIN = 'settings-log';

export type SettingChange = 'first-officer' | 'officer-added' | 'officer-removed' | 'company' | 'page-links' | 'archive-project';

/** Appends a settings change. A failure is logged and never blocks the change itself. */
export async function logSetting(actor: string | null, change: SettingChange, subject: string | null = null, detail: JsonObject = {}): Promise<void> {
  try {
    await record(SETTINGS_CHAIN, { type: 'SETTING_CHANGED', time_basis: 'action', actor, subject, payload: { change, ...detail }, source: 'user-action' });
  } catch (err) {
    console.error('settings log: append failed', errText(err));
  }
}

export async function settingsHistory(): Promise<{ entries: Entry[]; intact: boolean }> {
  const entries = await store.readChain(SETTINGS_CHAIN);
  return { entries, intact: historyIntact(entries) };
}

/** Pure: whether the settings chain checks out. An empty chain has nothing to check, so it is intact. */
export function historyIntact(entries: Entry[]): boolean {
  return entries.length === 0 || verifyChain(SETTINGS_CHAIN, entries).ok;
}

/** Pure: the settings changes recorded up to a time (for an export: up to the seal, or now). */
export function settingsUpTo(entries: Entry[], until: string): Entry[] {
  return entries.filter((e) => e.recorded_at <= until);
}

// ---------- the app's switches ----------

const SETTINGS_KEY = 'config-settings';

export interface AppSettings {
  /** A Confluence page created or edited to link to a flagged root issue joins its matter (reads page text). */
  pageLinks: boolean;
  /** The Jira project where each sealed matter's files are kept, so they outlive the app. */
  archiveProject: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = { pageLinks: true, archiveProject: null };

export async function getSettings(): Promise<AppSettings> {
  const v = (await kvs.get(SETTINGS_KEY)) as Partial<AppSettings> | undefined;
  return {
    pageLinks: typeof v?.pageLinks === 'boolean' ? v.pageLinks : DEFAULT_SETTINGS.pageLinks,
    archiveProject: typeof v?.archiveProject === 'string' && v.archiveProject ? v.archiveProject : null,
  };
}

export async function setArchiveProject(actor: string, key: string | null): Promise<AppSettings> {
  const cur = await getSettings();
  if (cur.archiveProject === key) return cur;
  const next = { ...cur, archiveProject: key };
  await kvs.set(SETTINGS_KEY, next);
  await logSetting(actor, 'archive-project', null, { project: key });
  return next;
}

export async function setPageLinks(actor: string, on: boolean): Promise<AppSettings> {
  const cur = await getSettings();
  if (cur.pageLinks === on) return cur;
  const next = { ...cur, pageLinks: on };
  await kvs.set(SETTINGS_KEY, next);
  await logSetting(actor, 'page-links', null, { on });
  return next;
}
