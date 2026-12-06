// The compliance console (jira:globalPage): matters, one matter, setup; and the view for everyone else.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  DatePicker,
  DynamicTable,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  TimePicker,
} from '@forge/react';
import { view } from '@forge/bridge';
import { call, fmt, fromUtcParts, short, useLedgerChanges } from './common';
import { Explainer, FirstRun } from './demo';
import { stateOf } from './labels';
import { MatterView } from './matter';
import { HOME, parseRoute, routePath, type Route, type Section, type Top } from './route';
import { SetupTab } from './setup';

interface MatterSummary {
  id: string;
  codename: string;
  status: string;
  end_kind?: string | null;
  description: string | null;
  created_at: string;
  is_demo: boolean;
  people?: number;
  pending?: number;
  entries?: number;
  last_at?: string | null;
}
interface Suggestion {
  id: string;
  itemKey: string | null;
  reasons: string[];
  created_at: string;
}
interface Mine {
  ok: boolean;
  matters?: { matter: string; status: string; since: string | null; ended: string | null; acknowledged: boolean; sample: boolean; canAcknowledge?: boolean }[];
}
interface ListedNotice {
  intro: string;
  duties: string[];
  confirm: string;
}
interface Home {
  ok: boolean;
  officer?: boolean;
  bootstrapped?: boolean;
  matters?: MatterSummary[];
  suggestions?: Suggestion[];
  /** Suggestions on issues this officer cannot open: counted, not shown. */
  suggestionsHidden?: number;
  /** The check of which issues this officer can open failed, so no suggestion is shown. */
  suggestionsUnchecked?: boolean;
  mine?: Mine | null;
  notice?: ListedNotice;
  message?: string;
}

const FlagForm = ({ onFlagged, initialIssue }: { onFlagged: (matterId: string) => void; initialIssue?: string }) => {
  const [issue, setIssue] = useState(initialIssue ?? '');
  useEffect(() => {
    if (initialIssue) setIssue(initialIssue);
  }, [initialIssue]);
  const [codename, setCodename] = useState('');
  const [description, setDescription] = useState('');
  const [earlier, setEarlier] = useState(false);
  const [idDate, setIdDate] = useState('');
  const [idTime, setIdTime] = useState('');
  const [idNote, setIdNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const identified = earlier ? { identifiedAt: fromUtcParts(idDate, idTime), identifiedNote: idNote } : {};
  const submit = () => {
    setBusy(true);
    setMessage(null);
    call<{ ok: boolean; matterId?: string; message?: string; backfilled?: number; itemKey?: string; codename?: string }>('flagIssue', { issue, codename, description, ...identified })
      .then((r) => {
        if (r.ok && r.matterId) onFlagged(r.matterId);
        else setMessage({ kind: 'error', text: r.message ?? 'Could not flag it.' });
      })
      .catch(() => setMessage({ kind: 'error', text: 'Could not flag it.' }))
      .finally(() => setBusy(false));
  };
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.100">
        <Heading as="h4">Flag work as inside information</Heading>
        <Text size="small" color="color.text.subtle">
          You decide. Or flag from the issue itself: ••• → Insider Ledger.
        </Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="il-issue">Issue key or page link</Label>
            <Textfield id="il-issue" placeholder="INC-1" value={issue} onChange={(e) => setIssue(e.target.value)} width={180} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-codename">Codename</Label>
            <Textfield id="il-codename" placeholder="Falcon" value={codename} onChange={(e) => setCodename(e.target.value)} width={150} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-desc">What it is (optional)</Label>
            <Textfield id="il-desc" placeholder="Security incident on a revenue system" value={description} onChange={(e) => setDescription(e.target.value)} width={300} />
          </Stack>
          <Button appearance="primary" onClick={submit} isDisabled={busy || !issue || !codename || (earlier && (!idDate || !idTime || idNote.trim().length < 3))}>
            Flag
          </Button>
        </Inline>
        {earlier ? (
          <Inline space="space.200" alignBlock="end" shouldWrap>
            <Stack space="space.050">
              <Label labelFor="il-id-date">Identified on (UTC)</Label>
              <DatePicker placeholder="YYYY-MM-DD" id="il-id-date" value={idDate} onChange={setIdDate} dateFormat="YYYY-MM-DD" />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="il-id-time">At (UTC)</Label>
              <TimePicker placeholder="HH:mm" id="il-id-time" value={idTime} onChange={setIdTime} timeIsEditable timeFormat="HH:mm" />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="il-id-note">How you know</Label>
              <Textfield id="il-id-note" placeholder="Decided on the 09:30 call with the CFO" value={idNote} onChange={(e) => setIdNote(e.target.value)} width={300} />
            </Stack>
            <Button appearance="subtle" onClick={() => setEarlier(false)}>
              Use the time I flag it
            </Button>
          </Inline>
        ) : (
          <Inline>
            <Button appearance="subtle" spacing="compact" onClick={() => setEarlier(true)}>
              Identified earlier than now?
            </Button>
          </Inline>
        )}
        {message ? <ErrorMessage>{message.text}</ErrorMessage> : null}
      </Stack>
    </Box>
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
        <Text>{`${s.reasons.join(' · ')}. The rules only suggest; you decide.`}</Text>
        {dismissing ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Textfield value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it is not inside information" width={300} />
            <Button onClick={dismiss} isDisabled={note.trim().length < 3}>
              Dismiss
            </Button>
            <Button appearance="subtle" onClick={() => setDismissing(false)}>
              Cancel
            </Button>
          </Inline>
        ) : (
          <Inline space="space.100">
            <Button appearance="primary" onClick={() => onFlag(s.itemKey ?? '')}>
              Flag it
            </Button>
            <Button appearance="subtle" onClick={() => setDismissing(true)}>
              Not inside information
            </Button>
          </Inline>
        )}
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </Stack>
    </SectionMessage>
  );
};

