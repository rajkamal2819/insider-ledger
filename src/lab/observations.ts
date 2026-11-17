// Turns raw view events and beacon calls into Lab records. Pure functions, unit tested.

import { delayBetween, type LabRecord } from './log';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

function shapeOf(event: unknown, context: unknown): string {
  const e = isObj(event) ? Object.keys(event).sort().join(',') : '';
  const c = isObj(context) ? Object.keys(context).sort().join(',') : '';
  return `event[${e}] context[${c}]`;
}

/** Looks for a source timestamp in the places the docs and earlier notes mention. */
function sourceTimeOf(event: Obj, context: unknown): string | null {
  const candidates: unknown[] = [event.eventCreatedDate, event.timestamp];
  if (isObj(context)) candidates.push(context.timestamp, context.eventTimestamp);
  for (const c of candidates) {
    if (typeof c === 'string' && !Number.isNaN(Date.parse(c))) return new Date(c).toISOString();
    if (typeof c === 'number' && c > 1e12) return new Date(c).toISOString(); // epoch milliseconds
    if (typeof c === 'number' && c > 1e9) return new Date(c * 1000).toISOString(); // epoch seconds
    if (typeof c === 'string' && /^\d{10,13}$/.test(c)) {
      const n = Number(c);
      return new Date(n > 1e12 ? n : n * 1000).toISOString();
    }
  }
  return null;
}

export function fromViewEvent(event: unknown, context: unknown, receivedAt: string): LabRecord {
  const e: Obj = isObj(event) ? event : {};
  const name = str(e.eventType) ?? 'unknown-event';
  const issue = isObj(e.issue) ? e.issue : null;
  const content = isObj(e.content) ? e.content : null;
  const user = isObj(e.user) ? e.user : null;
  const sourceTime = sourceTimeOf(e, context);
  return {
    kind: 'event',
    name,
    product: name.startsWith('avi:jira:') ? 'jira' : name.startsWith('avi:confluence:') ? 'confluence' : 'unknown',
    itemId: str(issue?.id) ?? str(content?.id),
    itemKey: str(issue?.key) ?? str(content?.title),
    accountId: str(e.atlassianId) ?? str(user?.accountId),
    sourceTime,
    receivedAt,
    delayMs: delayBetween(sourceTime, receivedAt),
    shape: shapeOf(event, context),
  };
}

/** Builds a record from a resolver's context, which Forge guarantees cannot be altered by the browser. */
export function fromBeacon(context: unknown, receivedAt: string): LabRecord {
  const c: Obj = isObj(context) ? context : {};
  const ext: Obj = isObj(c.extension) ? c.extension : {};
  const type = str(ext.type) ?? 'unknown-module';
  const issue = isObj(ext.issue) ? ext.issue : null;
  const content = isObj(ext.content) ? ext.content : null;
  return {
    kind: 'beacon',
    name: type,
    product: type.startsWith('jira:') ? 'jira' : type.startsWith('confluence:') ? 'confluence' : 'unknown',
    itemId: str(issue?.id) ?? str(content?.id),
    itemKey: str(issue?.key) ?? null,
    accountId: str(c.accountId),
    sourceTime: null,
    receivedAt,
    delayMs: null,
    shape: shapeOf({}, { ...c, extension: Object.keys(ext).sort().join('|') }),
  };
}
