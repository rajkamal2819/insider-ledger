// The Record tab (F9): every entry of a matter's chain in one plain sentence, with its hash, and the tamper test
// that changes a copy and runs the verifier's checks on it. Officers only; nothing here writes to the ledger.

import { getMatter, listItems } from '../db/repo';
import { describeEntry } from '../ledger/describe';
import { errText } from '../util/log';
import { verifyAnchors, type AnchorCheck } from '../lifecycle/heartbeat';
import { store } from '../ledger/service';
import { tamperTest, type TamperMode, type TamperResult } from '../ledger/tamper';
import type { JsonObject } from '../ledger/types';
import { verifyChain } from '../ledger/verify';
import { independentSeal } from '../export/service';
import { displayNames } from './register';

export interface RecordLine {
  seq: number;
  at: string;
  type: string;
  text: string;
  hash: string;
  prev: string;
  basis: string;
  simulated: boolean;
}

export async function readRecord(matterId: string, viewer: string) {
  const matter = await getMatter(matterId);
  if (!matter) return null;
  const [chain, items] = await Promise.all([store.readChain(matterId), listItems(matterId)]);
  const ids = [...new Set(chain.flatMap((e) => [e.actor, e.subject]).filter((x): x is string => Boolean(x)))];
  const names = await displayNames(ids);
  const keys = new Map(items.map((i) => [i.id, i.item_key ?? i.title ?? 'a page']));
  const person = (id: string | null) => {
    if (!id) return 'Someone';
    if (id === viewer) return 'You';
    return names.get(id) ?? (id.startsWith('sim:') ? `${id.slice(4)} (simulated)` : 'Someone');
  };
  const item = (itemId: string | null, p: JsonObject) =>
    (itemId && keys.get(itemId)) || (typeof p.key === 'string' && p.key) || (typeof p.item_key === 'string' && p.item_key) || (typeof p.title === 'string' && p.title) || 'the item';
  const check = verifyChain(matterId, chain);
  let anchors: (AnchorCheck & { issue: string | null }) | null = null;
  try {
    anchors = await verifyAnchors(matterId, chain);
  } catch (err) {
    console.warn('record: anchors not read', errText(err));
  }
  const lines: RecordLine[] = chain
    .map((e) => ({
      seq: e.seq,
      at: e.occurred_at,
      type: e.type,
      text: describeEntry(e, { person, item }),
      hash: e.hash,
      prev: e.prev_hash,
      basis: e.time_basis,
      simulated: e.simulated,
    }))
    .sort((a, b) => b.seq - a.seq);
  return {
    matter: { id: matter.id, codename: matter.codename, status: matter.status, sealed: Boolean(matter.seal_hash) },
    chain: { ok: check.ok, count: check.count, firstBadSeq: check.firstBadSeq ?? null, problem: check.problem ?? null },
    anchors,
    lines,
  };
}

export async function runTamperTest(matterId: string, seq: number, mode: TamperMode): Promise<(TamperResult & { sealFrom: string }) | null> {
  const matter = await getMatter(matterId);
  if (!matter) return null;
  const chain = await store.readChain(matterId);
  const ind = matter.seal_hash ? await independentSeal(matterId) : { seal: null, from: 'not sealed yet' };
  return { ...tamperTest(matterId, chain, seq, mode, ind.seal), sealFrom: ind.from };
}
