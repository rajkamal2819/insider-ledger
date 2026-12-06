// Forward-only schema migrations, applied with Forge SQL's migration runner.
// The runner records which migrations have run, so ensureSchema() is safe to call at the top of any
// function. See workspace/plan/03_data_model.md sections 3 and 3.11.
//
// Times are stored as CHAR(24) ISO 8601 strings ("2026-11-17T06:40:57.189Z"): they round-trip
// exactly into the hash, and sort correctly as text.

import { migrationRunner } from '@forge/sql';

export const V001_CREATE_ENTRY = `CREATE TABLE IF NOT EXISTS entry (
  matter_id VARCHAR(26) NOT NULL,
  seq INT NOT NULL,
  id VARCHAR(26) NOT NULL,
  type VARCHAR(32) NOT NULL,
  occurred_at CHAR(24) NOT NULL,
  recorded_at CHAR(24) NOT NULL,
  time_basis VARCHAR(16) NOT NULL,
  actor VARCHAR(128) NULL,
  subject VARCHAR(128) NULL,
  item_id VARCHAR(26) NULL,
  payload TEXT NOT NULL,
  source VARCHAR(64) NOT NULL,
  simulated TINYINT NOT NULL,
  prev_hash CHAR(64) NOT NULL,
  hash CHAR(64) NOT NULL,
  PRIMARY KEY (matter_id, seq),
  UNIQUE KEY uq_entry_id (id)
)`;


const T = 'CHAR(24)'; // ISO 8601 time with milliseconds and Z

export const V002_CREATE_MATTER = `CREATE TABLE IF NOT EXISTS matter (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  codename VARCHAR(80) NOT NULL,
  template VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL,
  close_state VARCHAR(16) NOT NULL DEFAULT 'none',
  anchor_state VARCHAR(16) NOT NULL DEFAULT 'none',
  description VARCHAR(500) NULL,
  root_item_id VARCHAR(26) NULL,
  inherit TINYINT NOT NULL DEFAULT 1,
  obtained_basis VARCHAR(16) NOT NULL DEFAULT 'first_open',
  identified_at ${T} NOT NULL,
  created_by VARCHAR(128) NOT NULL,
  created_at ${T} NOT NULL,
  disclosed_at ${T} NULL,
  disclosed_ref VARCHAR(200) NULL,
  closed_at ${T} NULL,
  closed_by VARCHAR(128) NULL,
  seal_hash CHAR(64) NULL,
  sealed_at ${T} NULL,
  entry_count INT NULL,
  is_demo TINYINT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_matter_codename (codename)
)`;

export const V003_CREATE_ITEM = `CREATE TABLE IF NOT EXISTS item (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  matter_id VARCHAR(26) NOT NULL,
  product VARCHAR(16) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  external_id VARCHAR(64) NOT NULL,
  active_key VARCHAR(96) NULL,
  item_key VARCHAR(64) NULL,
  title VARCHAR(500) NULL,
  url_path VARCHAR(500) NULL,
  origin VARCHAR(16) NOT NULL,
  inherited_from VARCHAR(26) NULL,
  inherited_via VARCHAR(16) NULL,
  added_by VARCHAR(128) NULL,
  added_at ${T} NOT NULL,
  restricted_state VARCHAR(16) NOT NULL DEFAULT 'none',
  released_at ${T} NULL,
  removed_at ${T} NULL,
  UNIQUE KEY uq_item_active (active_key),
  KEY ix_item_matter (matter_id)
)`;

export const V004_CREATE_PERSON = `CREATE TABLE IF NOT EXISTS person (
  account_id VARCHAR(128) NOT NULL PRIMARY KEY,
  display_name VARCHAR(200) NULL,
  kind VARCHAR(16) NOT NULL,
  job_function VARCHAR(200) NULL,
  updated_at ${T} NOT NULL
)`;

export const V005_CREATE_GUARD = `CREATE TABLE IF NOT EXISTS first_access_guard (
  matter_id VARCHAR(26) NOT NULL,
  account_id VARCHAR(128) NOT NULL,
  claimed_at ${T} NOT NULL,
  entry_seq INT NULL,
  PRIMARY KEY (matter_id, account_id)
)`;

