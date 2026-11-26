import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  Lozenge,
  Modal,
  Range,
  Select,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  UserPicker,
  useProductContext,
} from '@forge/react';
import { call, fmt, useLedgerChanges } from './common';
import { HOME, parseRoute, routePath, SECTIONS, type Route, type Section, type Top } from './route';
import { rovo, view } from '@forge/bridge';
import { CloseView } from './close';
import { DemoPanel, FirstRun } from './demo';
import { SetupTab } from './setup';
import { spreadTree, timeline, whoHadAccessBefore, type Origin, type SpreadRow } from '../queries/spread';

// ---------------------------------------------------------------- item notice (background scripts)

interface NoticeText {
  title: string;
  intro: string;
  duties: string[];
  confirm: string;
  version: string;
}
interface Opened {
  ok: boolean;
  flagged?: boolean;
  needsAck?: boolean;
  isDemo?: boolean;
  notice?: NoticeText | null;
  reasonPrompts?: { id: string; toName: string }[];
}

const ReasonPrompt = ({ prompt, onDone }: { prompt: { id: string; toName: string }; onDone: () => void }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    call<{ ok: boolean; message?: string }>('giveReason', { promptId: prompt.id, text })
      .then((r) => (r.ok ? onDone() : setError(r.message ?? 'Could not save.')))
      .catch(() => setError('Could not save.'))
      .finally(() => setBusy(false));
  };
  return (
    <ModalTransition>
      <Modal onClose={onDone}>
        <ModalHeader>
          <ModalTitle>Why does {prompt.toName} need this?</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <Stack space="space.100">
            <Text>You brought {prompt.toName} into flagged work. One line is enough; compliance sees it next to their name.</Text>
            <Label labelFor="il-reason">Reason</Label>
            <Textfield id="il-reason" value={text} onChange={(e) => setText(e.target.value)} placeholder="Needs the auth logs" />
            {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={onDone}>
            Later
          </Button>
          <Button appearance="primary" onClick={save} isDisabled={busy || text.trim().length < 2}>
            Save
          </Button>
        </ModalFooter>
      </Modal>
    </ModalTransition>
  );
};

const Notice = ({ text, isDemo, onDone }: { text: NoticeText; isDemo: boolean; onDone: () => void }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ack = () => {
    setBusy(true);
    call<{ ok: boolean }>('acknowledge')
      .then((r) => (r.ok ? onDone() : setError('Could not record your acknowledgment. Please try again.')))
      .catch(() => setError('Could not record your acknowledgment. Please try again.'))
      .finally(() => setBusy(false));
  };
  return (
    <ModalTransition>
      <Modal onClose={onDone}>
        <ModalHeader>
          <ModalTitle>{text.title}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <Stack space="space.150">
            {isDemo ? (
              <Inline>
                <Lozenge appearance="new">Demo scenario</Lozenge>
              </Inline>
            ) : null}
            <Text>{text.intro}</Text>
            {text.duties.map((d) => (
              <Text key={d}>• {d}</Text>
            ))}
            <Text>{text.confirm}</Text>
            {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={onDone}>
            Later
          </Button>
          <Button appearance="primary" onClick={ack} isDisabled={busy}>
            Acknowledge
          </Button>
        </ModalFooter>
      </Modal>
    </ModalTransition>
  );
};

/** Invisible: reports the open, and shows the notice if this person has not acknowledged yet. */
const Beacon = () => {
  const sent = useRef(false);
  const [state, setState] = useState<Opened | null>(null);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    call<Opened>('itemOpened')
      .then(setState)
      .catch(() => undefined);
  }, []);
  if (!state?.flagged) return null;
  if (state.needsAck && state.notice) {
    return <Notice text={state.notice} isDemo={Boolean(state.isDemo)} onDone={() => setState({ ...state, needsAck: false })} />;
  }
  const next = state.reasonPrompts?.[0];
  if (next) {
    return <ReasonPrompt prompt={next} onDone={() => setState({ ...state, reasonPrompts: state.reasonPrompts?.slice(1) })} />;
  }
  return null;
};

// ---------------------------------------------------------------- console

