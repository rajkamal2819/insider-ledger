// The Spread tab (F8): the drawn spread map (who brought whom in, over time, with Play), how people got on the
// list, the same person question the Rovo agent answers, and the map as a plain list.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Lozenge, Select, Spinner, Stack, Text, TextArea } from '@forge/react';
import { rovo } from '@forge/bridge';
import { call, short } from './common';
import { VIA } from './labels';
import { SpreadMap } from './mapFrame';
import type { Register, Row } from './types';
import { originOf, spreadTree, type Origin, type SpreadRow } from '../queries/spread';
import { exampleTrades } from '../queries/lookback';

const ORIGIN: Record<Origin, string> = {
  flagged: 'Flagged it',
  'brought-in': 'Brought in',
  'before-the-flag': 'Before the flag',
  'self-discovered': 'No introduction',
  'notified-only': 'Not opened yet',
};

/** One colour per way onto the list, matching the map's legend, in light and dark themes. */
const ORIGIN_BAR: Record<Origin, 'color.background.accent.blue.bolder' | 'color.background.accent.green.bolder' | 'color.background.accent.purple.bolder' | 'color.background.accent.orange.bolder' | 'color.background.accent.gray.bolder'> = {
  flagged: 'color.background.accent.blue.bolder',
  'brought-in': 'color.background.accent.green.bolder',
  'before-the-flag': 'color.background.accent.purple.bolder',
  'self-discovered': 'color.background.accent.orange.bolder',
  'notified-only': 'color.background.accent.gray.bolder',
};

interface LookRow {
  line: number;
  who: string;
  at: string;
  person: string | null;
  verdict: 'had-access' | 'told-not-opened' | 'after-trade' | 'ended-before' | 'no-record' | 'ambiguous';
  text: string;
  rows: number[];
}

const VERDICT: Record<LookRow['verdict'], { label: string; look: 'removed' | 'moved' | 'success' | 'default' | 'inprogress' }> = {
  'had-access': { label: 'Had recorded access', look: 'removed' },
  'told-not-opened': { label: 'Told, not opened', look: 'moved' },
  'ended-before': { label: 'Access had ended', look: 'default' },
  'after-trade': { label: 'Access came later', look: 'success' },
  'no-record': { label: 'No record', look: 'success' },
  ambiguous: { label: 'Check by hand', look: 'inprogress' },
};

/** Trade look-back: paste trades from a surveillance alert; each gets an answer from the record, with its rows. */
const LookBack = ({ matterId, people, me }: { matterId: string; people: Row[]; me?: string }) => {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<LookRow[] | null>(null);
  const [errors, setErrors] = useState<{ line: number; raw: string; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    call<{ ok: boolean; rows?: LookRow[]; errors?: { line: number; raw: string; message: string }[]; message?: string }>('lookBack', { matterId, text })
      .then((r) => {
        setRows(r.rows ?? []);
        setErrors(r.errors ?? []);
      })
      .catch(() => setErrors([{ line: 0, raw: '', message: 'Could not check the trades.' }]))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.100">
      <Heading as="h4">Check trades against this record</Heading>
      <Text>
        Paste trades from a surveillance alert, one per line: a name and a time in UTC. Each gets an answer from the record, with the rows it used. Nothing you paste is stored.
      </Text>
      <TextArea
        value={text}
        onChange={(e) => setText((e.target as unknown as { value: string }).value)}
        placeholder="Name, 2026-12-31 10:30 (UTC), one trade per line"
        minimumRows={3}
        isMonospaced
      />
      <Inline space="space.100" alignBlock="center">
        <Button onClick={check} isDisabled={busy || !text.trim()}>
          Check the trades
        </Button>
        {exampleTrades(people, me) ? (
          <Button appearance="subtle" onClick={() => setText(exampleTrades(people, me))}>
            Fill in an example
          </Button>
        ) : null}
        {busy ? <Spinner size="small" /> : null}
      </Inline>
      {errors.map((e) => (
        <Text key={`${e.line}-${e.raw}`} size="small" color="color.text.danger">{`${e.line ? `Line ${e.line}: ` : ''}${e.message}${e.raw ? ` (${e.raw})` : ''}`}</Text>
      ))}
      {rows && rows.length ? (
        <DynamicTable
          head={{ cells: ['Trade (UTC)', 'Answer', 'What the record says', 'Rows'].map((c) => ({ key: c, content: c })) }}
          rows={rows.map((r) => ({
            key: `${r.line}`,
            cells: [
              { key: 't', content: `${r.person ?? r.who} · ${r.at.slice(0, 10)} ${r.at.slice(11, 16)}` },
              { key: 'v', content: <Lozenge appearance={VERDICT[r.verdict].look}>{VERDICT[r.verdict].label}</Lozenge> },
              { key: 'x', content: r.text },
              { key: 'r', content: r.rows.length ? r.rows.map((n) => `#${n}`).join(' ') : '—' },
            ],
          }))}
        />
      ) : null}
      {rows ? (
        <Text size="small" color="color.text.subtle">
          "Had recorded access" means the app saw them open the work or found them in its history; it does not show what they read or knew. Rows refer to the Record tab.
        </Text>
      ) : null}
    </Stack>
  );
};

