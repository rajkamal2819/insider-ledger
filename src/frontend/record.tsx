// The Record tab (F9): the hash-chained entries in plain words, and a tamper test on a copy, so anyone can see
// what "tamper-evident" means here. Nothing on this tab writes to the ledger.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Code, DynamicTable, Heading, Inline, Lozenge, SectionMessage, Select, Spinner, Stack, Text, Tooltip } from '@forge/react';
import { call, fmt, short, useLedgerChanges } from './common';

interface Line {
  seq: number;
  at: string;
  type: string;
  text: string;
  hash: string;
  prev: string;
  basis: string;
  simulated: boolean;
}
interface RecordData {
  ok: boolean;
  message?: string;
  matter?: { id: string; codename: string; status: string; sealed: boolean };
  chain?: { ok: boolean; count: number; firstBadSeq: number | null; problem: string | null };
  anchors?: { anchors: number; matched: number; mismatch: { count: number; hash: string } | null; issue: string | null } | null;
  lines?: Line[];
}
interface Tamper {
  ok: boolean;
  message?: string;
  mode?: 'edit' | 'rehash';
  seq?: number;
  change?: { from: string; to: string };
  chain?: { ok: boolean; firstBadSeq: number | null };
  seal?: { available: boolean; matches: boolean | null };
  caught?: boolean;
  caughtBy?: 'chain' | 'seal' | null;
  sealFrom?: string;
}

const h = (x: string) => `${x.slice(0, 8)}…`;

const TamperTest = ({ matterId, lines, sealed, onRun }: { matterId: string; lines: Line[]; sealed: boolean; onRun: () => void }) => {
  const pick = lines.find((l) => l.type === 'ACCESS_FIRST' && l.seq > 2) ?? lines[Math.floor(lines.length / 2)];
  const [seq, setSeq] = useState<number | null>(pick?.seq ?? null);
  const [r, setR] = useState<Tamper | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (mode: 'edit' | 'rehash') => {
    if (!seq) return;
    setBusy(true);
    setR(null);
    call<Tamper>('tamperTest', { matterId, seq, mode })
      .then((x) => {
        setR(x);
        onRun();
      })
      .catch(() => setR({ ok: false, message: 'Could not run the test.' }))
      .finally(() => setBusy(false));
  };
  const options = lines.map((l) => ({ label: `#${l.seq} · ${l.text.slice(0, 70)}${l.text.length > 70 ? '…' : ''}`, value: String(l.seq) }));
  const chosen = lines.find((l) => l.seq === seq);
  return (
    <Box padding="space.200" backgroundColor="color.background.accent.purple.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.150">
        <Heading as="h4">Try to change the record</Heading>
        <Text>Pick an entry. A copy gets its time moved an hour later, then the verifier runs. The stored record is not touched.</Text>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Box xcss={{ width: '420px' }}>
            <Select
              inputId="il-tamper-seq"
              options={options}
              value={chosen ? options.find((o) => o.value === String(chosen.seq)) : undefined}
              onChange={(o: { value: string } | null) => setSeq(o ? Number(o.value) : null)}
            />
          </Box>
          <Button onClick={() => run('edit')} isDisabled={!seq || busy}>
            Change it
          </Button>
          <Button onClick={() => run('rehash')} isDisabled={!seq || busy}>
            Change it and rewrite every hash
          </Button>
          {busy ? <Spinner size="small" label="Checking" /> : null}
        </Inline>
        {r && !r.ok ? <Text>{r.message ?? 'Could not run the test.'}</Text> : null}
        {r?.ok && r.caughtBy === 'chain' ? (
          <SectionMessage appearance="error" title={`Caught: the chain breaks at entry #${r.chain?.firstBadSeq}`}>
            <Text>{`Its time moved from ${fmt(r.change?.from)} to ${fmt(r.change?.to)}, so its hash no longer matches what it covers.`}</Text>
          </SectionMessage>
        ) : null}
        {r?.ok && r.caughtBy === 'seal' ? (
          <SectionMessage appearance="error" title="Caught by the seal">
            <Text>{`Every hash after #${r.seq} was rewritten, so the chain looks intact. But its last hash no longer matches the seal on ${(r.sealFrom ?? 'the root issue').replace(/^the property on /, '')}, read from Jira, not from the app.`}</Text>
          </SectionMessage>
        ) : null}
        {r?.ok && !r.caught ? (
          <SectionMessage appearance="warning" title="Not caught yet: there is no seal to compare with">
            <Text>
              {sealed
                ? 'The seal could not be read from Jira just now. Try again.'
                : 'A full rewrite keeps the chain self-consistent. Sealing copies the last hash to Jira, and from then on this edit fails the seal check.'}
            </Text>
          </SectionMessage>
        ) : null}
      </Stack>
    </Box>
  );
};

export const RecordView = ({ matterId, onTamper }: { matterId: string; onTamper: () => void }) => {
  const [d, setD] = useState<RecordData | null>(null);
  const load = useCallback(() => {
    call<RecordData>('getRecord', { matterId })
      .then(setD)
      .catch(() => setD({ ok: false, message: 'Could not load the record.' }));
  }, [matterId]);
  useEffect(load, [load]);
  useLedgerChanges(load, matterId);
  if (!d) return <Spinner label="Loading the record" />;
  if (!d.ok || !d.lines || !d.chain || !d.matter) return <SectionMessage appearance="error"><Text>{d.message ?? 'Could not load the record.'}</Text></SectionMessage>;
  const lines = d.lines;
  const head = { cells: ['#', 'When', 'What happened', 'Hash'].map((c) => ({ key: c, content: c })) };
  const rows = lines.map((l) => ({
    key: String(l.seq),
    cells: [
      { key: 'n', content: String(l.seq) },
      { key: 'w', content: <Tooltip content={`Time basis: ${l.basis}`}><Text>{short(l.at)}</Text></Tooltip> },
      { key: 't', content: l.text },
      {
        key: 'h',
        content: (
          <Tooltip content={`Hash ${l.hash}, which covers this entry and the previous hash ${l.prev}`}>
            <Code>{h(l.hash)}</Code>
          </Tooltip>
        ),
      },
    ],
  }));
  return (
    <Stack space="space.250">
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Lozenge appearance={d.chain.ok ? 'success' : 'removed'}>{d.chain.ok ? 'Chain intact' : `Chain broken at #${d.chain.firstBadSeq}`}</Lozenge>
        <Text>{`${d.chain.count} entries, newest first. Entries are only ever added; corrections are new entries.`}</Text>
        {d.anchors?.issue && d.anchors.anchors > 0 ? (
          <Lozenge appearance={d.anchors.mismatch ? 'removed' : 'success'}>
            {d.anchors.mismatch ? `Anchor for entries 1–${d.anchors.mismatch.count} does not match` : `${d.anchors.anchors === 1 ? '1 daily anchor' : `${d.anchors.anchors} daily anchors`} in ${d.anchors.issue} ${d.anchors.anchors === 1 ? 'matches' : 'match'}`}
          </Lozenge>
        ) : null}
      </Inline>
      <TamperTest matterId={matterId} lines={lines} sealed={d.matter.sealed} onRun={onTamper} />
      <DynamicTable head={head} rows={rows} rowsPerPage={15} />
      <Text size="small" color="color.text.subtle">
        Each hash covers its entry and the hash before it. At close, the last hash is copied to the root issue as the seal.
      </Text>
    </Stack>
  );
};
