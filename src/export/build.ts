// Builds the three export files (F9): the insider list (CSV, template columns), the evidence file (JSON,
// everything a verifier needs) and the summary (a self-contained HTML page to print or file). Pure.

import type { Entry } from '../ledger/types';
import type { Membership } from '../ledger/projection';
import { EVIDENCE_FORMAT } from '../verifier/core';
import type { EvidenceLike } from '../ledger/evidence';
import { spreadTree, type SpreadRow } from '../queries/spread';
import { TEMPLATES, type ColumnSource, type ExportTemplate } from './templates';
import { beganAfterEnd } from '../lifecycle/endTimes';
import { attestationLine, latestAttestation } from '../lifecycle/channels';

export interface ExportInput {
  matter: {
    id: string;
    codename: string;
    description: string | null;
    template: string;
    status: string;
    identified_at: string;
    disclosed_at: string | null;
    disclosed_ref: string | null;
    /** 'stood-down' when the matter closed without an announcement; disclosed_ref then holds the reason. */
    end_kind?: string | null;
    seal_hash: string | null;
    sealed_at: string | null;
    is_demo: boolean;
    anchor: string | null;
  };
  company: { name: string; address: string };
  items: { id: string; product: string; key: string | null; title: string | null; origin: string }[];
  members: (Membership & { display_name: string; job_function?: string | null; work_phone?: string | null })[];
  names: Record<string, string>;
  entries: Entry[];
  evidence: EvidenceLike[];
  /** The settings history up to the seal: who could act as an officer, and other setting changes. */
  settings?: { intact: boolean; entries: Entry[] };
  /** Set when the export shows the list as the record stood at a past time: the first `count` entries. */
  prefix?: { asOf: string; count: number; lastHash: string | null; total: number };
  generatedAt: string;
  appVersion: string;
  limitation: string;
}

export const CANONICAL_RULE =
  'hash(n) = SHA-256(prev_hash + "\\n" + canonical(entry n)); prev_hash(1) = SHA-256("insider-ledger/v1/" + matter_id). ' +
  'canonical = JSON with keys sorted, no whitespace, UTF-8, integers only, null for absent values, times as ISO 8601 with milliseconds and Z. ' +
  'Hashed fields: matter_id, seq, id, type, occurred_at, recorded_at, time_basis, actor, subject, item_id, payload, source, simulated. ' +
  'The SEALED entry carries evidence_digest = SHA-256 over canonical(evidence row) + "\\n" for every evidence row with id <= evidence_max_id, in id order.';

const SAMPLE_LINE = 'SAMPLE INCIDENT: simulated people and scripted times. This is not a real insider list.';

export function utc(iso: string | null | undefined): string {
  if (!iso) return '';
  return `${iso.slice(0, 10)}, ${iso.slice(11, 16)}`;
}

/** Best-effort split of a display name. Always marked for review in the notes column. */
export function splitName(display: string): { first: string; last: string } {
  const parts = display.replace(/\(simulated\)/i, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] ?? '', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}