/** How people got on the list: one labelled bar per way, longest first, with the count in words. */
const OriginBars = ({ counts }: { counts: [Origin, number][] }) => {
  const max = Math.max(1, ...counts.map(([, n]) => n));
  return (
    <Stack space="space.075">
      {counts.map(([o, n]) => (
        <Inline key={o} space="space.100" alignBlock="center">
          <Box xcss={{ width: '130px' }}>
            <Text size="small">{ORIGIN[o]}</Text>
          </Box>
          <Box xcss={{ width: '180px' }}>
            <Box backgroundColor={ORIGIN_BAR[o]} xcss={{ width: `${Math.max(4, Math.round((n / max) * 100))}%`, height: '10px', borderRadius: 'radius.small' }} />
          </Box>
          <Text size="small">{String(n)}</Text>
        </Inline>
      ))}
    </Stack>
  );
};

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
const PersonQuery = ({ codename, rows, me, picked }: { codename: string; rows: Row[]; me?: string; picked: string | null }) => {
  const [a, setA] = useState<PersonAnswer | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [rovoOn, setRovoOn] = useState(false);
  useEffect(() => {
    rovo.isEnabled().then(setRovoOn).catch(() => setRovoOn(false));
  }, []);
  const label = (r: Row) => (r.account_id === me ? 'You' : r.display_name);
  const options = rows.map((r) => ({ label: label(r), value: r.account_id }));
  const ask = (accountId: string) => {
    const r = rows.find((x) => x.account_id === accountId);
    if (!r) return;
    setWho(accountId);
    void call<PersonAnswer>('askLedger', { q: 'person', matter: codename, person: r.display_name }).then(setA);
  };
  useEffect(() => {
    if (picked) ask(picked);
  }, [picked]);
  const name = who === me ? 'You' : a?.person;
  // With a person picked, Rovo is asked about that person; otherwise about everyone up to now.
  const askRovo = () => {
    const r = rows.find((x) => x.account_id === who);
    const prompt = r
      ? `On ${codename}, when did ${r.display_name} first have recorded access, and who brought them in?`
      : `On ${codename}, who had recorded access before ${new Date().toISOString().slice(0, 16)}Z?`;
    rovo.open({ type: 'forge', agentName: 'Insider Ledger', agentKey: 'il-agent', prompt }).catch(() => undefined);
  };
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large', minWidth: '380px', maxWidth: '560px' }}>
      <Stack space="space.100">
        <Heading as="h4">Ask the record</Heading>
        <Text size="small" color="color.text.subtle">
          Click a person on the map, or pick one. The answer cites entries on the Record tab.
        </Text>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <Select
              inputId="il-q-person"
              placeholder="When did … first have access?"
              options={options}
              value={options.find((o) => o.value === who)}
              onChange={(o: { value: string } | null) => o && ask(o.value)}
            />
          </Box>
          {rovoOn ? (
            <Button appearance="discovery" onClick={askRovo}>
              Ask in Rovo
            </Button>
          ) : null}
        </Inline>
        {a && !a.ok ? <Text>{a.message ?? 'No answer.'}</Text> : null}
        {a?.ok && a.found === false ? <Text>{a.answer ?? 'The record has nothing on that.'}</Text> : null}
        {a?.ok && a.found ? (
          <Stack space="space.050">
            <Text weight="semibold">{a.firstAccess ? `${name}: first recorded access ${short(a.firstAccess.at)}, ${a.firstAccess.how}${ref(a.firstAccess.row)}.` : `${name}: no recorded open.`}</Text>
            {a.notified ? <Text>{`Notified ${short(a.notified.at)}${a.notified.by ? ` by ${a.notified.by}` : ''}${a.notified.via ? ` (${VIA[a.notified.via] ?? a.notified.via})` : ''}${ref(a.notified.row)}.`}</Text> : null}
            {a.reason ? <Text>{`Reason: "${a.reason.text}"${ref(a.reason.row)}.`}</Text> : null}
            {a.acknowledged ? <Text>{`Acknowledged ${short(a.acknowledged.at)}${ref(a.acknowledged.row)}.`}</Text> : null}
            {a.ended ? <Text>{`Access ended ${short(a.ended.at)}${ref(a.ended.row)}.`}</Text> : null}
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
};

/** The same "who brought whom in" as a plain list: for screen readers, and if the map cannot load. */
const SpreadList = ({ rows, names, me }: { rows: Row[]; names: Record<string, string>; me?: string }) => {
  const tree = spreadTree(rows as unknown as SpreadRow[]);
  const label = (id: string, fallback: string) => (id === me ? 'You' : fallback);
  const nameOf = (id: string | null) => (!id ? 'someone' : id === me ? 'you' : names[id] ?? 'someone');
  return (
    <Stack space="space.075">
      {tree.map((n) => (
        <Box key={n.account_id} paddingInlineStart={n.depth === 0 ? 'space.0' : n.depth === 1 ? 'space.300' : n.depth === 2 ? 'space.600' : 'space.1000'}>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text>{n.depth > 0 ? '└' : '•'}</Text>
            <Lozenge appearance={n.origin === 'notified-only' ? 'default' : n.origin === 'self-discovered' ? 'moved' : 'success'}>{label(n.account_id, n.display_name)}</Lozenge>
            <Text size="small" color="color.text.subtle">
              {n.parent
                ? `${n.origin === 'notified-only' ? 'notified by' : 'brought in by'} ${nameOf(n.parent)}${n.via ? ` · ${VIA[n.via] ?? n.via}` : ''} · ${short(n.at)}`
                : `${n.origin === 'self-discovered' ? 'nobody brought them in' : ORIGIN[n.origin].toLowerCase()} · ${short(n.at)}`}
            </Text>
          </Inline>
        </Box>
      ))}
    </Stack>
  );
};

export const SpreadView = ({ reg, active }: { reg: Register; active: boolean }) => {
  const rows = reg.rows ?? [];
  const me = reg.me;
  const codename = reg.matter?.codename ?? '';
  const names = { ...(reg.introducedByNames ?? {}), ...Object.fromEntries(rows.map((r) => [r.account_id, r.display_name])) };
  const [picked, setPicked] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const onPick = useCallback((id: string) => setPicked(id), []);
  const counts = new Map<Origin, number>();
  for (const r of rows as unknown as SpreadRow[]) counts.set(originOf(r), (counts.get(originOf(r)) ?? 0) + 1);
  const byOrigin = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <Stack space="space.300">
      {active ? <SpreadMap reg={reg} onPick={onPick} /> : null}
      <Inline space="space.400" shouldWrap alignBlock="start">
        {byOrigin.length ? (
          <Stack space="space.100">
            <Heading as="h4">How they got on the list</Heading>
            <OriginBars counts={byOrigin} />
          </Stack>
        ) : null}
        <PersonQuery codename={codename} rows={rows} me={me} picked={picked} />
      </Inline>
      <LookBack matterId={reg.matter?.id ?? ''} people={rows} me={me} />
      <Stack space="space.100">
        <Inline>
          <Button appearance="subtle" onClick={() => setList(!list)}>
            {list ? 'Hide the list' : 'Show who brought whom in as a list'}
          </Button>
        </Inline>
        {list ? <SpreadList rows={rows} names={names} me={me} /> : null}
      </Stack>
    </Stack>
  );
};
