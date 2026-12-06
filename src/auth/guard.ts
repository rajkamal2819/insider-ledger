// Who may do what. Identity always comes from the resolver context (secure), never from the payload.
// Compliance officers are a configured list of account IDs. The first site admin to open the console
// on a site with no officers becomes the first officer, which makes solo use and judging work.
// See workspace/plan/02_architecture.md section 6.

import { kvs } from '@forge/kvs';
import { isJiraAdmin } from '../platform/jira';
import { errText } from '../util/log';
import { logSetting } from '../setup/settingsLog';

const KEY = 'config-compliance';

export interface ComplianceConfig {
  officers: string[];
}

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
}

export async function getConfig(): Promise<ComplianceConfig> {
  const v = (await kvs.get(KEY)) as ComplianceConfig | undefined;
  return { officers: Array.isArray(v?.officers) ? v!.officers : [] };
}

export async function isOfficer(accountId: string | undefined): Promise<boolean> {
  if (!accountId) return false;
  return (await getConfig()).officers.includes(accountId);
}

/**
 * Returns whether the caller is an officer. If no officer is configured yet and the caller is a Jira
 * admin (by Jira group membership, checked as the app), makes them the first one.
 */
export async function resolveOfficer(accountId: string | undefined): Promise<{ officer: boolean; bootstrapped: boolean }> {
  if (!accountId) return { officer: false, bootstrapped: false };
  const cfg = await getConfig();
  if (cfg.officers.includes(accountId)) return { officer: true, bootstrapped: false };
  if (cfg.officers.length > 0) return { officer: false, bootstrapped: false };
  let admin = false;
  try {
    admin = await isJiraAdmin(accountId);
  } catch (err) {
    console.warn('guard: admin check failed', errText(err));
    admin = false;
  }
  if (!admin) return { officer: false, bootstrapped: false };
  await kvs.set(KEY, { officers: [accountId] });
  await logSetting(accountId, 'first-officer', accountId);
  return { officer: true, bootstrapped: true };
}

export async function requireOfficer(accountId: string | undefined): Promise<string> {
  if (!accountId || !(await isOfficer(accountId))) throw new ForbiddenError('This action is for compliance officers.');
  return accountId;
}

export async function addOfficer(accountId: string): Promise<string[]> {
  const cfg = await getConfig();
  if (!cfg.officers.includes(accountId)) cfg.officers.push(accountId);
  await kvs.set(KEY, { officers: cfg.officers.slice(0, 50) });
  return cfg.officers;
}

/** Removes an officer. The last officer cannot be removed, so the console never locks everyone out. */
export async function removeOfficer(accountId: string): Promise<{ ok: boolean; officers: string[] }> {
  const cfg = await getConfig();
  const next = cfg.officers.filter((o) => o !== accountId);
  if (next.length === 0) return { ok: false, officers: cfg.officers };
  await kvs.set(KEY, { officers: next });
  return { ok: true, officers: next };
}