/** Reading the notice and acknowledging it here, for someone on a list who has not opened the work. */
const AcknowledgeHere = ({ matter, notice, onDone }: { matter: string; notice: ListedNotice; onDone: () => void }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ack = () => {
    setBusy(true);
    call<{ ok: boolean; message?: string }>('acknowledgeListed', { matter })
      .then((r) => (r.ok ? onDone() : setMsg(r.message ?? 'Could not record it.')))
      .catch(() => setMsg('Could not record it.'))
      .finally(() => setBusy(false));
  };
  if (!open) {
    return (
      <Inline>
        <Button appearance="primary" spacing="compact" onClick={() => setOpen(true)}>
          Read and acknowledge
        </Button>
      </Inline>
    );
  }
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large', maxWidth: '640px' }}>
      <Stack space="space.100">
        <Text weight="semibold">{`Flagged as inside information · ${matter}`}</Text>
        <Text>{notice.intro}</Text>
        {notice.duties.map((d) => (
          <Text key={d}>{`• ${d}`}</Text>
        ))}
        <Text size="small">{notice.confirm}</Text>
        <Inline space="space.100">
          <Button appearance="primary" onClick={ack} isDisabled={busy}>
            Acknowledge
          </Button>
          <Button appearance="subtle" onClick={() => setOpen(false)}>
            Later
          </Button>
        </Inline>
        {msg ? <ErrorMessage>{msg}</ErrorMessage> : null}
      </Stack>
    </Box>
  );
};

/** Anyone who is not an officer sees only their own status (08_ux_and_copy.md section 7), and can acknowledge here. */
const NotOfficer = ({ mine, notice, onChanged }: { mine?: Mine | null; notice?: ListedNotice; onChanged: () => void }) => {
  const list = mine?.matters ?? [];
  return (
    <Stack space="space.200">
      <Heading as="h3">Your status</Heading>
      {list.length === 0 ? (
        <Text>You are not on any insider list recorded here.</Text>
      ) : (
        list.map((x) => (
          <Stack key={x.matter} space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={x.status.startsWith('active') ? 'moved' : 'success'}>{x.status.startsWith('active') ? 'On the list' : 'Lifted'}</Lozenge>
              <Text weight="semibold">{x.matter}</Text>
              {x.sample ? <Lozenge appearance="new">Sample</Lozenge> : null}
              <Text>{`since ${short(x.since)}${x.acknowledged ? ' · acknowledged' : ' · not acknowledged yet'}${x.ended ? ` · ended ${short(x.ended)}` : ''}`}</Text>
            </Inline>
            {x.canAcknowledge && notice ? <AcknowledgeHere matter={x.matter} notice={notice} onDone={onChanged} /> : null}
          </Stack>
        ))
      )}
    </Stack>
  );
};

