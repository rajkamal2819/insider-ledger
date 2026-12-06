// Gathers a matter for export and verification. Verification of the stored record uses the same verifier as
// the offline tool, with the seal read independently from Jira or Confluence (not from the app's database).

import { kvs } from '@forge/kvs';
import { getMatter, getPeople, listItems } from '../db/repo';
import { listEvidence } from '../db/lifecycle';
import { rebuild } from '../ledger/projection';
import { sha256Hex } from '../ledger/hash';
import { store } from '../ledger/service';
import { displayNames } from '../matter/register';
import { FLAG_PROPERTY } from '../matter/constants';
import { LIMITATION_LINE } from '../notice/text';
import { getIssueProperty } from '../platform/jira';
import { getPageProperty } from '../platform/confluence';
import { verifyFile, type EvidenceFile, type VerifyReport } from '../verifier/core';
import { buildEvidenceJson, buildInsiderListCsv, buildSummaryHtml, type ExportInput } from './build';
import { castMember } from '../demo/script';
import { settingsHistory, settingsUpTo } from '../setup/settingsLog';
import { identifiedFrom, prefixOf } from './build';
import { verifyAnchors } from '../lifecycle/heartbeat';
import { getCommentBodies } from '../platform/jira';
import { errText } from '../util/log';
import { isOutsideId } from '../util/ids';

export const APP_VERSION = 'insider-ledger 2.1';
const COMPANY_KEY = 'config-company';

export async function getCompany(): Promise<{ name: string; address: string }> {
  const v = (await kvs.get(COMPANY_KEY)) as { name?: string; address?: string } | undefined;
  return { name: v?.name ?? '', address: v?.address ?? '' };
}

export async function setCompany(name: string, address: string): Promise<void> {
  await kvs.set(COMPANY_KEY, { name: name.trim().slice(0, 200), address: address.trim().slice(0, 400) });
}

export async function exportInput(matterId: string, asOf?: string | null): Promise<ExportInput | null> {
  const m = await getMatter(matterId);
  if (!m) return null;
  const [items, fullChain, evidenceAll, company, settingsAll] = await Promise.all([listItems(matterId), store.readChain(matterId), listEvidence(matterId), getCompany(), settingsHistory()]);
  // "As at" a past time: only the entries recorded by then, so the list shows what the record said then.
  const cut = asOf ? prefixOf(fullChain, asOf) : null;
  const entries = cut ? cut.entries : fullChain;
  const evidence = asOf ? evidenceAll.filter((e) => e.received_at <= asOf) : evidenceAll;
  const stopped = entries.find((e) => e.type === 'MATTER_DISCLOSED' || e.type === 'MATTER_STOOD_DOWN');
  const members = [...rebuild(entries).members.values()];
  const generatedAt = new Date().toISOString();
  // The settings changes up to the seal (or now, for a working copy), so the export says who could act as an officer.
  const settings = { intact: settingsAll.intact, entries: settingsUpTo(settingsAll.entries, asOf ?? m.sealed_at ?? generatedAt) };
  const settingIds = [...settings.entries.flatMap((e) => [e.actor ?? '', e.subject ?? '']), ...entries.filter((e) => e.type === 'ATTESTED').map((e) => e.actor ?? '')];
  const ids = [...new Set([...members.map((x) => x.account_id), ...members.map((x) => x.introduced_by ?? ''), m.created_by, ...settingIds].filter(Boolean))];
  const nameMap = await displayNames(ids);
  const names = Object.fromEntries(ids.map((id) => [id, nameMap.get(id) ?? (id.startsWith('sim:') ? simName(id) : id)]));
  const outsideIds = members.map((x) => x.account_id).filter(isOutsideId);
  const outside = new Map((outsideIds.length ? await getPeople(outsideIds) : []).map((p) => [p.account_id, p]));
  return {
    matter: {
      id: m.id,
      codename: m.codename,
      description: m.description,
      template: m.template,
      status: cut ? (stopped ? 'disclosed' : 'open') : m.status,
      identified_at: cut ? identifiedFrom(entries, m.identified_at) : m.identified_at,
      disclosed_at: cut && !stopped ? null : m.disclosed_at,
      disclosed_ref: cut && !stopped ? null : (m.disclosed_ref ?? null),
      end_kind: cut && !stopped ? null : (m.end_kind ?? null),
      seal_hash: cut ? null : m.seal_hash,
      sealed_at: cut ? null : (m.sealed_at ?? null),
      is_demo: Boolean(Number(m.is_demo)),
      anchor: m.anchor_state === 'ok' ? (m.anchor_detail ?? 'the root item') : null,
    },
    company,
    items: items.map((i) => ({ id: i.id, product: i.product, key: i.item_key, title: i.title, origin: i.origin })),
    // Simulated people carry their scenario role as their function (the firm too, for people outside the company);
    // people outside Atlassian carry the role, firm and work phone the officer typed.
    members: members.map((x) => {
      const cast = x.account_id.startsWith('sim:') ? castMember(x.account_id) : undefined;
      const out = outside.get(x.account_id);
      const fn = cast ? [cast.role, cast.external] : out ? [out.job_function, out.firm] : [];
      return { ...x, display_name: names[x.account_id] ?? x.account_id, job_function: fn.filter(Boolean).join(', ') || null, work_phone: out?.work_phone ?? null };
    }),
    names,
    entries,
    evidence: evidence.map((e) => ({ ...e, simulated: Boolean(Number(e.simulated)) })),
    settings,
    ...(cut && asOf ? { prefix: { asOf, count: cut.count, lastHash: cut.lastHash, total: fullChain.length } } : {}),
    generatedAt,
    appVersion: APP_VERSION,
    limitation: LIMITATION_LINE,
  };
}

