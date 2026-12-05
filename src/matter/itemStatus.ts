// What the issue panel, the issue action and the page byline show: the quiet status after the notice (F3),
// and flagging straight from the work (F1). Officers see the matter's counts and can open it; everyone else
// sees only their own status, never the register or anyone else's (08_ux_and_copy.md section 7).

import { isOfficer } from '../auth/guard';
import { findLiveItem, getMatter, listMatters, type MatterRow } from '../db/repo';
import { latestSuggestion } from '../db/suggestions';
import { rebuild } from '../ledger/projection';
import { store } from '../ledger/service';
import { getPageProperty } from '../platform/confluence';
import { getIssueProperty } from '../platform/jira';
import { FLAG_PROPERTY } from './constants';
import { noticeFor, type NoticeText } from '../notice/text';

export interface ItemStatus {
  ok: true;
  officer: boolean;
  flagged: boolean;
  matter: { id: string | null; codename: string; state: string; isDemo: boolean; sealedAt: string | null; seal: string | null } | null;
  me: { status: string; firstAccessAt: string | null; ackAt: string | null; endedAt: string | null } | null;
  counts: { onList: number; pending: number; notified: number; unexplained: number } | null;
  suggestion: string[] | null;
  suggestedCodename: string | null;
  /** The notice, when the viewer has not acknowledged an open matter yet. */
  notice: NoticeText | null;
}

const CODENAMES = ['Falcon', 'Heron', 'Juniper', 'Lark', 'Marlin', 'Onyx', 'Pine', 'Raven', 'Sable', 'Topaz', 'Vega', 'Wren'];

export function freeCodename(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  for (const c of CODENAMES) if (!taken.has(c.toLowerCase())) return c;
  for (let i = 2; ; i++) for (const c of CODENAMES) if (!taken.has(`${c} ${i}`.toLowerCase())) return `${c} ${i}`;
}

async function matterFor(product: 'jira' | 'confluence', externalId: string): Promise<MatterRow | null> {
  const live = await findLiveItem(product, externalId);
  if (live) return getMatter(live.matter_id);
  // Released or sealed items keep the property the app set, which names the matter.
  const prop =
    product === 'jira'
      ? await getIssueProperty<{ matterId?: string }>(externalId, FLAG_PROPERTY)
      : await getPageProperty<{ matterId?: string }>(externalId, FLAG_PROPERTY).catch(() => null);
  return prop?.matterId ? getMatter(prop.matterId) : null;
}

export async function itemStatus(caller: string, product: 'jira' | 'confluence', externalId: string): Promise<ItemStatus> {
  const officer = await isOfficer(caller);
  const m = await matterFor(product, externalId);
  if (!m) {
    let suggestion: string[] | null = null;
    let suggestedCodename: string | null = null;
    if (officer) {
      const s = await latestSuggestion(product, externalId);
      if (s && s.status === 'open') suggestion = (JSON.parse(s.reasons) as { text: string }[]).map((r) => r.text);
      suggestedCodename = freeCodename((await listMatters()).map((x) => x.codename));
    }
    return { ok: true, officer, flagged: false, matter: null, me: null, counts: null, suggestion, suggestedCodename, notice: null };
  }
  const members = [...rebuild(await store.readChain(m.id)).members.values()];
  const mine = members.find((x) => x.account_id === caller) ?? null;
  return {
    ok: true,
    officer,
    flagged: true,
    matter: {
      id: officer ? m.id : null,
      codename: m.codename,
      state: m.status === 'disclosed' && m.end_kind === 'stood-down' ? 'stood-down' : m.status,
      isDemo: Boolean(Number(m.is_demo)),
      sealedAt: m.sealed_at ?? null,
      seal: officer ? (m.seal_hash ?? null) : null,
    },
    me: mine ? { status: mine.status, firstAccessAt: mine.first_access_at, ackAt: mine.ack_at, endedAt: mine.ended_at } : null,
    counts: officer
      ? {
          onList: members.length,
          pending: members.filter((x) => x.status === 'pending_ack').length,
          notified: members.filter((x) => x.status === 'notified').length,
          unexplained: members.filter((x) => x.first_access_basis === 'opened' && !x.introduced_by && !x.unexplained_outcome && !(x.notified_at && x.first_access_at && x.notified_at <= x.first_access_at)).length,
        }
      : null,
    suggestion: null,
    suggestedCodename: null,
    notice: m.status === 'open' && !mine?.ack_at ? noticeFor(m.codename) : null,
  };
}
