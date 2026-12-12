// One matter: a short header, five numbers you can click, the demo guide on demo matters, and five tabs.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Lozenge, Pressable, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Tag, TagGroup, Text, Tooltip } from '@forge/react';
import { router, view } from '@forge/bridge';
import { call, short, useLedgerChanges } from './common';
import { CloseView } from './close';
import { ExposureView } from './exposure';
import { DemoGuide } from './guide';
import { guideSteps, type GuideAction } from './guideSteps';
import { stateOf } from './labels';
import { RecordView } from './record';
import { RegisterView, type Filter } from './register';
import { SECTIONS, type Section } from './route';
import { SpreadView } from './spread';
import { suggestAnnouncement } from './suggest';
import type { Register, Visited } from './types';

const Stat = ({ n, label, warn, onClick }: { n: number | string; label: string; warn?: boolean; onClick: () => void }) => (
  <Pressable
    onClick={onClick}
    paddingInline="space.150"
    paddingBlock="space.075"
    backgroundColor={warn ? 'color.background.warning' : 'elevation.surface'}
    xcss={{ borderRadius: 'radius.large', minWidth: '130px', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' }}
  >
    <Stack space="space.0">
      <Heading as="h3">{String(n)}</Heading>
      <Text size="small">{label}</Text>
    </Stack>
  </Pressable>
);

export const MatterView = ({ matterId, section, onSection, onBack }: { matterId: string; section: Section; onSection: (s: Section) => void; onBack: () => void }) => {
  const [reg, setReg] = useState<Register | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [visited, setVisited] = useState<Visited>({ spread: false, tamper: false, verify: false });
  const [playing, setPlaying] = useState<string | null>(null);
  const load = useCallback(() => {
    call<Register>('getRegister', { matterId })
      .then(setReg)
      .catch(() => setReg({ ok: false, message: 'Could not load the register.' }));
  }, [matterId]);
  useEffect(load, [load]);
  const live = useLedgerChanges(load, matterId);
  const codename = reg?.matter?.codename;
  useEffect(() => {
    if (codename) view.changeWindowTitle(`${codename} · Insider Ledger`).catch(() => undefined);
  }, [codename]);
  useEffect(() => {
    if (section === 'spread') setVisited((v) => (v.spread ? v : { ...v, spread: true }));
  }, [section]);

  if (!reg) return <Spinner label="Loading the register" />;
  if (!reg.ok || !reg.matter) {
    return (
      <SectionMessage appearance="error" title="Could not load this matter">
        <Text>{reg.message ?? 'Unknown error'}</Text>
      </SectionMessage>
    );
  }
  const m = reg.matter;
  const rows = reg.rows ?? [];
  const me = reg.me;
  const pending = rows.filter((r) => r.status === 'pending_ack').length;
  const unexplained = (reg.unexplained ?? []).length;
  const st = stateOf(m.status, m.end_kind);
  const root = (reg.items ?? []).find((i) => i.origin === 'root') ?? (reg.items ?? [])[0];
  const label = (i: { key: string | null; title: string | null }) => i.key ?? i.title ?? '';
  const items = [...(reg.items ?? [])]
    .sort((a, b) => (a.origin === 'root' ? -1 : b.origin === 'root' ? 1 : label(a).localeCompare(label(b), undefined, { numeric: true })))
    .map(label)
    .filter(Boolean);
  const gap = reg.lastExposure ? reg.lastExposure.unrecorded : null;
  const simGap = reg.lastExposure?.simulatedUnrecorded ?? 0;
  const gapLabel = gap === null ? 'could open it, not measured' : simGap ? `could open it, no record (${simGap} simulated)` : 'could open it, no record';
  // The announcement cannot precede the last recorded access; in a demo the scenario clock can be ahead of now.
  const lastSeen = rows.flatMap((r) => [r.first_access_at, r.notified_at]).filter((t): t is string => Boolean(t)).sort().pop() ?? m.created_at;
  const suggestedAnnouncement = suggestAnnouncement(Date.now(), lastSeen, m.is_demo);

  const steps = guideSteps({
    status: m.status,
    rootKey: root?.key ?? null,
    acknowledged: Boolean(rows.find((r) => r.account_id === me)?.ack_at),
    hasSimulated: rows.some((r) => r.simulated),
    measured: Boolean(reg.lastExposure),
    visited,
  });
  const act = (a: GuideAction) => {
    if (a === 'open-item' && root?.key) void router.open(`/browse/${root.key}`).catch(() => undefined);
    else if (a === 'play') {
      setPlaying('Starting the scripted morning…');
      call<{ ok: boolean; message?: string; steps?: number; people?: number; seconds?: number }>('demo', { op: 'play', matterId: m.id })
        .then((r) => setPlaying(r.ok ? `Replaying the morning: ${r.people ?? ''} simulated people over about ${Math.round((r.seconds ?? 60) / 10) * 10} seconds.` : (r.message ?? 'Could not play.')))
        .catch(() => setPlaying('Could not play.'));
    } else if (a === 'spread' || a === 'exposure' || a === 'record' || a === 'close') onSection(a);
  };
  const show = (f: Filter) => {
    setFilter(f);
    onSection('register');
  };

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Button appearance="subtle" onClick={onBack}>
          ← Matters
        </Button>
        <Heading as="h2">{m.codename}</Heading>
        <Lozenge appearance={st.look}>{st.label}</Lozenge>
        {m.is_demo ? (
          <Tooltip content="A sample incident: everyone except you is simulated, and its times follow a scripted morning.">
            <Lozenge appearance="new">Sample</Lozenge>
          </Tooltip>
        ) : null}
      </Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{[m.description, `flagged ${short(m.created_at)} by ${m.created_by === me ? 'you' : m.created_by_name}`].filter(Boolean).join(' · ')}</Text>
        <TagGroup>
          {items.map((k) => (
            <Tag key={k} text={k} />
          ))}
        </TagGroup>
      </Inline>
      <Inline space="space.150" shouldWrap>
        <Stat n={rows.length} label="on the list" onClick={() => show('all')} />
        <Stat n={pending} label="pending acknowledgment" onClick={() => show('pending_ack')} />
        <Stat n={unexplained} label="opened with no introduction" warn={unexplained > 0} onClick={() => show('all')} />
        <Stat n={gap ?? '—'} label={gapLabel} warn={(gap ?? 0) > 0} onClick={() => onSection('exposure')} />
        <Stat n={reg.chain?.count ?? 0} label={reg.chain?.ok ? 'entries · chain intact' : 'entries · check failed'} warn={!reg.chain?.ok} onClick={() => onSection('record')} />
      </Inline>
      {m.is_demo ? <DemoGuide steps={steps} onAction={act} /> : null}
      {playing ? <Text>{playing}</Text> : null}
      <Tabs id="il-matter-tabs" selected={Math.max(0, SECTIONS.indexOf(section))} onChange={(i) => onSection(SECTIONS[i] ?? 'register')}>
        <TabList>
          <Tab>Register</Tab>
          <Tab>Spread</Tab>
          <Tab>Exposure</Tab>
          <Tab>Record</Tab>
          <Tab>Close and export</Tab>
        </TabList>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            <RegisterView reg={reg} filter={filter} setFilter={setFilter} onChanged={load} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            <SpreadView reg={reg} active={section === 'spread'} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            <ExposureView matterId={m.id} last={reg.lastExposure ?? null} open={section === 'exposure'} recording={m.status === 'open'} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            {section === 'record' ? <RecordView matterId={m.id} onTamper={() => setVisited((v) => ({ ...v, tamper: true }))} /> : null}
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            {/* Only one Frame renders per module: the export tools mount only while this tab is open. */}
            {section === 'close' ? (
              <CloseView matterId={m.id} codename={m.codename} suggestedAnnouncement={suggestedAnnouncement} me={me} onVerify={() => setVisited((v) => ({ ...v, verify: true }))} />
            ) : null}
          </Box>
        </TabPanel>
      </Tabs>
      <Text size="small" color="color.text.subtle">
        {`${reg.limitation ?? ''} ${live ? 'Live: updates as people open the work.' : 'Refreshes every 15 seconds.'} Times are UTC.`}
      </Text>
    </Stack>
  );
};
