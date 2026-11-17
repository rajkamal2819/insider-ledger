// Canonical JSON for hashing. The rule is published with the verifier so anyone can recompute it:
// keys sorted (by UTF-16 code unit order, as JavaScript sorts strings), no whitespace, UTF-8,
// integers only, null for absent values, times as ISO 8601 with milliseconds and "Z".
// See workspace/plan/03_data_model.md section 4.2.

import type { Entry, JsonValue } from './types';

const ISO_MS_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export class CanonicalError extends Error {}

export function canonicalJson(value: JsonValue): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) {
        throw new CanonicalError(`only safe integers are allowed, got ${value}`);
      }
      return String(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return '[' + value.map(canonicalJson).join(',') + ']';
      }
      const keys = Object.keys(value).sort();
      const parts: string[] = [];
      for (const key of keys) {
        const v = value[key];
        if (v === undefined) {
          throw new CanonicalError(`undefined value for key "${key}"; use null`);
        }
        parts.push(JSON.stringify(key) + ':' + canonicalJson(v));
      }
      return '{' + parts.join(',') + '}';
    }
    default:
      throw new CanonicalError(`unsupported type ${typeof value}`);
  }
}

export function assertIsoMsZ(name: string, value: string): void {
  if (!ISO_MS_Z.test(value) || Number.isNaN(Date.parse(value))) {
    throw new CanonicalError(`${name} must be ISO 8601 with milliseconds and Z, got "${value}"`);
  }
}

/** The fields that are hashed, in a form ready for canonicalJson. prev_hash and hash are excluded. */
export function hashedFields(entry: Omit<Entry, 'prev_hash' | 'hash'>): JsonValue {
  assertIsoMsZ('occurred_at', entry.occurred_at);
  assertIsoMsZ('recorded_at', entry.recorded_at);
  return {
    matter_id: entry.matter_id,
    seq: entry.seq,
    id: entry.id,
    type: entry.type,
    occurred_at: entry.occurred_at,
    recorded_at: entry.recorded_at,
    time_basis: entry.time_basis,
    actor: entry.actor,
    subject: entry.subject,
    item_id: entry.item_id,
    payload: entry.payload,
    source: entry.source,
    simulated: entry.simulated,
  };
}

export function canonicalEntry(entry: Omit<Entry, 'prev_hash' | 'hash'>): string {
  return canonicalJson(hashedFields(entry));
}