export const V006_CREATE_MEMBERSHIP = `CREATE TABLE IF NOT EXISTS membership (
  matter_id VARCHAR(26) NOT NULL,
  account_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL,
  notified_at ${T} NULL,
  notified_via VARCHAR(32) NULL,
  introduced_by VARCHAR(128) NULL,
  first_access_at ${T} NULL,
  first_access_item_id VARCHAR(26) NULL,
  first_access_basis VARCHAR(32) NULL,
  access_sources VARCHAR(32) NULL,
  can_open TINYINT NULL,
  reason VARCHAR(500) NULL,
  reason_by VARCHAR(128) NULL,
  reason_at ${T} NULL,
  ack_at ${T} NULL,
  ack_text_version CHAR(64) NULL,
  ended_at ${T} NULL,
  ended_basis VARCHAR(32) NULL,
  ended_confirmed_by VARCHAR(128) NULL,
  unexplained TINYINT NOT NULL DEFAULT 0,
  unexplained_outcome VARCHAR(500) NULL,
  agent_checkins INT NOT NULL DEFAULT 0,
  simulated TINYINT NOT NULL DEFAULT 0,
  last_seq INT NOT NULL,
  PRIMARY KEY (matter_id, account_id),
  KEY ix_membership_account (account_id)
)`;

export const V007_CREATE_EDGE = `CREATE TABLE IF NOT EXISTS edge (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  matter_id VARCHAR(26) NOT NULL,
  from_account VARCHAR(128) NULL,
  to_account VARCHAR(128) NOT NULL,
  via VARCHAR(32) NOT NULL,
  item_id VARCHAR(26) NULL,
  occurred_at ${T} NOT NULL,
  reason VARCHAR(500) NULL,
  entry_seq INT NOT NULL,
  KEY ix_edge_matter (matter_id)
)`;

export const V008_CREATE_EVIDENCE = `CREATE TABLE IF NOT EXISTS evidence (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  matter_id VARCHAR(26) NOT NULL,
  item_id VARCHAR(26) NOT NULL,
  account_id VARCHAR(128) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  occurred_at ${T} NOT NULL,
  received_at ${T} NOT NULL,
  detail TEXT NULL,
  dedupe_key VARCHAR(255) NOT NULL,
  simulated TINYINT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_evidence_dedupe (dedupe_key),
  KEY ix_evidence_matter_account (matter_id, account_id)
)`;

export const V009_CREATE_SUGGESTION = `CREATE TABLE IF NOT EXISTS suggestion (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  product VARCHAR(16) NOT NULL,
  external_id VARCHAR(64) NOT NULL,
  item_key VARCHAR(64) NULL,
  reasons TEXT NOT NULL,
  score INT NOT NULL,
  status VARCHAR(16) NOT NULL,
  created_at ${T} NOT NULL,
  decided_by VARCHAR(128) NULL,
  decided_at ${T} NULL,
  decision_note VARCHAR(500) NULL,
  KEY ix_suggestion_item (product, external_id)
)`;

export const V011_CREATE_REASON_PROMPT = `CREATE TABLE IF NOT EXISTS reason_prompt (
  id VARCHAR(26) NOT NULL PRIMARY KEY,
  matter_id VARCHAR(26) NOT NULL,
  from_account VARCHAR(128) NOT NULL,
  to_account VARCHAR(128) NOT NULL,
  created_at ${T} NOT NULL,
  answered_at ${T} NULL,
  UNIQUE KEY uq_reason_prompt (matter_id, from_account, to_account)
)`;

// Proposed end time per person while a matter is disclosed (F9). Officer-editable working data, not the record:
// the record is the ACCESS_CEASED entry the close job writes from it.
export const V012_CREATE_END_PROPOSAL = `CREATE TABLE IF NOT EXISTS end_proposal (
  matter_id VARCHAR(26) NOT NULL,
  account_id VARCHAR(128) NOT NULL,
  proposed_at ${T} NOT NULL,
  basis VARCHAR(32) NOT NULL,
  detected TINYINT NOT NULL DEFAULT 0,
  adjusted_by VARCHAR(128) NULL,
  note VARCHAR(500) NULL,
  created_at ${T} NOT NULL,
  PRIMARY KEY (matter_id, account_id)
)`;

