// The Spread tab (F8): who brought whom in, a time slider, how people got on the list, and the same
// person question the Rovo agent answers.
import { useEffect, useState } from 'react';
import { Box, Button, DonutChart, Heading, Inline, Label, Lozenge, Range, Select, Stack, Text } from '@forge/react';
import { rovo } from '@forge/bridge';
import { call, short } from './common';
import { VIA } from './labels';
import type { Row } from './types';
import { originOf, spreadTree, timeline, whoHadAccessBefore, type Origin, type SpreadRow } from '../queries/spread';

const ORIGIN: Record<Origin, string> = {
  flagged: 'Flagged it',
  'brought-in': 'Brought in',
  'before-the-flag': 'Before the flag',
  'self-discovered': 'No introduction',
  'notified-only': 'Not opened yet',
};

/** One colour per way onto the list, the same in light and dark themes. */
const ORIGIN_COLOURS = [
  { key: 'Flagged it', value: '#1D7AFC' },
  { key: 'Brought in', value: '#22A06B' },
  { key: 'Before the flag', value: '#8F7EE7' },
  { key: 'No introduction', value: '#E56910' },
  { key: 'Not opened yet', value: '#8590A2' },
];

interface PersonAnswer {
  ok: boolean;
  message?: string;
  found?: boolean;
  answer?: string;
  person?: string;
  notified?: { at: string; via: string | null; by: string | null; row: number | null } | null;
  reason?: { text: string; row: number | null } | null;
  firstAccess?: { at: string; how: string; row: number | null } | null;
  acknowledged?: { at: string; row: number | null } | null;
  ended?: { at: string; basis: string | null; row: number | null } | null;
}

const ref = (n: number | null | undefined) => (n ? ` [#${n}]` : '');

