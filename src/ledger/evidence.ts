// The shape of an evidence row as covered by the seal. Shared by the seal, the export and every verifier,
// so all of them hash exactly the same bytes. Pure and browser-safe.

import type { JsonObject } from './types';

export interface EvidenceLike {
  id: string;
  matter_id: string;
  item_id: string;
  account_id: string;
  kind: string;
  occurred_at: string;
  received_at: string;
  detail: string | null;
  simulated: number | boolean;
}

export function evidenceForDigest(r: EvidenceLike): JsonObject {
  return {
    id: r.id,
    matter_id: r.matter_id,
    item_id: r.item_id,
    account_id: r.account_id,
    kind: r.kind,
    occurred_at: r.occurred_at,
    received_at: r.received_at,
    detail: r.detail ?? null,
    simulated: Boolean(Number(r.simulated)),
  };
}
