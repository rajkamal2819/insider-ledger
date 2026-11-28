// Logging without personal data. App logs are readable by the app's developer, so they must never say who did
// what or which customer work is flagged: no account IDs, emails, names, codenames or issue keys.

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const ACCOUNT_ID = /\b\d{6}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LEGACY_ACCOUNT_ID = /\b[0-9a-f]{24}\b/gi;

/** Pure: replaces emails and Atlassian account IDs in a string. */
export function redact(s: string): string {
  return s.replace(EMAIL, '[email]').replace(ACCOUNT_ID, '[account]').replace(LEGACY_ACCOUNT_ID, '[account]');
}

/** An error as one short, redacted line for the logs. */
export function errText(err: unknown): string {
  let raw: string;
  if (err instanceof Error) raw = `${err.name}: ${err.message}`;
  else if (typeof err === 'string') raw = err;
  else {
    try {
      raw = JSON.stringify(err);
    } catch {
      raw = String(err);
    }
  }
  return redact(raw ?? '').slice(0, 300);
}