/** "When did this person first have access?": the function the Rovo agent uses, with the record rows it used. */
const PersonQuery = ({ codename, rows }: { codename: string; rows: Row[] }) => {
  const [a, setA] = useState<PersonAnswer | null>(null);
  const [rovoOn, setRovoOn] = useState(false);
  useEffect(() => {
    rovo.isEnabled().then(setRovoOn).catch(() => setRovoOn(false));
  }, []);
  const ask = (person: string) => call<PersonAnswer>('askLedger', { q: 'person', matter: codename, person }).then(setA);
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.100">
        <Heading as="h4">Ask the record</Heading>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <Select inputId="il-q-person" placeholder="When did … first have access?" options={rows.map((r) => ({ label: r.display_name, value: r.display_name }))} onChange={(o: { value: string } | null) => o && ask(o.value)} />
          </Box>
          {rovoOn ? (
            <Button
              appearance="discovery"
              onClick={() =>
                rovo
                  .open({ type: 'forge', agentName: 'Insider Ledger', agentKey: 'il-agent', prompt: `On ${codename}, who had recorded access before ${new Date().toISOString().slice(0, 16)}Z?` })
                  .catch(() => undefined)
              }
            >
              Ask in Rovo
            </Button>
          ) : null}
        </Inline>
        {a && !a.ok ? <Text>{a.message ?? 'No answer.'}</Text> : null}
        {a?.ok && a.found === false ? <Text>{a.answer ?? 'The record has nothing on that.'}</Text> : null}
        {a?.ok && a.found ? (
          <Stack space="space.050">
            <Text weight="semibold">{a.firstAccess ? `${a.person}: first recorded access ${short(a.firstAccess.at)}, ${a.firstAccess.how}${ref(a.firstAccess.row)}.` : `${a.person}: no recorded open.`}</Text>
            {a.notified ? <Text>{`Notified ${short(a.notified.at)}${a.notified.by ? ` by ${a.notified.by}` : ''}${a.notified.via ? ` (${VIA[a.notified.via] ?? a.notified.via})` : ''}${ref(a.notified.row)}.`}</Text> : null}
            {a.reason ? <Text>{`Reason: "${a.reason.text}"${ref(a.reason.row)}.`}</Text> : null}
            {a.acknowledged ? <Text>{`Acknowledged ${short(a.acknowledged.at)}${ref(a.acknowledged.row)}.`}</Text> : null}
            {a.ended ? <Text>{`Access ended ${short(a.ended.at)}${ref(a.ended.row)}.`}</Text> : null}
            <Text size="small" color="color.text.subtle">
              [#n] are entries on the Record tab.
            </Text>
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
};

export const SpreadView = ({ rows, names, codename, me }: { rows: Row[]; names: Record<string, string>; codename: string; me?: string }) => {
  const sr = rows as unknown as SpreadRow[];
  const now = new Date().toISOString();
  const span = timeline(sr, now);
  const startMs = Date.parse(span.start);
  const endMs = Math.max(Date.parse(span.end), startMs + 60_000);
  const steps = 200;
  const [pos, setPos] = useState(steps);
  const at = new Date(startMs + ((endMs - startMs) * pos) / steps + 1).toISOString();
  const access = whoHadAccessBefore(sr, at);
  const hadIds = new Set(access.had.map((r) => r.account_id));
  const tree = spreadTree(sr);
  const label = (id: string, fallback: string) => (id === me ? 'You' : fallback);
  const nameOf = (id: string | null) => (!id ? 'someone' : id === me ? 'you' : names[id] ?? 'someone');
  const counts = new Map<Origin, number>();
  for (const r of sr) counts.set(originOf(r), (counts.get(originOf(r)) ?? 0) + 1);
  const donut = [...counts.entries()].map(([o, n]) => ({ how: ORIGIN[o], people: n }));

  return (
    <Stack space="space.300">
      <Box padding="space.200" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
        <Stack space="space.100">
          <Label labelFor="il-scrub">Drag to any moment</Label>
          <Range id="il-scrub" min={0} max={steps} step={1} value={pos} onChange={(v) => setPos(v)} />
          <Inline space="space.100" alignBlock="baseline" shouldWrap>
            <Heading as="h3">{`${access.had.length} had access`}</Heading>
            <Text>{`before ${short(at)}${access.notifiedOnly.length ? ` · ${access.notifiedOnly.length} more notified, not opened` : ''}`}</Text>
          </Inline>
        </Stack>
      </Box>
      <Inline space="space.400" shouldWrap alignBlock="start">
        <Stack space="space.075">
          <Heading as="h4">Who brought whom in</Heading>
          {tree.map((n) => (
            <Box key={n.account_id} paddingInlineStart={n.depth === 0 ? 'space.0' : n.depth === 1 ? 'space.300' : n.depth === 2 ? 'space.600' : 'space.1000'}>
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Text>{n.depth > 0 ? '└' : '•'}</Text>
                <Lozenge appearance={hadIds.has(n.account_id) ? 'success' : 'default'}>{label(n.account_id, n.display_name)}</Lozenge>
                <Text size="small" color="color.text.subtle">
                  {n.parent
                    ? `${n.origin === 'notified-only' ? 'notified by' : 'brought in by'} ${nameOf(n.parent)}${n.via ? ` · ${VIA[n.via] ?? n.via}` : ''} · ${short(n.at)}`
                    : `${n.origin === 'self-discovered' ? 'nobody brought them in' : ORIGIN[n.origin].toLowerCase()} · ${short(n.at)}`}
                </Text>
              </Inline>
            </Box>
          ))}
          <Text size="small" color="color.text.subtle">
            Green: had recorded access at that moment. It shows who opened the work, not what they read.
          </Text>
        </Stack>
        {donut.length ? (
          <Stack space="space.050">
            <Heading as="h4">How they got on the list</Heading>
            <Box xcss={{ width: '340px' }}>
              <DonutChart
                data={donut}
                colorAccessor="how"
                valueAccessor="people"
                labelAccessor="how"
                colorPalette={ORIGIN_COLOURS as never}
                width={340}
                height={300}
                showBorder={false}
                hideMenu
              />
            </Box>
          </Stack>
        ) : null}
      </Inline>
      <PersonQuery codename={codename} rows={rows} />
    </Stack>
  );
};