const MattersTab = ({ selected, section, setSelected, onSection }: { selected: string | null; section: Section; setSelected: (id: string | null, section?: Section) => void; onSection: (s: Section) => void }) => {
  const [home, setHome] = useState<Home | null>(null);
  const [prefill, setPrefill] = useState<string | undefined>(undefined);
  const [how, setHow] = useState(false);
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
  if (!home.officer) return <NotOfficer mine={home.mine} notice={home.notice} onChanged={load} />;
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
          <Text>Add others in Setup.</Text>
        </SectionMessage>
      ) : null}
      {matters.length === 0 ? <FirstRun onOpenMatter={(id) => setSelected(id, 'spread')} onChanged={load} /> : null}
      {matters.length > 0 ? (
        how ? (
          <Box padding="space.300" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
            <Stack space="space.150">
              <Explainer />
              <Inline>
                <Button appearance="subtle" onClick={() => setHow(false)}>
                  Hide
                </Button>
              </Inline>
            </Stack>
          </Box>
        ) : (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text color="color.text.subtle">Insider lists built from the work: flag, record, seal.</Text>
            <Button appearance="subtle" spacing="compact" onClick={() => setHow(true)}>
              How it works
            </Button>
          </Inline>
        )
      ) : null}
      {(home.suggestions ?? []).map((s) => (
        <SuggestionCard key={s.id} s={s} onFlag={(k) => setPrefill(k)} onDismissed={load} />
      ))}
      {home.suggestionsUnchecked ? (
        <Text size="small" color="color.text.subtle">Suggestions are hidden because Jira could not confirm which issues you can open. Reload the page to try again.</Text>
      ) : (home.suggestionsHidden ?? 0) > 0 ? (
        <Text size="small" color="color.text.subtle">
          {`${home.suggestionsHidden === 1 ? '1 suggestion is' : `${home.suggestionsHidden} suggestions are`} on work you cannot open, so ${home.suggestionsHidden === 1 ? 'it is' : 'they are'} not shown here. An officer who can open it sees it.`}
        </Text>
      ) : null}
      {matters.length ? (
        <Stack space="space.100">
          <Heading as="h3">Matters</Heading>
          <DynamicTable
            head={{ cells: ['Matter', 'Status', 'What it is', 'On the list', 'Pending', 'Flagged', 'Last activity', ''].map((c) => ({ key: c || 'open', content: c })) }}
            rows={matters.map((m) => {
              const st = stateOf(m.status, m.end_kind);
              return {
                key: m.id,
                cells: [
                  {
                    key: 'c',
                    content: (
                      <Inline space="space.075" alignBlock="center">
                        <Text weight="semibold">{m.codename}</Text>
                        {m.is_demo ? <Lozenge appearance="new">Sample</Lozenge> : null}
                      </Inline>
                    ),
                  },
                  { key: 's', content: <Lozenge appearance={st.look}>{st.label}</Lozenge> },
                  { key: 'd', content: (m.description ?? '—').replace(/^Demo scenario: (\w)/, (_, c: string) => c.toUpperCase()) },
                  { key: 'p', content: String(m.people ?? '—') },
                  { key: 'q', content: m.status === 'closed' ? '—' : m.pending ? <Lozenge appearance="moved">{String(m.pending)}</Lozenge> : '0' },
                  { key: 'f', content: short(m.created_at) },
                  { key: 'l', content: m.last_at ? short(m.last_at) : '—' },
                  { key: 'o', content: <Button onClick={() => setSelected(m.id)}>Open</Button> },
                ],
              };
            })}
            rowsPerPage={15}
          />
        </Stack>
      ) : null}
      <FlagForm onFlagged={(id) => setSelected(id)} initialIssue={prefill} />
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

/** Developer view, only where IL_DEV_TOOLS is set: every open the app received, by path. */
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
      <Text>Developer view: every open received, by path. Account IDs only.</Text>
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

export const Console = () => {
  const [route, go] = useRoute();
  const [devTools, setDevTools] = useState(false);
  useEffect(() => {
    call<{ on: boolean }>('devTools')
      .then((r) => setDevTools(Boolean(r.on)))
      .catch(() => setDevTools(false));
  }, []);
  const atMatter = Boolean(route?.matter);
  useEffect(() => {
    if (route && !atMatter) view.changeWindowTitle('Insider Ledger').catch(() => undefined);
  }, [route, atMatter]);
  if (!route) return <Spinner label="Loading" />;
  // The Lab is a developer tool: reachable at /lab where dev tools are on, never shown as a tab otherwise.
  const tops: Top[] = route.top === 'lab' && devTools ? ['matters', 'setup', 'lab'] : ['matters', 'setup'];
  const top: Top = tops.includes(route.top) ? route.top : 'matters';
  const open = (id: string | null, section: Section = 'register') => go(id ? { top: 'matters', matter: id, section } : HOME);
  return (
    <Box padding="space.300">
      <Tabs id="il-tabs" selected={tops.indexOf(top)} onChange={(i) => go({ ...HOME, top: tops[i] ?? 'matters' })}>
        <TabList>
          <Tab>Matters</Tab>
          <Tab>Setup</Tab>
          {tops.includes('lab') ? <Tab>Lab</Tab> : null}
        </TabList>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            <MattersTab selected={route.matter} section={route.section} setSelected={open} onSection={(section) => go({ ...route, top: 'matters', section })} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
            <SetupTab onOpenMatter={(id) => open(id, 'spread')} />
          </Box>
        </TabPanel>
        {tops.includes('lab') ? (
          <TabPanel>
            <Box paddingBlock="space.200" xcss={{ width: '100%' }}>
              <LabTab />
            </Box>
          </TabPanel>
        ) : null}
      </Tabs>
    </Box>
  );
};
