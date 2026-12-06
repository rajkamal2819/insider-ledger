// Confluence pages in matters (P2-06, P2-07): flagging a page directly, and a page that links to a
// flagged root issue joining that issue's matter. Mentions inside pages are not captured in this build.

import { recordFirstAccess } from '../capture/observe';
import { findLiveItem, insertMatter, setMatterRoot, countItems, activeKey, openJiraRoots, type OpenRoot } from '../db/repo';
import { acceptOpenFor } from '../db/suggestions';
import { record } from '../ledger/service';
import { getPage, getPageVersions, linkedIssueKeys, setPageProperty } from '../platform/confluence';
import type { Identity } from '../platform/jira';
import { nowIso, ulid } from '../util/ids';
import { sql } from '@forge/sql';
import { isDuplicateKey } from '../db/ledgerStore';
import { FLAG_PROPERTY } from './constants';
import { checkIdentified, identifiedPayload, normaliseCodename, type FlagResult } from './flag';
import { MAX_ITEMS_PER_MATTER } from '../inheritance/inherit';

async function insertPageItem(i: {
  id: string;
  matterId: string;
  pageId: string;
  title: string;
  origin: 'root' | 'inherited';
  inheritedFrom: string | null;
  addedBy: string | null;
  now: string;
}): Promise<'ok' | 'duplicate'> {
  try {
    await sql
      .prepare(
        `INSERT INTO item (id, matter_id, product, kind, external_id, active_key, item_key, title, origin, inherited_from, inherited_via, added_by, added_at)
         VALUES (?, ?, 'confluence', 'page', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .bindParams(
        i.id,
        i.matterId,
        i.pageId,
        activeKey('confluence', i.pageId),
        i.title,
        i.origin,
        i.inheritedFrom,
        i.origin === 'inherited' ? 'page-link' : null,
        i.addedBy,
        i.now,
      )
      .execute();
    return 'ok';
  } catch (err) {
    if (isDuplicateKey(err)) return 'duplicate';
    throw err;
  }
}

/** Page author and editors before the flag, each at their earliest version. */
async function backfillPage(matterId: string, itemId: string, pageId: string, page: { authorId?: string; createdAt?: string }, exclude: string[]) {
  const earliest = new Map<string, { at: string; basis: string }>();
  if (page.authorId && page.createdAt) earliest.set(page.authorId, { at: new Date(page.createdAt).toISOString(), basis: 'author' });
  for (const v of await getPageVersions(pageId)) {
    if (!v.authorId) continue;
    const at = new Date(v.createdAt).toISOString();
    const prev = earliest.get(v.authorId);
    if (!prev || at < prev.at) earliest.set(v.authorId, { at, basis: prev?.basis === 'author' ? 'author' : 'editor' });
  }
  let n = 0;
  for (const [accountId, { at, basis }] of earliest) {
    if (exclude.includes(accountId)) continue;
    if (
      await recordFirstAccess({
        matterId,
        itemId,
        accountId,
        type: 'ACCESS_BACKFILLED',
        basis,
        occurredAt: at,
        timeBasis: 'history',
        source: 'backfill',
        actor: null,
        extra: { source_record: `page:${pageId}` },
      })
    )
      n++;
  }
  return n;
}

export async function flagPage(req: { actor: string; pageId: string; codename: string; description?: string | null; as: Identity; identifiedAt?: string | null; identifiedNote?: string | null }): Promise<FlagResult> {
  const codename = normaliseCodename(req.codename);
  if (!codename) return { ok: false, code: 'invalid', message: 'Use a codename of 2–40 letters, numbers, spaces or dashes.' };
  const now = nowIso();
  const identified = checkIdentified(req.identifiedAt, req.identifiedNote, Date.parse(now));
  if (!identified.ok) return { ok: false, code: 'invalid', message: identified.message };
  const page = await getPage(req.as, req.pageId);
  const existing = await findLiveItem('confluence', page.id);
  if (existing) return { ok: false, code: 'already-flagged', message: `This page is already in ${existing.codename}.`, matterId: existing.matter_id };

  const matterId = ulid();
  if (
    (await insertMatter({
      id: matterId,
      codename,
      template: 'eu_uk_insider_list',
      description: req.description?.trim() || null,
      identified_at: identified.at,
      created_by: req.actor,
      created_at: now,
      is_demo: false,
    })) === 'duplicate'
  ) {
    return { ok: false, code: 'codename-taken', message: `The codename ${codename} is already used.` };
  }
  const itemId = ulid();
  if ((await insertPageItem({ id: itemId, matterId, pageId: page.id, title: page.title, origin: 'root', inheritedFrom: null, addedBy: req.actor, now })) === 'duplicate') {
    return { ok: false, code: 'already-flagged', message: 'This page was flagged by someone else a moment ago.' };
  }
  await setMatterRoot(matterId, itemId);
  await record(matterId, {
    type: 'MATTER_OPENED',
    occurred_at: now,
    time_basis: 'action',
    actor: req.actor,
    payload: { codename, template: 'eu_uk_insider_list', description: req.description?.trim() || null, inherit: true, ...identifiedPayload(identified) },
    source: 'user-action',
  });
  await record(matterId, {
    type: 'ITEM_FLAGGED',
    occurred_at: now,
    time_basis: 'action',
    actor: req.actor,
    item_id: itemId,
    payload: { product: 'confluence', key: null, title: page.title, page_id: page.id },
    source: 'user-action',
  });
  await recordFirstAccess({
    matterId,
    itemId,
    accountId: req.actor,
    type: 'ACCESS_FIRST',
    basis: 'flagged',
    occurredAt: now,
    timeBasis: 'action',
    source: 'user-action',
    actor: req.actor,
  });
  await setPageProperty(page.id, FLAG_PROPERTY, { matterId, state: 'flagged' });
  await acceptOpenFor('confluence', page.id, req.actor, now);
  const backfilled = await backfillPage(matterId, itemId, page.id, page, [req.actor]);
  return { ok: true, matterId, codename, itemKey: page.title, backfilled };
}

/** Pure: the open roots a page's text links to, at most one per matter, in the order the roots were given. */
export function rootsLinkedFrom(storage: string, roots: OpenRoot[]): OpenRoot[] {
  const keys = new Set(linkedIssueKeys(storage));
  const seen = new Set<string>();
  return roots.filter((r) => keys.has(r.item_key) && !seen.has(r.matter_id) && Boolean(seen.add(r.matter_id)));
}

/**
 * A page created or edited to link to a flagged root issue joins that issue's matter. The page is read only
 * while some matter with a Jira root is open (one database query decides), and its links are matched against
 * those roots' keys, so no other Jira call is made. Nothing is kept about a page that does not join.
 */
export async function inheritPageFromLinks(pageId: string, actor: string | null, occurredAt: string): Promise<number> {
  const roots = await openJiraRoots();
  if (!roots.length) return 0;
  if (await findLiveItem('confluence', pageId)) return 0;
  const page = await getPage('app', pageId, true);
  for (const root of rootsLinkedFrom(page.body?.storage?.value ?? '', roots)) {
    if ((await countItems(root.matter_id)) >= MAX_ITEMS_PER_MATTER) continue;
    const itemId = ulid();
    if ((await insertPageItem({ id: itemId, matterId: root.matter_id, pageId: page.id, title: page.title, origin: 'inherited', inheritedFrom: root.item_id, addedBy: actor, now: nowIso() })) === 'duplicate') {
      return 0;
    }
    await record(root.matter_id, {
      type: 'ITEM_INHERITED',
      occurred_at: occurredAt,
      time_basis: 'event',
      actor,
      item_id: itemId,
      payload: { from_item: root.item_key, key: null, title: page.title, via: 'page-link', page_id: page.id, link_author_known: actor !== null },
      source: 'avi:confluence:updated:page',
    });
    await setPageProperty(page.id, FLAG_PROPERTY, { matterId: root.matter_id, state: 'inherited' });
    await backfillPage(root.matter_id, itemId, page.id, page, []);
    console.log('inherit: page joined a matter');
    return 1; // one matter per item
  }
  return 0;
}
