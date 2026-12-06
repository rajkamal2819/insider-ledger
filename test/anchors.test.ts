// Daily anchors: written while a matter is open, read back from Jira, and checked against the record.
import { describe, expect, it } from 'vitest';
import { anchorDue, anchorText, checkAnchors, parseAnchors, ANCHOR_GAP_MS, ACTIVE_WINDOW_MS } from '../src/lifecycle/heartbeat';
import { adfToText } from '../src/platform/jira';
import { buildChain } from './ledger/helpers';

const M = '01JMATTERANCHOR00000000000';
const NOW = Date.parse('2026-12-06T12:00:00.000Z');

describe('daily anchors', () => {
  it('writes and reads back the entry count and the last hash', async () => {
    const chain = await buildChain(M, 5);
    const text = anchorText('Falcon', 5, chain[4].hash, '2026-12-06T12:00:00.000Z');
    expect(text).toBe(`Insider Ledger anchor · Falcon · entries 1–5 · last hash ${chain[4].hash} · 2026-12-06 12:00 UTC`);
    expect(parseAnchors(['A note from someone', text])).toEqual([{ count: 5, hash: chain[4].hash }]);
  });
  it('matches the record, and catches a record rewritten after an anchor', async () => {
    const chain = await buildChain(M, 6);
    const anchors = [{ count: 3, hash: chain[2].hash }, { count: 6, hash: chain[5].hash }];
    expect(checkAnchors(chain, anchors)).toEqual({ anchors: 2, matched: 2, mismatch: null });
    const rewritten = await buildChain(M, 6); // same length, different hashes: a forger's rebuild
    expect(checkAnchors(rewritten, anchors).mismatch).toEqual(anchors[0]);
    expect(checkAnchors(chain.slice(0, 4), anchors).mismatch).toEqual(anchors[1]);
  });
  it('is due once a day for an open matter that changed, and not for a quiet or closed one', () => {
    const head = { seq: 10, recorded_at: new Date(NOW - 3_600_000).toISOString() };
    expect(anchorDue({ status: 'open' }, head, NOW)).toBe(true);
    expect(anchorDue({ status: 'open', heartbeat_at: new Date(NOW - ANCHOR_GAP_MS + 60_000).toISOString(), heartbeat_seq: 8 }, head, NOW)).toBe(false);
    expect(anchorDue({ status: 'open', heartbeat_at: new Date(NOW - ANCHOR_GAP_MS - 60_000).toISOString(), heartbeat_seq: 8 }, head, NOW)).toBe(true);
    expect(anchorDue({ status: 'open', heartbeat_at: new Date(NOW - ANCHOR_GAP_MS - 60_000).toISOString(), heartbeat_seq: 10 }, head, NOW)).toBe(false);
    expect(anchorDue({ status: 'open' }, { seq: 10, recorded_at: new Date(NOW - ACTIVE_WINDOW_MS - 60_000).toISOString() }, NOW)).toBe(false);
    expect(anchorDue({ status: 'disclosed' }, head, NOW)).toBe(false);
  });
  it('reads plain text out of a Jira comment', () => {
    expect(adfToText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'entries 1–' }, { type: 'text', text: '3' }] }] })).toBe('entries 1–3');
  });
});
