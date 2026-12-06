// The blind-spot sign-off's wording and checks (F9). Pure, so the record's sentences and the tests need no Forge.

import type { Entry } from '../ledger/types';

export const CHANNELS = [
  { key: 'email', label: 'Email' },
  { key: 'chat', label: 'Chat (Slack, Teams and the like)' },
  { key: 'calls', label: 'Calls and meetings' },
  { key: 'board', label: 'Board papers or a board portal' },
  { key: 'files', label: 'Data rooms and shared files' },
  { key: 'advisers', label: "Advisers' own systems" },
] as const;

export type Channel = (typeof CHANNELS)[number]['key'];
export type ChannelAnswer = 'not-used' | 'on-list';

export const STATEMENT =
  'I have checked how this information was shared outside Jira and Confluence. For each channel, it was either not used, or everyone told through it is on this list.';

/** Pure: every channel answered with one of the two answers, in the order shown. */
export function checkAnswers(input: unknown): { ok: true; answers: { channel: Channel; answer: ChannelAnswer }[] } | { ok: false; message: string } {
  const given = (input ?? {}) as Record<string, unknown>;
  const answers: { channel: Channel; answer: ChannelAnswer }[] = [];
  for (const c of CHANNELS) {
    const a = given[c.key];
    if (a !== 'not-used' && a !== 'on-list') return { ok: false, message: `Answer every channel: ${c.label.toLowerCase()} is not answered.` };
    answers.push({ channel: c.key, answer: a });
  }
  return { ok: true, answers };
}

/** Pure: the latest sign-off in a chain, if any. */
export function latestAttestation(chain: Entry[]): Entry | null {
  for (let i = chain.length - 1; i >= 0; i--) if (chain[i].type === 'ATTESTED') return chain[i];
  return null;
}

/** Pure: one line for exports and the record, e.g. "email: not used; chat: used, everyone told is on the list". */
export function attestationLine(e: Entry): string {
  const list = (e.payload as { channels?: { channel: string; answer: string }[] }).channels ?? [];
  const label = (k: string) => CHANNELS.find((c) => c.key === k)?.label.replace(/ \(.*\)$/, '').toLowerCase() ?? k;
  return list.map((c) => `${label(c.channel)}: ${c.answer === 'not-used' ? 'not used' : 'used, everyone told is on the list'}`).join('; ');
}