// Loss of access found by the hourly re-check (F7). A proposal until an officer confirms it.
export const V013_CREATE_ACCESS_LOSS = `CREATE TABLE IF NOT EXISTS access_loss (
  matter_id VARCHAR(26) NOT NULL,
  account_id VARCHAR(128) NOT NULL,
  detected_at ${T} NOT NULL,
  status VARCHAR(16) NOT NULL,
  decided_by VARCHAR(128) NULL,
  decided_at ${T} NULL,
  PRIMARY KEY (matter_id, account_id)
)`;

export const V010_INDEX_ENTRY = `CREATE INDEX ix_entry_matter_subject ON entry (matter_id, subject)`;

const runner = migrationRunner
  .enqueue('v001_create_entry', V001_CREATE_ENTRY)
  .enqueue('v002_create_matter', V002_CREATE_MATTER)
  .enqueue('v003_create_item', V003_CREATE_ITEM)
  .enqueue('v004_create_person', V004_CREATE_PERSON)
  .enqueue('v005_create_first_access_guard', V005_CREATE_GUARD)
  .enqueue('v006_create_membership', V006_CREATE_MEMBERSHIP)
  .enqueue('v007_create_edge', V007_CREATE_EDGE)
  .enqueue('v008_create_evidence', V008_CREATE_EVIDENCE)
  .enqueue('v009_create_suggestion', V009_CREATE_SUGGESTION)
  .enqueue('v010_index_entry_subject', V010_INDEX_ENTRY)
  .enqueue('v011_create_reason_prompt', V011_CREATE_REASON_PROMPT)
  .enqueue('v012_create_end_proposal', V012_CREATE_END_PROPOSAL)
  .enqueue('v013_create_access_loss', V013_CREATE_ACCESS_LOSS)
  .enqueue('v014_matter_anchor_detail', `ALTER TABLE matter ADD COLUMN anchor_detail VARCHAR(500) NULL`)
  // Claims for queue job steps, so a redelivered or concurrent step runs once.
  .enqueue('v015_create_job_step', `CREATE TABLE IF NOT EXISTS job_step (job_key VARCHAR(120) NOT NULL PRIMARY KEY, claimed_at CHAR(24) NOT NULL)`)
  // How recording ended: 'announced' (a public announcement) or 'stood-down' (closed without one; the reason is in disclosed_ref).
  .enqueue('v016_matter_end_kind', `ALTER TABLE matter ADD COLUMN end_kind VARCHAR(16) NULL`)
  // People outside Atlassian: the firm they work for and a work phone, for the insider-list export.
  .enqueue('v017_person_firm', `ALTER TABLE person ADD COLUMN firm VARCHAR(200) NULL`)
  .enqueue('v018_person_work_phone', `ALTER TABLE person ADD COLUMN work_phone VARCHAR(60) NULL`)
  // A detected loss of access, kept beside the proposed end time as a note (the end defaults to the announcement).
  .enqueue('v019_end_proposal_lost_at', `ALTER TABLE end_proposal ADD COLUMN lost_at CHAR(24) NULL`)
  // The Jira issue that keeps a sealed matter's files, so they outlive the app.
  .enqueue('v020_matter_archive_key', `ALTER TABLE matter ADD COLUMN archive_key VARCHAR(64) NULL`)
  // Daily anchors while a matter is open (the last anchored entry), and when the sealed files were attached.
  .enqueue('v021_matter_heartbeat_at', `ALTER TABLE matter ADD COLUMN heartbeat_at CHAR(24) NULL`)
  .enqueue('v022_matter_heartbeat_seq', `ALTER TABLE matter ADD COLUMN heartbeat_seq INT NULL`)
  .enqueue('v023_matter_archived_at', `ALTER TABLE matter ADD COLUMN archived_at CHAR(24) NULL`);

let applied: Promise<string[]> | null = null;

/** Applies pending migrations once per function instance. */
export function ensureSchema(): Promise<string[]> {
  if (!applied) {
    applied = runner.run().catch((err: unknown) => {
      applied = null;
      throw err;
    });
  }
  return applied;
}

export async function listMigrations(): Promise<string[]> {
  const done = await migrationRunner.list();
  return done.map((m) => m.name);
}