interface MatterSummary {
  id: string;
  codename: string;
  status: string;
  description: string | null;
  created_at: string;
  is_demo: boolean;
}
interface Suggestion {
  id: string;
  itemKey: string | null;
  reasons: string[];
  created_at: string;
}
interface Home {
  ok: boolean;
  officer?: boolean;
  bootstrapped?: boolean;
  matters?: MatterSummary[];
  suggestions?: Suggestion[];
  limitation?: string;
  message?: string;
}
interface Row {
  account_id: string;
  display_name: string;
  status: 'notified' | 'pending_ack' | 'active' | 'ended';
  notified_at: string | null;
  notified_via: string | null;
  introduced_by: string | null;
  first_access_at: string | null;
  first_access_basis: string | null;
  access_sources: string | null;
  reason: string | null;
  ack_at: string | null;
  ended_at: string | null;
  simulated: boolean;
  evidence_beacon: number;
  evidence_event: number;
  agent_checkins?: number;
}
interface Register {
  ok: boolean;
  message?: string;
  matter?: { id: string; codename: string; status: string; description: string | null; created_at: string; created_by_name: string; is_demo: boolean };
  items?: { id: string; key: string | null; title: string | null; origin: string }[];
  rows?: Row[];
  introducedByNames?: Record<string, string>;
  chain?: { ok: boolean; count: number; head: string | null; problem: string | null };
  limitation?: string;
  unexplained?: { account_id: string; name: string; text: string; strong: boolean; state: 'new' | 'under-review'; simulated: boolean }[];
  lastExposure?: { at: string; couldOpen: number; onList: number; unrecorded: number; notMeasured: number } | null;
}

const UnexplainedCard = ({ matterId, c, onDone }: { matterId: string; c: NonNullable<Register['unexplained']>[number]; onDone: () => void }) => {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const send = (outcome: 'explained' | 'open') =>
    call<{ ok: boolean; message?: string }>('resolveUnexplained', { matterId, accountId: c.account_id, outcome, note })
      .then((r) => (r.ok ? onDone() : setErr(r.message ?? 'Could not save.')))
      .catch(() => setErr('Could not save.'));
  return (
    <SectionMessage appearance={c.strong ? 'warning' : 'information'} title={`Nobody brought ${c.name} in${c.state === 'under-review' ? ' · under review' : ''}`}>
      <Stack space="space.100">
        <Text>{c.text}</Text>
        <Inline space="space.100" alignBlock="end" shouldWrap>
          <Textfield value={note} onChange={(e) => setNote(e.target.value)} placeholder="On call for the payments platform" width={320} />
          <Button onClick={() => send('explained')} isDisabled={note.trim().length < 3}>
            Explained
          </Button>
          {c.state === 'new' ? (
            <Button appearance="subtle" onClick={() => send('open')}>
              Keep open for review
            </Button>
          ) : null}
        </Inline>
        <Text>This is a question, not a finding. The outcome is written to the record either way.</Text>
        {err ? <ErrorMessage>{err}</ErrorMessage> : null}
      </Stack>
    </SectionMessage>
  );
};

const STATUS: Record<Row['status'], { label: string; appearance: 'default' | 'inprogress' | 'success' | 'moved' | 'removed' }> = {
  notified: { label: 'Notified', appearance: 'default' },
  pending_ack: { label: 'Pending acknowledgment', appearance: 'moved' },
  active: { label: 'Active', appearance: 'success' },
  ended: { label: 'Ended', appearance: 'removed' },
};

const BASIS: Record<string, string> = {
  opened: 'opened',
  flagged: 'flagged the matter',
  reporter: 'reported it (before the flag)',
  assignee: 'assigned (before the flag)',
  commenter: 'commented (before the flag)',
  editor: 'edited (before the flag)',
  author: 'created the page (before the flag)',
};

const VIA: Record<string, string> = {
  mention: 'mentioned in the description',
  'comment-mention': 'mentioned in a comment',
  assign: 'assigned',
  manual: 'added by compliance',
  'agent-checkin': 'agent check-in',
};

const FlagForm = ({ onFlagged, initialIssue }: { onFlagged: (matterId: string) => void; initialIssue?: string }) => {
  const [issue, setIssue] = useState(initialIssue ?? '');
  useEffect(() => {
    if (initialIssue) setIssue(initialIssue);
  }, [initialIssue]);
  const [codename, setCodename] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const submit = () => {
    setBusy(true);
    setMessage(null);
    call<{ ok: boolean; matterId?: string; message?: string; backfilled?: number; itemKey?: string; codename?: string }>('flagIssue', {
      issue,
      codename,
      description,
    })
      .then((r) => {
        if (r.ok && r.matterId) {
          setMessage({ kind: 'ok', text: `${r.itemKey} flagged as ${r.codename}. ${r.backfilled ?? 0} people found in its history.` });
          onFlagged(r.matterId);
        } else setMessage({ kind: 'error', text: r.message ?? 'Could not flag the issue.' });
      })
      .catch(() => setMessage({ kind: 'error', text: 'Could not flag the issue.' }))
      .finally(() => setBusy(false));
  };
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Heading as="h3">Flag an issue as inside information</Heading>
        <Text>You decide. The app starts the list, records who already worked on it, and asks everyone who opens it to acknowledge.</Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="il-issue">Issue key or page link</Label>
            <Textfield id="il-issue" placeholder="INC-1" value={issue} onChange={(e) => setIssue(e.target.value)} width={200} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-codename">Codename</Label>
            <Textfield id="il-codename" placeholder="Falcon" value={codename} onChange={(e) => setCodename(e.target.value)} width={160} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-desc">What it is, in one line</Label>
            <Textfield
              id="il-desc"
              placeholder="Security incident on a revenue system"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              width={320}
            />
          </Stack>
          <Button appearance="primary" onClick={submit} isDisabled={busy || !issue || !codename}>
            Flag
          </Button>
        </Inline>
        {message ? (
          <SectionMessage appearance={message.kind === 'ok' ? 'success' : 'error'}>
            <Text>{message.text}</Text>
          </SectionMessage>
        ) : null}
      </Stack>
    </Box>
  );
};