/** CSV cell: quoted when needed, and neutralised if a spreadsheet would read it as a formula. */
export function csvCell(v: string): string {
  let s = v ?? '';
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const VIA: Record<string, string> = {
  'comment-mention': 'mentioned in a comment',
  mention: 'mentioned in the description',
  assign: 'assigned the work',
  assignee: 'assigned the work',
  manual: 'added by a compliance officer',
  outside: 'told outside Atlassian',
  'agent-checkin': 'agent check-in',
};

const BASIS: Record<string, string> = {
  flagged: 'flagged the matter',
  opened: 'opened a flagged item',
  reporter: 'reported the issue before it was flagged',
  assignee: 'was assigned the issue before it was flagged',
  commenter: 'commented on the issue before it was flagged',
  editor: 'edited the item before it was flagged',
  author: 'wrote the page before it was flagged',
  told: 'from when they were told',
};

export function reasonText(m: ExportInput['members'][number], names: Record<string, string>): string {
  const parts: string[] = [];
  if (m.job_function) parts.push(m.job_function);
  if (m.introduced_by) {
    const by = names[m.introduced_by] ?? 'another person';
    parts.push(`Brought in by ${by}, ${VIA[m.notified_via ?? ''] ?? m.notified_via ?? 'introduced'}${m.reason ? `: ${m.reason.replace(/\.$/, '')}` : ''}`);
  } else if (m.reason) {
    parts.push(m.reason.replace(/\.$/, ''));
  }
  if (m.first_access_basis) parts.push(`Access: ${BASIS[m.first_access_basis] ?? m.first_access_basis}`);
  else parts.push('Notified; no recorded open');
  if (!m.introduced_by && m.first_access_basis === 'opened') parts.push('No recorded introduction');
  return parts.join('. ') + '.';
}

function firstEntry(entries: Entry[], subject: string, types: string[]): Entry | undefined {
  return entries.find((e) => e.subject === subject && types.includes(e.type));
}

function cellFor(src: ColumnSource, m: ExportInput['members'][number], names: Record<string, string>): string {
  const n = splitName(m.display_name);
  switch (src) {
    case 'first_names':
      return n.first;
    case 'surnames':
      return n.last;
    case 'function_and_reason':
      return reasonText(m, names);
    case 'professional_phone':
      return m.work_phone ?? '';
    case 'obtained':
      return utc(m.first_access_at ?? m.notified_at);
    case 'ceased':
      return utc(m.ended_at);
    default:
      return '';
  }
}

/** Entry types that change what the list says. Seals, snapshots and notes do not. */
const LIST_CHANGES = new Set(['MATTER_OPENED', 'INTRODUCED', 'ACCESS_FIRST', 'ACCESS_BACKFILLED', 'REASON_GIVEN', 'ACCESS_CEASED', 'AMENDMENT']);

/**
 * When the list itself last changed: the newest list-changing entry, by when it was recorded. A sample incident's
 * scripted clock runs ahead of real time, so there a change counts at its scripted time when that is later;
 * otherwise the list would say it was last updated before the times it lists.
 */
export function lastListUpdate(entries: Entry[], fallback: string, scripted = false): string {
  let t = '';
  for (const e of entries) {
    if (!LIST_CHANGES.has(e.type)) continue;
    const at = scripted && e.occurred_at > e.recorded_at ? e.occurred_at : e.recorded_at;
    if (at > t) t = at;
  }
  return t || fallback;
}

/** Where a time came from, in the words the screens use. Unknown values are shown as stored. */
const BASIS_WORDS: Record<string, string> = {
  event: 'Jira or Confluence event',
  beacon: 'in-page check',
  action: 'action in the app',
  history: 'item history',
  detected: 'detected',
  declared: 'declared',
  scenario: 'scripted',
};

export function basisText(timeBasis: string): string {
  return BASIS_WORDS[timeBasis] ?? timeBasis;
}

/** A person's status in the words the register uses; the evidence file keeps the stored codes. */
const STATUS_WORDS: Record<string, string> = {
  notified: 'Notified',
  pending_ack: 'Pending acknowledgment',
  active: 'Active',
  ended: 'Ended',
};

export function statusText(status: string): string {
  return STATUS_WORDS[status] ?? status;
}

/** The people the list shows, and how many are in the record only because their access began after it ended. */
export function listedMembers(x: ExportInput): { listed: ExportInput['members']; afterEnd: number } {
  const stoppedAt = x.matter.disclosed_at;
  const listed = x.members.filter((m) => !beganAfterEnd(m, stoppedAt));
  return { listed, afterEnd: x.members.length - listed.length };
}

function afterEndText(x: ExportInput, n: number): string {
  const when = x.matter.end_kind === 'stood-down' ? 'recording stopped' : 'it was announced';
  return `${n} ${n === 1 ? 'person' : 'people'} first had access at or after ${utc(x.matter.disclosed_at)} UTC, when ${when}. They are in the record and the evidence file, not on this list.`;
}

/** The blind-spot sign-off line of the export: who answered for the channels the app cannot see, and how. */
export function signOffText(x: ExportInput): string {
  const e = latestAttestation(x.entries);
  if (!e) return 'Not signed off';
  const by = e.actor ? (x.names[e.actor] ?? 'an officer') : 'an officer';
  const note = (e.payload as { note?: string | null }).note;
  return `${utc(e.occurred_at)} UTC by ${by}: ${attestationLine(e)}${note ? `. Note: ${note}` : ''}`;
}

/** Pure: the entries recorded up to a time, and the hash a checker compares with the full record. */
export function prefixOf(entries: Entry[], asOf: string): { entries: Entry[]; count: number; lastHash: string | null } {
  const kept = entries.filter((e) => e.recorded_at <= asOf);
  return { entries: kept, count: kept.length, lastHash: kept.length ? kept[kept.length - 1].hash : null };
}

/** Pure: when the information was identified, as the record said at the end of these entries. */
export function identifiedFrom(entries: Entry[], fallback: string): string {
  let at = fallback;
  for (const e of entries) {
    const p = e.payload as { identified_at?: unknown; kind?: unknown; to?: unknown };
    if (e.type === 'MATTER_OPENED' && typeof p.identified_at === 'string') at = p.identified_at;
    if (e.type === 'AMENDMENT' && p.kind === 'identified-at' && typeof p.to === 'string') at = p.to;
  }
  return at;
}

function prefixText(x: ExportInput): string {
  const p = x.prefix!;
  return `The list as the record stood at ${utc(p.asOf)} UTC: entries 1–${p.count} of ${p.total}. Entry ${p.count} has the hash ${p.lastHash ?? '(none)'}; in the full evidence file, entry ${p.count} must have this same hash.`;
}

/** The announcement line of the export, or why there was none. */
export function announcementText(x: ExportInput): string {
  const m = x.matter;
  if (m.end_kind === 'stood-down') return `None. Closed without an announcement at ${utc(m.disclosed_at)} UTC${m.disclosed_ref ? `: ${m.disclosed_ref}` : ''}`;
  return `${utc(m.disclosed_at)}${m.disclosed_ref ? ` (${m.disclosed_ref})` : ''}`;
}

function timelineEnd(x: ExportInput): string {
  const m = x.matter;
  if (m.end_kind === 'stood-down') return `Closed without an announcement ${utc(m.disclosed_at)} UTC${m.disclosed_ref ? ` (${m.disclosed_ref})` : ''}`;
  return `Announced ${utc(m.disclosed_at) || '—'} UTC${m.disclosed_ref ? ` (${m.disclosed_ref})` : ''}`;
}

export function buildInsiderListCsv(x: ExportInput): string {
  const t: ExportTemplate = TEMPLATES[x.matter.template] ?? TEMPLATES.eu_uk_insider_list;
  const lines: string[][] = [];
  if (x.matter.is_demo) lines.push([SAMPLE_LINE]);
  lines.push([t.title]);
  lines.push([t.reference]);
  lines.push(['Issuer', x.company.name || '(set the company name in Insider Ledger setup)']);
  lines.push(['Issuer address', x.company.address || '']);
  const lastUpdate = lastListUpdate(x.entries, x.generatedAt, x.matter.is_demo);
  const { listed, afterEnd } = listedMembers(x);
  lines.push([t.headerFields[0], `${x.matter.codename}${x.matter.description ? `: ${x.matter.description}` : ''}`]);
  lines.push([t.headerFields[1], utc(x.matter.identified_at)]);
  lines.push([t.headerFields[2], utc(lastUpdate)]);
  lines.push([t.headerFields[3], '']);
  lines.push(['Public announcement', announcementText(x)]);
  lines.push(['Channels the app cannot see', signOffText(x)]);
  if (x.prefix) lines.push(['Record as at', prefixText(x)]);
  else lines.push(['Seal (last hash of the record)', x.matter.seal_hash ?? 'not sealed']);
  const notHeld = t.columns.filter((c) => c.notHeld).map((c) => c.header.replace(/\s+\([^)]*\)/g, ''));
  lines.push([
    'Note',
    `Not held in Atlassian and left blank: ${notHeld.join('; ')}. The issuer must complete them from its own records; a work phone typed in for someone outside Atlassian is filled in. Names are split into first and last name on a best-effort basis; check them. Times are UTC. ${x.limitation}`,
  ]);
  if (afterEnd) lines.push(['Not listed', afterEndText(x, afterEnd)]);
  lines.push([]);
  const notes = ['', 'Insider Ledger notes (not part of the template)', 'Time basis: obtained', 'Time basis: ceased', 'Status', 'Simulated', 'Atlassian account ID'];
  lines.push([...t.columns.map((c) => c.header), ...notes]);

  const rows = [...listed].sort((a, b) => ((a.first_access_at ?? a.notified_at ?? '') < (b.first_access_at ?? b.notified_at ?? '') ? -1 : 1));
  for (const m of rows) {
    const obtainedEntry = firstEntry(x.entries, m.account_id, m.first_access_at ? ['ACCESS_FIRST', 'ACCESS_BACKFILLED'] : ['INTRODUCED']);
    const ceasedEntry = firstEntry(x.entries, m.account_id, ['ACCESS_CEASED']);
    const sim = m.simulated || m.account_id.startsWith('sim:');
    lines.push([
      ...t.columns.map((c) => cellFor(c.source, m, x.names)),
      '',
      'Name split: check',
      obtainedEntry ? basisText(obtainedEntry.time_basis) + (m.first_access_at ? '' : ' (notification)') : '',
      ceasedEntry ? `${basisText(ceasedEntry.time_basis)}${(ceasedEntry.payload as { detected?: boolean }).detected ? ' (detected at)' : ''}` : '',
      statusText(m.status),
      sim ? 'SIMULATED' : '',
      sim ? '' : m.account_id.startsWith('ext:') ? 'outside Atlassian' : m.account_id,
    ]);
  }
  if (x.matter.is_demo) lines.push([], [SAMPLE_LINE]);
  // A UTF-8 byte order mark makes spreadsheet programs read accented names correctly.
  return '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function buildEvidenceJson(x: ExportInput): string {
  const file = {
    format: EVIDENCE_FORMAT,
    generated_at: x.generatedAt,
    app_version: x.appVersion,
    sample: x.matter.is_demo ? SAMPLE_LINE : null,
    canonical_rule: CANONICAL_RULE,
    limitation: x.limitation,
    how_to_verify:
      'Open tools/verify.html (or the Verify tab in the app), load this file and type the seal from the Jira comment or issue. Check 1 recomputes every hash; check 2 compares the last hash with the seal you typed; check 3 recomputes the evidence digest.',
    matter: x.matter,
    company: x.company,
    items: x.items,
    names: x.names,
    entries: x.entries,
    evidence: x.evidence,
    settings_history: x.settings
      ? { chain_id: 'settings-log', checks_out: x.settings.intact, note: 'Its own hash chain, by the same rule as the entries above.', entries: x.settings.entries }
      : null,
  };
  return JSON.stringify(file, null, 2);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

const SETTING_TEXT: Record<string, (by: string, who: string, p: Record<string, unknown>) => string> = {
  'first-officer': (_b, who) => `${who} became the first compliance officer (a Jira administrator who opened the app first)`,
  'officer-added': (by, who) => `${by} made ${who} a compliance officer`,
  'officer-removed': (by, who) => `${by} removed ${who} as a compliance officer`,
  company: (by, _w, p) => `${by} set the company details to "${String(p.name ?? '')}"`,
  'page-links': (by, _w, p) => `${by} turned ${p.on === true ? 'on' : 'off'} pages joining a matter by linking to its issue`,
  'archive-project': (by, _w, p) => (p.project ? `${by} chose ${String(p.project)} to keep sealed records` : `${by} stopped keeping sealed records in Jira automatically`),
};

function settingsSection(x: ExportInput): string {
  if (!x.settings?.entries.length) return '';
  const name = (id: string | null) => (id ? (x.names[id] ?? 'someone') : 'the app');
  const li = x.settings.entries
    .map((e) => {
      const f = SETTING_TEXT[String((e.payload as { change?: string }).change)];
      return `<li>${utc(e.occurred_at)} UTC · ${esc(f ? f(name(e.actor), name(e.subject), e.payload as Record<string, unknown>) : 'a setting changed')}</li>`;
    })
    .join('');
  return `<h2>Settings changes up to the seal</h2><p class="muted">${x.settings.intact ? 'The settings history checks out.' : 'The settings history does not check out.'}</p><ul>${li}</ul>`;
}

export function buildSummaryHtml(x: ExportInput): string {
  const sim = (m: { simulated: boolean; account_id: string }) => m.simulated || m.account_id.startsWith('sim:');
  const { listed, afterEnd } = listedMembers(x);
  const rows = [...listed].sort((a, b) => ((a.first_access_at ?? a.notified_at ?? '') < (b.first_access_at ?? b.notified_at ?? '') ? -1 : 1));
  const tree = spreadTree(
    rows.map<SpreadRow>((m) => ({
      account_id: m.account_id,
      display_name: m.display_name,
      status: m.status,
      introduced_by: m.introduced_by,
      notified_at: m.notified_at,
      notified_via: m.notified_via,
      first_access_at: m.first_access_at,
      first_access_basis: m.first_access_basis,
      simulated: sim(m),
    })),
  );
  const real = rows.filter((m) => !sim(m)).length;
  const sample = x.matter.is_demo ? `<div class="banner">${esc(SAMPLE_LINE)}</div>` : '';
  const tr = rows
    .map(
      (m) => `<tr><td>${esc(m.display_name)}${sim(m) ? ' <span class="sim">simulated</span>' : ''}</td><td>${esc(reasonText(m, x.names))}</td><td>${utc(m.first_access_at ?? m.notified_at)}</td><td>${utc(m.ended_at)}</td><td>${esc(statusText(m.status))}</td></tr>`,
    )
    .join('');
  const map = tree
    .map((n) => `<div style="padding-left:${n.depth * 22}px">${n.depth ? '↳ ' : ''}${esc(n.display_name)} <span class="muted">· ${esc(n.origin.replace(/-/g, ' '))}${n.at ? ` · ${utc(n.at)}` : ''}</span></div>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(x.matter.codename)} · Insider Ledger summary</title>
<style>body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#172b4d;max-width:960px;margin:24px auto;padding:0 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px}.muted{color:#626f86}.banner{background:#fff7d6;border:1px solid #f5cd47;padding:8px 12px;margin:12px 0;font-weight:600}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #dcdfe4;text-align:left;padding:6px 8px;vertical-align:top}th{background:#f7f8f9}
.sim{background:#e9f2ff;color:#0055cc;border-radius:3px;padding:0 4px;font-size:11px}code{word-break:break-all;background:#f7f8f9;padding:2px 4px}
.kpis{display:flex;gap:24px;flex-wrap:wrap}.kpis div{min-width:120px}.kpis b{display:block;font-size:22px}</style></head><body>
${sample}${x.prefix ? `<div class="banner">${esc(prefixText(x))}</div>` : ''}<h1>${esc(x.matter.codename)}</h1><div class="muted">${esc(x.company.name || '')} · Insider list summary generated ${utc(x.generatedAt)} UTC</div>
${x.matter.description ? `<p>${esc(x.matter.description)}</p>` : ''}
<div class="kpis"><div><b>${rows.length}</b>people on the list</div><div><b>${real}</b>real</div><div><b>${rows.length - real}</b>simulated</div><div><b>${x.entries.length}</b>record entries</div></div>
<h2>Timeline</h2><p>Identified ${utc(x.matter.identified_at)} UTC · ${esc(timelineEnd(x))} · Sealed ${utc(x.matter.sealed_at) || '—'} UTC</p>
<h2>What the app cannot see</h2><p>${esc(signOffText(x))}</p>
<h2>Register</h2>${afterEnd ? `<p class="muted">${esc(afterEndText(x, afterEnd))}</p>` : ''}<table><thead><tr><th>Name</th><th>Function and reason</th><th>Obtained (UTC)</th><th>Ceased (UTC)</th><th>Status</th></tr></thead><tbody>${tr}</tbody></table>
<h2>How it spread</h2>${map}
<h2>Seal</h2><p>Last hash of the record: <code>${esc(x.matter.seal_hash ?? 'not sealed')}</code></p><p class="muted">${x.matter.anchor ? `A copy of the seal is kept on ${esc(x.matter.anchor)}. ` : ''}To check the evidence file, open it in tools/verify.html and type the seal from Jira.</p>
${settingsSection(x)}<h2>Items</h2><ul>${x.items.map((i) => `<li>${esc(i.key ?? i.product)} · ${esc(i.title ?? '')} <span class="muted">(${esc(i.origin)})</span></li>`).join('')}</ul>
<p class="muted">${esc(x.limitation)} Insider Ledger records access in Atlassian products; it does not give legal advice.</p>${sample}</body></html>`;
}
