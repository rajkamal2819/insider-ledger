// Types for the hash-chained ledger. See workspace/plan/03_data_model.md section 3.4 and 4.

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export const ENTRY_TYPES = [
  'MATTER_OPENED',
  'ITEM_FLAGGED',
  'ITEM_INHERITED',
  'ITEM_REMOVED',
  'ITEM_RELEASED',
  'ACCESS_BACKFILLED',
  'INTRODUCED',
  'ACCESS_FIRST',
  'REASON_GIVEN',
  'ACKNOWLEDGED',
  'AGENT_CHECKIN',
  'UNEXPLAINED_FLAGGED',
  'UNEXPLAINED_RESOLVED',
  'EXPOSURE_SNAPSHOT',
  'ITEM_RESTRICTED',
  'RESTRICT_RECOMMENDED',
  'ACCESS_GRANTED',
  'RESTRICTION_REMOVED',
  'MATTER_DISCLOSED',
  'MATTER_STOOD_DOWN',
  'ACCESS_CEASED',
  'SEALED',
  'AMENDMENT',
  'NOTE',
  'DRAFT_SIGNED',
  'REMINDER_SENT',
  'SETTING_CHANGED',
  'ATTESTED',
] as const;

export type EntryType = (typeof ENTRY_TYPES)[number];

export const TIME_BASES = [
  'event',
  'beacon',
  'action',
  'history',
  'detected',
  'declared',
  'scenario',
] as const;

export type TimeBasis = (typeof TIME_BASES)[number];

/** What a caller supplies to append an entry. The ledger assigns seq, hashes and recorded_at. */
export interface EntryInput {
  id: string;
  type: EntryType;
  occurred_at: string;
  time_basis: TimeBasis;
  actor: string | null;
  subject: string | null;
  item_id: string | null;
  payload: JsonObject;
  source: string;
  simulated: boolean;
}

/** A stored chain entry. Field names match the `entry` table. */
export interface Entry extends EntryInput {
  matter_id: string;
  seq: number;
  recorded_at: string;
  prev_hash: string;
  hash: string;
}