/** "sim:ana" → "Ana (simulated)" when the person table has no name yet. */
export function simName(id: string): string {
  const n = id.slice(4);
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} (simulated)`;
}

export async function exportFiles(matterId: string, asOf?: string | null) {
  const x = await exportInput(matterId, asOf);
  if (!x) return null;
  const base = `${x.matter.codename.replace(/[^A-Za-z0-9-]+/g, '-')}${x.matter.is_demo ? '-SAMPLE' : ''}`;
  if (x.prefix) {
    const stamp = x.prefix.asOf.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    return {
      sealed: false,
      asOf: x.prefix.asOf,
      entries: x.prefix.count,
      files: [
        { name: `${base}-insider-list-as-at-${stamp}.csv`, type: 'text/csv;charset=utf-8', content: buildInsiderListCsv(x) },
        { name: `${base}-summary-as-at-${stamp}.html`, type: 'text/html;charset=utf-8', content: buildSummaryHtml(x) },
      ],
    };
  }
  return {
    sealed: Boolean(x.matter.seal_hash),
    files: [
      { name: `${base}-insider-list.csv`, type: 'text/csv;charset=utf-8', content: buildInsiderListCsv(x) },
      { name: `${base}-evidence.json`, type: 'application/json', content: buildEvidenceJson(x) },
      { name: `${base}-summary.html`, type: 'text/html;charset=utf-8', content: buildSummaryHtml(x) },
    ],
  };
}

const nodeSha = async (t: string) => sha256Hex(t);

/** Reads the seal from outside the app's database: the root issue's or page's property. */
/** Pure: the seal in the newest "closed and sealed" comment, if any. */
export function sealFromComments(texts: string[]): string | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    if (!texts[i].includes('is closed and sealed')) continue;
    const m = /Seal: ([0-9a-f]{64})/.exec(texts[i]);
    if (m) return m[1];
  }
  return null;
}

export async function independentSeal(matterId: string): Promise<{ seal: string | null; from: string }> {
  const items = await listItems(matterId);
  const m = await getMatter(matterId);
  const root = items.find((i) => i.id === m?.root_item_id) ?? items[0];
  if (!root) return { seal: null, from: 'no root item' };
  try {
    // On a Jira issue, prefer the seal comment: Jira keeps a comment's edit history, while a property can be
    // rewritten without a trace. The property is the fallback (and the copy on a Confluence page).
    if (root.product === 'jira') {
      const fromComment = sealFromComments(await getCommentBodies(root.external_id));
      if (fromComment) return { seal: fromComment, from: `the seal comment on ${root.item_key}` };
    }
    const v =
      root.product === 'jira'
        ? await getIssueProperty<{ seal?: string }>(root.external_id, FLAG_PROPERTY)
        : await getPageProperty<{ seal?: string }>(root.external_id, FLAG_PROPERTY);
    return { seal: v?.seal ?? null, from: root.product === 'jira' ? `the property on ${root.item_key}` : 'the page property' };
  } catch (err) {
    console.warn('verify: could not read the seal copy', errText(err));
    return { seal: null, from: 'unavailable' };
  }
}

export async function verifyStored(matterId: string): Promise<(VerifyReport & { sealFrom: string; sealInApp: string | null; anchors: Awaited<ReturnType<typeof verifyAnchors>> | null }) | null> {
  const x = await exportInput(matterId);
  if (!x) return null;
  const file = JSON.parse(buildEvidenceJson(x)) as EvidenceFile;
  const ind = x.matter.seal_hash ? await independentSeal(matterId) : { seal: null, from: 'not sealed' };
  const report = await verifyFile(nodeSha, file, ind.seal);
  let anchors: Awaited<ReturnType<typeof verifyAnchors>> | null = null;
  try {
    anchors = await verifyAnchors(matterId, x.entries);
  } catch (err) {
    console.warn('verify: anchors not read', errText(err));
  }
  return { ...report, sealFrom: ind.from, sealInApp: x.matter.seal_hash, anchors };
}