const ORIGIN: Record<Origin, { label: string; appearance: 'success' | 'inprogress' | 'moved' | 'removed' | 'default' }> = {
  flagged: { label: 'flagged it', appearance: 'inprogress' },
  'brought-in': { label: 'brought in', appearance: 'success' },
  'before-the-flag': { label: 'involved before the flag', appearance: 'default' },
  'self-discovered': { label: 'nobody brought them in', appearance: 'moved' },
  'notified-only': { label: 'notified, not opened', appearance: 'default' },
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

const row = (n: number | null | undefined) => (n ? ` [#${n}]` : '');

/** "When did this person first have access?" — the same function the Rovo agent uses, with the rows it used. */
const PersonQuery = ({ codename, rows }: { codename: string; rows: Row[] }) => {
  const [a, setA] = useState<PersonAnswer | null>(null);
  const [rovoOn, setRovoOn] = useState(false);
  useEffect(() => {
    rovo.isEnabled().then(setRovoOn).catch(() => setRovoOn(false));
  }, []);
  const ask = (person: string) => call<PersonAnswer>('askLedger', { q: 'person', matter: codename, person }).then(setA);
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Heading as="h4">When did a person first have access?</Heading>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <Select inputId="il-q-person" placeholder="Choose a person" options={rows.map((r) => ({ label: r.display_name, value: r.display_name }))} onChange={(o: { value: string } | null) => o && ask(o.value)} />
          </Box>
          {rovoOn ? (
            <Button
              appearance="subtle"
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
        {a?.ok && a.found === false ? <Text>{a.answer ?? 'The ledger has no record of that.'}</Text> : null}
        {a?.ok && a.found ? (
          <Stack space="space.050">
            <Text>{a.firstAccess ? `${a.person} first had recorded access at ${fmt(a.firstAccess.at)}: ${a.firstAccess.how}${row(a.firstAccess.row)}.` : `${a.person} has no recorded open.`}</Text>
            {a.notified ? <Text>{`Notified ${fmt(a.notified.at)}${a.notified.by ? ` by ${a.notified.by}` : ''}${a.notified.via ? ` (${VIA[a.notified.via] ?? a.notified.via})` : ''}${row(a.notified.row)}.`}</Text> : null}
            {a.reason ? <Text>{`Reason given: "${a.reason.text}"${row(a.reason.row)}.`}</Text> : null}
            {a.acknowledged ? <Text>{`Acknowledged ${fmt(a.acknowledged.at)}${row(a.acknowledged.row)}.`}</Text> : null}
            {a.ended ? <Text>{`Access ended ${fmt(a.ended.at)}${row(a.ended.row)}.`}</Text> : null}
            <Text>Row numbers are positions in the matter's record.</Text>
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
};

const SpreadView = ({ rows, names, codename }: { rows: Row[]; names: Record<string, string>; codename: string }) => {
  const now = new Date().toISOString();
  const span = timeline(rows as unknown as SpreadRow[], now);
  const startMs = Date.parse(span.start);
  const endMs = Math.max(Date.parse(span.end), startMs + 60_000);
  const steps = 200;
  const [pos, setPos] = useState(steps);
  const at = new Date(startMs + ((endMs - startMs) * pos) / steps + 1).toISOString();
  const access = whoHadAccessBefore(rows as unknown as SpreadRow[], at);
  const hadIds = new Set(access.had.map((r) => r.account_id));
  const tree = spreadTree(rows as unknown as SpreadRow[]);
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' }) : '');
  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Label labelFor="il-scrub">Move to a moment in time</Label>
        <Range id="il-scrub" min={0} max={steps} step={1} value={pos} onChange={(v) => setPos(v)} />
        <Text>
          {`${access.had.length} ${access.had.length === 1 ? 'person' : 'people'} had recorded access before ${new Date(at).toLocaleString()}`}
          {access.notifiedOnly.length ? `; ${access.notifiedOnly.length} more had been notified but had not opened it.` : '.'}
        </Text>
      </Stack>
      <Stack space="space.075">
        {tree.map((n) => (
          <Box key={n.account_id} paddingInlineStart={n.depth === 0 ? 'space.0' : n.depth === 1 ? 'space.300' : n.depth === 2 ? 'space.600' : 'space.1000'}>
            <Inline space="space.100" alignBlock="center">
              <Text>{n.depth > 0 ? '└' : '•'}</Text>
              <Lozenge appearance={hadIds.has(n.account_id) ? 'success' : 'default'}>{n.display_name}</Lozenge>
              <Text>
                {n.parent
                  ? n.origin === 'notified-only'
                    ? `notified by ${names[n.parent] ?? 'someone'}${n.via ? ` (${VIA[n.via] ?? n.via})` : ''}, has not opened it · ${time(n.at)}`
                    : `${ORIGIN[n.origin].label} by ${names[n.parent] ?? 'someone'}${n.via ? ` (${VIA[n.via] ?? n.via})` : ''} · ${time(n.at)}`
                  : `${ORIGIN[n.origin].label} · ${time(n.at)}`}
              </Text>
            </Inline>
          </Box>
        ))}
      </Stack>
      <Text>Green: had recorded access at the chosen moment. Recorded access means the app saw them open the work; it does not show what they read or understood.</Text>
      <PersonQuery codename={codename} rows={rows} />
    </Stack>
  );
};

interface Exposure {
  ok: boolean;
  message?: string;
  measuredAt?: string;
  couldOpen?: number;
  onList?: number;
  unrecorded?: { accountId: string; name: string }[];
  lostAccess?: { accountId: string; name: string }[];
  itemsMeasured?: number;
  itemsNotMeasured?: number;
}

const ExposureView = ({ matterId, last }: { matterId: string; last: Register['lastExposure'] }) => {
  const [exp, setExp] = useState<Exposure | null>(null);
  const [busy, setBusy] = useState(false);
  const measure = () => {
    setBusy(true);
    call<Exposure>('measureExposure', { matterId })
      .then(setExp)
      .catch(() => setExp({ ok: false, message: 'Could not measure.' }))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.200">
      <Text>How many people could open this work, against how many are on the list. A risk indicator: "could open" says nothing about whether they did.</Text>
      <Inline>
        <Button appearance="primary" onClick={measure} isDisabled={busy}>
          {exp || last ? 'Measure again' : 'Measure now'}
        </Button>
      </Inline>
      {busy ? <Spinner label="Measuring" /> : null}
      {!exp && !busy && last ? (
        <Stack space="space.100">
          <Inline space="space.400">
            <Stack space="space.0">
              <Heading as="h2">{String(last.couldOpen)}</Heading>
              <Text>could open the Jira items</Text>
            </Stack>
            <Stack space="space.0">
              <Heading as="h2">{String(last.onList)}</Heading>
              <Text>are on the list</Text>
            </Stack>
            <Stack space="space.0">
              <Heading as="h2">{String(last.unrecorded)}</Heading>
              <Text>could open it with no record</Text>
            </Stack>
          </Inline>
          <Text>{`Last measured ${fmt(last.at)}, from the matter's record. Measure again to see names and today's numbers.${last.notMeasured ? ` ${last.notMeasured} Confluence page(s) not measured.` : ''}`}</Text>
        </Stack>
      ) : null}
      {!exp && !busy && !last ? <Text>Not measured yet.</Text> : null}
      {exp && !exp.ok ? <SectionMessage appearance="error"><Text>{exp.message ?? 'Could not measure.'}</Text></SectionMessage> : null}
      {exp?.ok ? (
        <Stack space="space.200">
          <Inline space="space.400">
            <Stack space="space.0">
              <Heading as="h2">{String(exp.couldOpen)}</Heading>
              <Text>could open the Jira items</Text>
            </Stack>
            <Stack space="space.0">
              <Heading as="h2">{String(exp.onList)}</Heading>
              <Text>are on the list</Text>
            </Stack>
            <Stack space="space.0">
              <Heading as="h2">{String(exp.unrecorded?.length ?? 0)}</Heading>
              <Text>could open it with no record</Text>
            </Stack>
          </Inline>
          <Text>{`Measured ${new Date(exp.measuredAt ?? '').toLocaleString()} from Jira's browse permissions. ${exp.itemsNotMeasured ? `${exp.itemsNotMeasured} Confluence page(s) not measured.` : ''}`}</Text>
          {(exp.unrecorded?.length ?? 0) > 0 ? (
            <SectionMessage appearance="warning" title="Who to remove, if they do not need it">
              <Stack space="space.050">
                {(exp.unrecorded ?? []).map((u) => (
                  <Text key={u.accountId}>• {u.name}</Text>
                ))}
                <Text>
                  They can open the work through project roles or groups. To shrink the exposure, remove them from the project's roles, or put the issues
                  under an issue security level that only the people on the list can see.
                </Text>
              </Stack>
            </SectionMessage>
          ) : (
            <SectionMessage appearance="success"><Text>Everyone who can open this work is on the list.</Text></SectionMessage>
          )}
          {(exp.lostAccess?.length ?? 0) > 0 ? (
            <Text>{`On the list but can no longer open it: ${(exp.lostAccess ?? []).map((u) => u.name).join(', ')}.`}</Text>
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
};

const AddPerson = ({ matterId, onAdded }: { matterId: string; onAdded: () => void }) => {
  const [person, setPerson] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const add = () =>
    call<{ ok: boolean; message?: string }>('addPerson', { matterId, accountId: person, reason })
      .then((r) => {
        if (r.ok) {
          setMsg({ kind: 'ok', text: 'Added. They appear as Notified until they open the work.' });
          setReason('');
          onAdded();
        } else setMsg({ kind: 'error', text: r.message ?? 'Could not add.' });
      })
      .catch(() => setMsg({ kind: 'error', text: 'Could not add.' }));
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Heading as="h4">Add someone the app could not see</Heading>
        <Text>For example a person told by phone or in a meeting. This is recorded as declared by you.</Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <UserPicker label="Person" name="il-person" onChange={(u) => setPerson(u?.id ?? null)} />
          </Box>
          <Stack space="space.050">
            <Label labelFor="il-told">How and why they were told</Label>
            <Textfield id="il-told" value={reason} onChange={(e) => setReason(e.target.value)} width={320} placeholder="Briefed by phone: needed for the customer notice" />
          </Stack>
          <Button onClick={add} isDisabled={!person || reason.trim().length < 3}>
            Add to the list
          </Button>
        </Inline>
        {msg ? <SectionMessage appearance={msg.kind === 'ok' ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}
      </Stack>
    </Box>
  );
};

/** Evidence by path. Agent check-ins are listed apart: a check-in records that a tool was called, not access. */
const evidenceText = (r: Row) => {
  const parts: string[] = [];
  if (r.evidence_beacon + r.evidence_event > 0)
    parts.push(`${r.evidence_beacon} in page · ${r.evidence_event} view event${r.evidence_event === 1 ? '' : 's'}${r.evidence_beacon && r.evidence_event ? ' · corroborated' : ''}`);
  if (r.agent_checkins) parts.push(`agent check-ins ×${r.agent_checkins}`);
  return parts.length ? parts.join(' · ') : '—';
};

const FILTERS: { key: 'all' | Row['status']; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'pending_ack', label: 'Pending' },
  { key: 'notified', label: 'Notified' },
  { key: 'active', label: 'Active' },
  { key: 'ended', label: 'Ended' },
];

const MatterView = ({ matterId, section, onSection, onBack }: { matterId: string; section: Section; onSection: (s: Section) => void; onBack: () => void }) => {
  const [reg, setReg] = useState<Register | null>(null);
  const [filter, setFilter] = useState<'all' | Row['status']>('all');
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
  const pending = rows.filter((r) => r.status === 'pending_ack').length;
  const hasSimulated = rows.some((r) => r.simulated);
  // The announcement cannot precede the last recorded access; in a demo the scenario clock can be ahead of now.
  const lastSeen = rows.flatMap((r) => [r.first_access_at, r.notified_at]).filter((t): t is string => Boolean(t)).sort().pop() ?? m.created_at;
  const nowMs = Date.now();
  const suggestedMs = Math.max(nowMs, Date.parse(lastSeen) + (m.is_demo ? 10 * 60_000 : 60_000));
  const suggestedAnnouncement = new Date(Math.ceil(suggestedMs / 300_000) * 300_000).toISOString();
  const name = (id: string | null) => (id ? reg.introducedByNames?.[id] ?? id : '—');

  const head = {
    cells: ['Person', 'Status', 'Brought in', 'First access', 'Reason', 'Acknowledged', 'Evidence'].map((c) => ({ key: c, content: c })),
  };
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter);
  const tableRows = shown.map((r) => ({
    key: r.account_id,
    cells: [
      {
        key: 'p',
        content: r.simulated && !r.display_name.includes('(simulated)') ? `${r.display_name} (simulated)` : r.display_name,
      },
      { key: 's', content: <Lozenge appearance={STATUS[r.status].appearance}>{STATUS[r.status].label}</Lozenge> },
      {
        key: 'b',
        content: r.introduced_by
          ? `${fmt(r.notified_at)} by ${name(r.introduced_by)} (${VIA[r.notified_via ?? ''] ?? r.notified_via})`
          : r.first_access_basis === 'opened'
            ? 'Nobody brought them in'
            : '—',
      },
      { key: 'f', content: r.first_access_at ? `${fmt(r.first_access_at)} · ${BASIS[r.first_access_basis ?? ''] ?? r.first_access_basis}` : 'Not opened yet' },
      { key: 'r', content: r.reason ?? '—' },
      { key: 'a', content: fmt(r.ack_at) },
      {
        key: 'e',
        content: evidenceText(r),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={onBack}>
          ← All matters
        </Button>
        <Heading as="h2">{m.codename}</Heading>
        <Lozenge appearance={m.status === 'open' ? 'inprogress' : m.status === 'closed' ? 'success' : 'moved'}>{m.status === 'closed' ? 'sealed' : m.status}</Lozenge>
        {m.is_demo ? <Lozenge appearance="new">Demo scenario</Lozenge> : null}
      </Inline>
      <Text>
        {m.description ?? 'No description'} · flagged {fmt(m.created_at)} by {m.created_by_name} · items:{' '}
        {(reg.items ?? []).map((i) => i.key ?? i.title).join(', ')}
      </Text>
      <Inline space="space.200" alignBlock="center">
        <Text>{rows.length} on the list</Text>
        <Text>{pending} pending acknowledgment</Text>
        <Lozenge appearance={reg.chain?.ok ? 'success' : 'removed'}>
          {reg.chain?.ok ? `Record consistent · ${reg.chain.count} entries` : `Record check failed: ${reg.chain?.problem}`}
        </Lozenge>
      </Inline>
      <SectionMessage appearance="information">
        <Text>{reg.limitation ?? ''}</Text>
      </SectionMessage>
      <Tabs id="il-matter-tabs" selected={Math.max(0, SECTIONS.indexOf(section))} onChange={(i) => onSection(SECTIONS[i] ?? 'register')}>
        <TabList>
          <Tab>Register</Tab>
          <Tab>Spread and time</Tab>
          <Tab>Exposure</Tab>
          <Tab>Close and export</Tab>
        </TabList>
        <TabPanel>
          <Box paddingBlock="space.200">
            <Stack space="space.200">
      <Inline space="space.100">
        {FILTERS.map((f) => (
          <Button key={f.key} appearance={filter === f.key ? 'primary' : 'subtle'} onClick={() => setFilter(f.key)}>
            {`${f.label} (${f.key === 'all' ? rows.length : rows.filter((r) => r.status === f.key).length})`}
          </Button>
        ))}
      </Inline>
      {(reg.unexplained ?? []).map((c) => (
        <UnexplainedCard key={c.account_id} matterId={m.id} c={c} onDone={load} />
      ))}
      <DynamicTable head={head} rows={tableRows} emptyView={<Text>Nobody in this view.</Text>} />
      {m.status === 'open' ? <AddPerson matterId={m.id} onAdded={load} /> : null}
      {m.is_demo ? <DemoPanel matterId={m.id} hasSimulated={hasSimulated} isOpen={m.status === 'open'} onChanged={load} /> : null}
            </Stack>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200">
            <SpreadView codename={m.codename} rows={rows} names={{ ...(reg.introducedByNames ?? {}), ...Object.fromEntries(rows.map((r) => [r.account_id, r.display_name])) }} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200">
            <ExposureView matterId={m.id} last={reg.lastExposure ?? null} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200">
            <CloseView matterId={m.id} codename={m.codename} suggestedAnnouncement={suggestedAnnouncement} />
          </Box>
        </TabPanel>
      </Tabs>
      <Text>
        {live ? 'Live: updates as people open the work.' : 'Updates every 15 seconds.'} Times are shown in your time zone and stored in UTC.
      </Text>
    </Stack>
  );
};

const SuggestionCard = ({ s, onFlag, onDismissed }: { s: Suggestion; onFlag: (key: string) => void; onDismissed: () => void }) => {
  const [dismissing, setDismissing] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dismiss = () =>
    call<{ ok: boolean; message?: string }>('dismissSuggestion', { id: s.id, note })
      .then((r) => (r.ok ? onDismissed() : setError(r.message ?? 'Could not dismiss.')))
      .catch(() => setError('Could not dismiss.'));
  return (
    <SectionMessage appearance="warning" title={`${s.itemKey ?? 'An issue'} may be inside information`}>
      <Stack space="space.100">
        {s.reasons.map((r) => (
          <Text key={r}>• {r}</Text>
        ))}
        <Text>The rules only suggest. The decision is yours.</Text>
        {dismissing ? (
          <Inline space="space.100" alignBlock="end" shouldWrap>
            <Stack space="space.050">
              <Label labelFor={`dismiss-${s.id}`}>Why it is not inside information</Label>
              <Textfield id={`dismiss-${s.id}`} value={note} onChange={(e) => setNote(e.target.value)} width={320} />
            </Stack>
            <Button onClick={dismiss} isDisabled={note.trim().length < 3}>
              Dismiss with this note
            </Button>
          </Inline>
        ) : (
          <Inline space="space.100">
            <Button appearance="primary" onClick={() => onFlag(s.itemKey ?? '')}>
              Flag it
            </Button>
            <Button appearance="subtle" onClick={() => setDismissing(true)}>
              Dismiss
            </Button>
          </Inline>
        )}
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </Stack>
    </SectionMessage>
  );
};

const MattersTab = ({
  selected,
  section,
  setSelected,
  onSection,
}: {
  selected: string | null;
  section: Section;
  setSelected: (id: string | null) => void;
  onSection: (s: Section) => void;
}) => {
  const [home, setHome] = useState<Home | null>(null);
  const [prefill, setPrefill] = useState<string | undefined>(undefined);
  const load = useCallback(() => {
    call<Home>('consoleHome')
      .then(setHome)
      .catch(() => setHome({ ok: false, message: 'Could not load.' }));
  }, []);
  useEffect(load, [load]);
  useLedgerChanges(load);

  if (!home) return <Spinner label="Loading" />;
  if (!home.ok) {
    return (
      <SectionMessage appearance="error" title="Could not load">
        <Text>{home.message ?? ''}</Text>
      </SectionMessage>
    );
  }
  if (!home.officer) {
    return (
      <SectionMessage appearance="information" title="This page is for compliance officers">
        <Text>Ask a site admin to add you as a compliance officer. Your own status appears on any flagged item you open.</Text>
      </SectionMessage>
    );
  }
  if (selected) {
    return (
      <MatterView
        matterId={selected}
        section={section}
        onSection={onSection}
        onBack={() => {
          setSelected(null);
          load();
        }}
      />
    );
  }

  const matters = home.matters ?? [];
  return (
    <Stack space="space.300">
      {home.bootstrapped ? (
        <SectionMessage appearance="success" title="You are the first compliance officer">
          <Text>As a site admin opening the app for the first time, you can flag work and see the register. Add other officers in Setup.</Text>
        </SectionMessage>
      ) : null}
      {matters.length === 0 ? <FirstRun onOpenMatter={(id) => setSelected(id)} onChanged={load} /> : null}
      {(home.suggestions ?? []).map((s) => (
        <SuggestionCard key={s.id} s={s} onFlag={(k) => setPrefill(k)} onDismissed={load} />
      ))}
      <FlagForm onFlagged={(id) => setSelected(id)} initialIssue={prefill} />
      <Heading as="h3">Matters</Heading>
      <DynamicTable
        head={{ cells: ['Codename', 'Status', 'What it is', 'Flagged', ''].map((c) => ({ key: c || 'open', content: c })) }}
        rows={matters.map((m) => ({
          key: m.id,
          cells: [
            {
              key: 'c',
              content: (
                <Inline space="space.050">
                  <Text>{m.codename}</Text>
                  {m.is_demo ? <Lozenge appearance="new">Demo</Lozenge> : null}
                </Inline>
              ),
            },
            { key: 's', content: <Lozenge appearance={m.status === 'open' ? 'inprogress' : m.status === 'closed' ? 'success' : 'moved'}>{m.status === 'closed' ? 'sealed' : m.status}</Lozenge> },
            { key: 'd', content: m.description ?? '—' },
            { key: 'f', content: fmt(m.created_at) },
            { key: 'o', content: <Button onClick={() => setSelected(m.id)}>Open</Button> },
          ],
        }))}
        emptyView={<Text>No matters yet. Run the demo above, or flag an incident to start one.</Text>}
      />
    </Stack>
  );
};

interface LabRecord {
  kind: 'event' | 'beacon';
  name: string;
  product: string;
  itemId: string | null;
  itemKey: string | null;
  accountId: string | null;
  sourceTime: string | null;
  receivedAt: string;
  delayMs: number | null;
}

const LabTab = () => {
  const [rows, setRows] = useState<LabRecord[] | null>(null);
  const load = useCallback(() => {
    call<LabRecord[]>('labLatest')
      .then((r) => setRows(Array.isArray(r) ? r : []))
      .catch(() => setRows([]));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <Stack space="space.200">
      <Text>Developer view: every open the app received, by path (in-page beacon or product event). Account IDs only.</Text>
      <Inline space="space.100">
        <Button onClick={load}>Refresh</Button>
        <Button appearance="subtle" onClick={() => call('labClear').then(load).catch(() => undefined)}>
          Clear log
        </Button>
      </Inline>
      <DynamicTable
        head={{ cells: ['Received', 'Path', 'What', 'Item', 'Account', 'Delay'].map((c) => ({ key: c, content: c })) }}
        rows={(rows ?? []).map((r, i) => ({
          key: `${r.receivedAt}-${i}`,
          cells: [
            { key: 'r', content: fmt(r.receivedAt) },
            { key: 'k', content: <Lozenge appearance={r.kind === 'event' ? 'inprogress' : 'success'}>{r.kind}</Lozenge> },
            { key: 'n', content: r.name },
            { key: 'i', content: `${r.product} ${r.itemKey ?? ''} ${r.itemId ?? ''}`.trim() },
            { key: 'a', content: r.accountId ?? '—' },
            { key: 'd', content: r.delayMs === null ? '—' : `${(r.delayMs / 1000).toFixed(1)} s` },
          ],
        }))}
        emptyView={<Text>Nothing received yet.</Text>}
      />
    </Stack>
  );
};

// ---------------------------------------------------------------- routes (see ./route)

type AppHistory = Awaited<ReturnType<typeof view.createHistory>>;

function useRoute(): [Route | null, (r: Route) => void] {
  const [route, setRoute] = useState<Route | null>(null);
  const history = useRef<AppHistory | null>(null);
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    view
      .createHistory()
      .then((h) => {
        history.current = h;
        setRoute(parseRoute(h.location.pathname));
        unlisten = h.listen((location) => setRoute(parseRoute(location.pathname)));
      })
      .catch(() => setRoute(HOME));
    return () => unlisten?.();
  }, []);
  const go = useCallback((r: Route) => {
    setRoute(r);
    const h = history.current;
    if (h && routePath(r) !== routePath(parseRoute(h.location.pathname))) h.push(routePath(r));
  }, []);
  return [route, go];
}

const TOPS: Top[] = ['matters', 'setup', 'lab'];

const Console = () => {
  const [route, go] = useRoute();
  const [devTools, setDevTools] = useState(false);
  useEffect(() => {
    call<{ on: boolean }>('devTools').then((r) => setDevTools(Boolean(r.on))).catch(() => setDevTools(false));
  }, []);
  const atMatter = Boolean(route?.matter);
  useEffect(() => {
    if (route && !atMatter) view.changeWindowTitle('Insider Ledger').catch(() => undefined);
  }, [route, atMatter]);
  if (!route) return <Spinner label="Loading" />;
  const top: Top = route.top === 'lab' && !devTools ? 'matters' : route.top;
  const open = (id: string | null) => go(id ? { top: 'matters', matter: id, section: 'register' } : HOME);
  return (
    <Box padding="space.300">
      <Tabs id="il-tabs" selected={TOPS.indexOf(top)} onChange={(i) => go({ ...HOME, top: TOPS[i] ?? 'matters' })}>
        <TabList>
          <Tab>Matters</Tab>
          <Tab>Setup</Tab>
          {devTools ? <Tab>Lab</Tab> : null}
        </TabList>
        <TabPanel>
          <Box paddingBlock="space.200">
            <MattersTab selected={route.matter} section={route.section} setSelected={open} onSection={(section) => go({ ...route, top: 'matters', section })} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200">
            <SetupTab onOpenMatter={(id) => open(id)} />
          </Box>
        </TabPanel>
        {devTools ? (
          <TabPanel>
            <Box paddingBlock="space.200">
              <LabTab />
            </Box>
          </TabPanel>
        ) : null}
      </Tabs>
    </Box>
  );
};

const App = () => {
  const context = useProductContext();
  const type = context?.extension?.type as string | undefined;
  if (!type) return null;
  if (type === 'jira:issueViewBackgroundScript' || type === 'confluence:backgroundScript') return <Beacon />;
  if (type === 'jira:globalPage') return <Console />;
  return <Text>Unknown module: {type}</Text>;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
