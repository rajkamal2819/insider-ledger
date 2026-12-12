// The "Close and export" tab of a matter (F9) and the lost-access proposals (F7).
import { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Button,
  Code,
  DatePicker,
  DynamicTable,
  Frame,
  Heading,
  Inline,
  Label,
  Lozenge,
  ProgressTracker,
  RadioGroup,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  TimePicker,
} from '@forge/react';
import { events, router } from '@forge/bridge';
import { call, fmtUtc, fromUtcParts, useLedgerChanges, utcParts } from './common';

interface Lifecycle {
  ok: boolean;
  message?: string;
  matter?: {
    id: string;
    status: 'open' | 'disclosed' | 'closed';
    closeState: string;
    anchorState: string;
    anchorDetail: string | null;
    disclosedAt: string | null;
    disclosedRef: string | null;
    endKind: 'announced' | 'stood-down';
    sealHash: string | null;
    sealedAt: string | null;
    entryCount: number | null;
    isDemo: boolean;
    archiveKey?: string | null;
    archivedAt?: string | null;
    archiveProject?: string | null;
  };
  proposals?: { accountId: string; name: string; at: string; basis: string; detected: boolean; note: string | null; lostAt?: string | null; simulated: boolean }[];
  channels?: { key: string; label: string }[];
  attestation?: { at: string; by: string | null; line: string; answers: { channel: string; answer: string }[]; note: string | null } | null;
  losses?: { accountId: string; name: string; detectedAt: string; simulated?: boolean }[];
}

interface Report {
  ok: boolean;
  summary: string;
  anchors?: { anchors: number; matched: number; mismatch: { count: number; hash: string } | null; issue: string | null } | null;
  chain: { ok: boolean; count: number; head: string | null; firstBadSeq: number | null; problem: string | null };
  seal: { supplied: boolean; matches: boolean | null };
  evidence: { checked: boolean; ok: boolean | null; covered: number };
  sealFrom: string;
  sealInApp: string | null;
}

type Result = { ok: boolean; message?: string };

const BASIS_LABEL: Record<string, string> = {
  disclosed: 'announcement',
  'stood-down': 'recording stopped',
  'after-end': 'began after that · left off the list',
  'permission-removed': 'lost access (detected at)',
  manual: 'set by compliance',
};

/** How recording stopped, for the end-times and sealed lines. */
function endedText(m: NonNullable<Lifecycle['matter']>): string {
  if (m.endKind === 'stood-down') return `Closed without an announcement ${fmtUtc(m.disclosedAt)}${m.disclosedRef ? ` ("${m.disclosedRef}")` : ''}`;
  return `Announced ${fmtUtc(m.disclosedAt)}${m.disclosedRef ? ` (${m.disclosedRef})` : ''}`;
}

/** The console side of the tools Frame: tells the frame which matter is open. */
const ToolsFrame = ({ matterId, codename, sealed, status }: { matterId: string; codename: string; sealed: boolean; status: string }) => {
  useEffect(() => {
    const ctx = { matterId, codename, sealed, status };
    const sub = events.on('IL_TOOLS_READY', () => events.emit('IL_TOOLS_CONTEXT', ctx));
    // In case the frame was ready before this listener.
    const t = setTimeout(() => void events.emit('IL_TOOLS_CONTEXT', ctx), 1500);
    return () => {
      clearTimeout(t);
      sub.then((s) => s.unsubscribe()).catch(() => undefined);
    };
  }, [matterId, codename, sealed, status]);
  return <Frame resource="tools" />;
};

const Check = ({ label, state, detail }: { label: string; state: 'pass' | 'fail' | 'skip'; detail: string }) => (
  <Inline space="space.100" alignBlock="start">
    <Lozenge appearance={state === 'pass' ? 'success' : state === 'fail' ? 'removed' : 'default'}>{state === 'pass' ? 'Passed' : state === 'fail' ? 'Failed' : 'Not run'}</Lozenge>
    <Stack space="space.0">
      <Text weight="medium">{label}</Text>
      <Text>{detail}</Text>
    </Stack>
  </Inline>
);

const VerifyStored = ({ matterId, onRun }: { matterId: string; onRun?: () => void }) => {
  const [r, setR] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    onRun?.();
    call<{ ok: boolean; report?: Report }>('verifyMatter', { matterId })
      .then((x) => setR(x.report ?? null))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Button onClick={run} isDisabled={busy}>
          Verify the stored record
        </Button>
        {busy ? <Spinner size="small" /> : null}
      </Inline>
      {r ? (
        <SectionMessage appearance={r.ok ? 'success' : r.chain.ok && r.seal.matches === null ? 'warning' : 'error'} title={r.summary}>
          <Stack space="space.100">
            <Check label="1 · The chain is consistent" state={r.chain.ok ? 'pass' : 'fail'} detail={r.chain.ok ? `${r.chain.count} entries.` : (r.chain.problem ?? '')} />
            <Check
              label="2 · The last hash matches the seal in Jira"
              state={r.seal.matches === null ? 'skip' : r.seal.matches ? 'pass' : 'fail'}
              detail={r.seal.matches === null ? `No seal found (${r.sealFrom}).` : `Read from ${r.sealFrom}, not from the app's database.`}
            />
            <Check
              label="3 · The evidence matches the sealed digest"
              state={!r.evidence.checked ? 'skip' : r.evidence.ok ? 'pass' : 'fail'}
              detail={r.evidence.checked ? `${r.evidence.covered} evidence rows.` : 'Not sealed yet.'}
            />
            {r.anchors?.issue && r.anchors.anchors > 0 ? (
              <Check
                label="+ · The daily anchors in Jira match"
                state={r.anchors.mismatch ? 'fail' : 'pass'}
                detail={
                  r.anchors.mismatch
                    ? `The anchor for entries 1–${r.anchors.mismatch.count} on ${r.anchors.issue} does not match: the record changed after it was anchored.`
                    : `${r.anchors.anchors === 1 ? '1 anchor' : `${r.anchors.anchors} anchors`} on ${r.anchors.issue}, written while the matter was open.`
                }
              />
            ) : null}
          </Stack>
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

const Losses = ({ matterId, losses, onDone }: { matterId: string; losses: NonNullable<Lifecycle['losses']>; onDone: () => void }) => {
  const [msg, setMsg] = useState<string | null>(null);
  const decide = (accountId: string, decision: 'confirm' | 'dismiss') =>
    call<Result>('decideLoss', { matterId, accountId, decision }).then((r) => (r.ok ? onDone() : setMsg(r.message ?? 'Could not save.')));
  if (!losses.length) return null;
  return (
    <SectionMessage appearance="warning" title="Lost access to the work, found by the hourly check">
      <Stack space="space.100">
        <Text>
          They can no longer open the matter's Jira items, but they may still know the information, so they stay on the list until the announcement. End their access now only if you know they no longer have it. The real moment is unknown, so the end time would be when the loss was detected.
        </Text>
        {losses.map((l) => (
          <Inline key={l.accountId} space="space.100" alignBlock="center" shouldWrap>
            <Text>{`${l.name} · detected ${fmtUtc(l.detectedAt)}${l.simulated ? ' (simulated)' : ''}`}</Text>
            <Button appearance="subtle" onClick={() => decide(l.accountId, 'dismiss')}>
              Keep on the list
            </Button>
            <Button onClick={() => decide(l.accountId, 'confirm')}>
              End access at the detected time
            </Button>
          </Inline>
        ))}
        {msg ? <Text>{msg}</Text> : null}
      </Stack>
    </SectionMessage>
  );
};

const DiscloseForm = ({ matterId, suggested, onDone }: { matterId: string; suggested: string; onDone: () => void }) => {
  const init = utcParts(suggested);
  const [mode, setMode] = useState<'announce' | 'stand-down'>('announce');
  const [date, setDate] = useState(init.date);
  const [time, setTime] = useState(init.time);
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const announcing = mode === 'announce';
  const switchTo = (next: 'announce' | 'stand-down') => {
    setMode(next);
    setConfirming(false);
    setMsg(null);
  };
  const submit = () => {
    setBusy(true);
    const at = fromUtcParts(date, time);
    const req = announcing
      ? call<Result>('disclose', { matterId, announcedAt: at, reference: ref })
      : call<Result>('standDown', { matterId, endedAt: at, reason });
    req
      .then((r) => (r.ok ? onDone() : setMsg(r.message ?? 'Could not record it.')))
      .finally(() => setBusy(false));
  };
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.150">
        <Heading as="h4">{announcing ? '1 · Record the announcement' : '1 · Close without an announcement'}</Heading>
        <Text>
          {announcing
            ? 'When it went public. Notices stop, nobody new is added, and each person gets a proposed end time. Anyone who first opened the work after that time stays in the record and is left off the list.'
            : 'For a matter that will not be announced, for example when it turned out not to be inside information. Your reason goes into the record. Notices stop, nobody new is added, and each person gets a proposed end time.'}
        </Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="il-ann-date">{announcing ? 'Date (UTC)' : 'Recording stops, date (UTC)'}</Label>
            <DatePicker placeholder="YYYY-MM-DD" id="il-ann-date" value={date} onChange={setDate} dateFormat="YYYY-MM-DD" />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-ann-time">Time (UTC)</Label>
            <TimePicker placeholder="HH:mm" id="il-ann-time" value={time} onChange={setTime} timeIsEditable timeFormat="HH:mm" />
          </Stack>
          {announcing ? (
            <Stack space="space.050">
              <Label labelFor="il-ann-ref">Reference</Label>
              <Textfield id="il-ann-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="RNS 4512X" width={200} />
            </Stack>
          ) : null}
        </Inline>
        {announcing ? null : (
          <Stack space="space.050">
            <Label labelFor="il-stand-reason">Why it is closing without an announcement</Label>
            <Textfield
              id="il-stand-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Assessed with legal counsel: no material impact; not inside information."
              maxLength={200}
            />
          </Stack>
        )}
        {confirming ? (
          <Inline space="space.100">
            <Button appearance="warning" onClick={submit} isDisabled={busy}>
              {announcing ? `Yes, record ${date} ${time} UTC` : `Yes, stop recording at ${date} ${time} UTC`}
            </Button>
            <Button appearance="subtle" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </Inline>
        ) : (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Button appearance="primary" onClick={() => setConfirming(true)} isDisabled={!date || !time || (!announcing && reason.trim().length < 5)}>
              {announcing ? 'Record the announcement' : 'Close without an announcement'}
            </Button>
            <Button appearance="subtle" onClick={() => switchTo(announcing ? 'stand-down' : 'announce')}>
              {announcing ? 'Not announcing it?' : 'Back to the announcement'}
            </Button>
          </Inline>
        )}
        {msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : null}
      </Stack>
    </Box>
  );
};

/** The blind-spot sign-off: for each channel the app cannot see, not used, or everyone told that way is on the list. */
const SignOff = ({ data, onDone }: { data: Lifecycle; onDone: () => void }) => {
  const m = data.matter!;
  const channels = data.channels ?? [];
  const att = data.attestation ?? null;
  const [editing, setEditing] = useState(!att);
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries((att?.answers ?? []).map((a) => [a.channel, a.answer])));
  const [note, setNote] = useState(att?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = () => {
    setBusy(true);
    setMsg(null);
    call<Result>('attest', { matterId: m.id, answers, note })
      .then((r) => {
        if (r.ok) {
          setEditing(false);
          onDone();
        } else setMsg(r.message ?? 'Could not record the sign-off.');
      })
      .catch(() => setMsg('Could not record the sign-off.'))
      .finally(() => setBusy(false));
  };
  if (att && !editing) {
    return (
      <SectionMessage appearance="success" title="3 · What the app cannot see: signed off">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>{`${fmtUtc(att.at)}: ${att.line}.${att.note ? ` "${att.note}"` : ''} It is sealed with the list and printed in the export.`}</Text>
          <Button appearance="subtle" spacing="compact" onClick={() => setEditing(true)}>
            Change
          </Button>
        </Inline>
      </SectionMessage>
    );
  }
  return (
    <Box padding="space.200" backgroundColor="color.background.accent.yellow.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.150">
        <Heading as="h4">3 · What the app cannot see</Heading>
        <Text>
          The app sees Jira and Confluence only. For each channel below, say whether it was used for this matter. If someone was told that way and is not on the list, add them on the Register first, with when they were told: you can until you seal.
        </Text>
        {channels.map((c) => (
          <Inline key={c.key} space="space.200" alignBlock="center" shouldWrap>
            <Box xcss={{ width: '260px' }}>
              <Text weight="medium">{c.label}</Text>
            </Box>
            <RadioGroup
              name={`il-ch-${c.key}`}
              value={answers[c.key]}
              options={[
                { name: `il-ch-${c.key}`, value: 'not-used', label: 'Not used for this matter' },
                { name: `il-ch-${c.key}`, value: 'on-list', label: 'Used: everyone told is on the list' },
              ]}
              onChange={(e) => setAnswers((a) => ({ ...a, [c.key]: (e.target as unknown as { value: string }).value }))}
            />
          </Inline>
        ))}
        <Inline>
          <Button appearance="subtle" spacing="compact" onClick={() => setAnswers(Object.fromEntries(channels.map((c) => [c.key, 'not-used'])))}>
            None of these were used
          </Button>
        </Inline>
        <Textfield value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to add (optional), e.g. the board call on 4 Dec was minuted" />
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button appearance="primary" onClick={save} isDisabled={busy || channels.some((c) => !answers[c.key])}>
            Sign off
          </Button>
          {att ? (
            <Button appearance="subtle" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          ) : null}
        </Inline>
        <Text size="small" color="color.text.subtle">
          Signing records: "I have checked how this information was shared outside Jira and Confluence. For each channel, it was either not used, or everyone told through it is on this list."
        </Text>
        {msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : null}
      </Stack>
    </Box>
  );
};

const EndTimes = ({ data, onChanged, me }: { data: Lifecycle; onChanged: () => void; me?: string }) => {
  const m = data.matter!;
  const proposals = data.proposals ?? [];
  // The viewer reads as "You", as on every other tab.
  const nameOf = (p: { accountId: string; name: string }) => (p.accountId === me ? 'You' : p.name);
  const [who, setWho] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const pick = (accountId: string, at: string, suggestedNote = '') => {
    setWho(accountId);
    setDate(utcParts(at).date);
    setTime(utcParts(at).time);
    if (suggestedNote) setNote(suggestedNote);
  };
  const chosen = proposals.find((x) => x.accountId === who);
  const adjust = () =>
    call<Result>('adjustEnd', { matterId: m.id, accountId: who, at: fromUtcParts(date, time), note }).then((r) => {
      if (r.ok) {
        setMsg(null);
        setNote('');
        onChanged();
      } else setMsg(r.message ?? 'Could not change it.');
    });
  const close = () => {
    setBusy(true);
    call<Result>('closeMatter', { matterId: m.id })
      .then((r) => (r.ok ? onChanged() : setMsg(r.message ?? 'Could not start closing.')))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.200">
      <Heading as="h4">2 · Review each end time</Heading>
      <Text>{`${endedText(m)}. Each person leaves the list at the time below.`}</Text>
      <DynamicTable
        head={{ cells: ['Person', 'Access ends (UTC)', 'Basis', 'Note'].map((c) => ({ key: c, content: c })) }}
        rows={proposals.map((p) => ({
          key: p.accountId,
          cells: [
            { key: 'n', content: p.simulated ? `${p.name} · simulated` : nameOf(p) },
            { key: 'a', content: fmtUtc(p.at) },
            { key: 'b', content: BASIS_LABEL[p.basis] ?? p.basis },
            {
              key: 'o',
              content: p.note ? (
                p.note
              ) : p.lostAt ? (
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text size="small">{`Lost access to the work ${fmtUtc(p.lostAt)}. Still listed until the end unless you change it.`}</Text>
                  <Button appearance="subtle" spacing="compact" onClick={() => pick(p.accountId, p.lostAt as string, 'No longer had the work; no other access known.')}>
                    Use that time
                  </Button>
                </Inline>
              ) : (
                '—'
              ),
            },
          ],
        }))}
      />
      <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
        <Stack space="space.100">
          <Text weight="medium">Change one end time</Text>
          <Inline space="space.150" alignBlock="end" shouldWrap>
            <Box xcss={{ width: '220px' }}>
              <Select
                inputId="il-end-who"
                placeholder="Person"
                value={chosen ? { label: nameOf(chosen), value: chosen.accountId } : null}
                options={proposals.map((p) => ({ label: nameOf(p), value: p.accountId }))}
                onChange={(o: { value: string } | null) => {
                  const p = proposals.find((x) => x.accountId === o?.value);
                  if (p) pick(p.accountId, p.at);
                  else setWho(null);
                }}
              />
            </Box>
            <DatePicker placeholder="YYYY-MM-DD" value={date} onChange={setDate} dateFormat="YYYY-MM-DD" />
            <TimePicker placeholder="HH:mm" value={time} onChange={setTime} timeIsEditable timeFormat="HH:mm" />
            <Textfield value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (required)" width={240} />
            <Button onClick={adjust} isDisabled={!who || note.trim().length < 3}>
              Save
            </Button>
          </Inline>
        </Stack>
      </Box>
      <SignOff data={data} onDone={onChanged} />
      <Heading as="h4">4 · Seal</Heading>
      <Text>Writes the end times, seals the record and copies the seal onto the root issue, where Jira keeps its own copy. The matter then becomes read-only.</Text>
      {confirming ? (
        <Inline space="space.100">
          <Button appearance="warning" onClick={close} isDisabled={busy}>
            Yes, close and seal
          </Button>
          <Button appearance="subtle" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </Inline>
      ) : (
        <Inline>
          <Button appearance="primary" onClick={() => setConfirming(true)} isDisabled={!data.attestation}>
            Confirm end times and seal
          </Button>
        </Inline>
      )}
      {msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : null}
    </Stack>
  );
};

/** Keeps the sealed files in a Jira issue, so the list outlives the app. */
const KeepInJira = ({ matterId, archiveKey, archived, defaultProject, onDone }: { matterId: string; archiveKey: string | null; archived: boolean; defaultProject: string | null; onDone: () => void }) => {
  const [projects, setProjects] = useState<{ key: string; name: string }[] | null>(null);
  const [project, setProject] = useState<string | null>(defaultProject);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (archiveKey) return; // the matter already has its record issue
    call<{ ok: boolean; projects?: { key: string; name: string }[] }>('taskProjects')
      .then((r) => setProjects(r.projects ?? []))
      .catch(() => setProjects([]));
  }, [archiveKey]);
  if (archiveKey && archived) {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{`The sealed files are kept in ${archiveKey}, so they outlive the app.`}</Text>
        <Button appearance="subtle" spacing="compact" onClick={() => void router.open(`/browse/${archiveKey}`).catch(() => undefined)}>
          Open it
        </Button>
      </Inline>
    );
  }
  const keep = () => {
    setBusy(true);
    setMsg(null);
    call<{ ok: boolean; key?: string; message?: string }>('archiveMatter', { matterId, projectKey: project })
      .then((r) => (r.ok ? onDone() : setMsg(r.message ?? 'Could not keep the files.')))
      .catch(() => setMsg('Could not keep the files.'))
      .finally(() => setBusy(false));
  };
  const chosen = (projects ?? []).find((p) => p.key === project);
  if (archiveKey) {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{`The daily anchors are on ${archiveKey}. Attach the sealed files there too, so they outlive the app.`}</Text>
        <Button onClick={keep} isDisabled={busy}>
          Attach the sealed files
        </Button>
        {busy ? <Spinner size="small" /> : null}
        {msg ? <Text color="color.text.danger">{msg}</Text> : null}
      </Inline>
    );
  }
  return (
    <Stack space="space.100">
      <Text>Uninstalling the app deletes its data. Keep the sealed files in a Jira issue too: pick a project only compliance can see.</Text>
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Box xcss={{ width: '280px' }}>
          <Select
            inputId="il-keep-project"
            isLoading={!projects}
            placeholder="Project"
            value={chosen ? { label: `${chosen.name} (${chosen.key})`, value: chosen.key } : null}
            options={(projects ?? []).map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
            onChange={(o: { value: string } | null) => setProject(o?.value ?? null)}
          />
        </Box>
        <Button onClick={keep} isDisabled={!project || busy}>
          Keep a copy in Jira
        </Button>
        {busy ? <Spinner size="small" /> : null}
      </Inline>
      {msg ? <Text color="color.text.danger">{msg}</Text> : null}
    </Stack>
  );
};

const STAGES = ['Announce', 'End times', 'Seal', 'Export'];

export const CloseView = ({ matterId, codename, suggestedAnnouncement, onVerify, me }: { matterId: string; codename: string; suggestedAnnouncement: string; onVerify?: () => void; me?: string }) => {
  const [data, setData] = useState<Lifecycle | null>(null);
  const [tools, setTools] = useState(false);
  const load = useCallback(() => {
    call<Lifecycle>('lifecycle', { matterId })
      .then(setData)
      .catch(() => setData({ ok: false, message: 'Could not load.' }));
  }, [matterId]);
  useEffect(load, [load]);
  useLedgerChanges(load, matterId);
  const closing = data?.matter && data.matter.closeState !== 'none' && data.matter.closeState !== 'done';
  useEffect(() => {
    if (!closing) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [closing, load]);

  if (!data) return <Spinner label="Loading" />;
  if (!data.ok || !data.matter) return <SectionMessage appearance="error"><Text>{data.message ?? 'Could not load.'}</Text></SectionMessage>;
  const m = data.matter;
  const stage = m.status === 'open' ? 0 : m.status === 'closed' ? 3 : m.closeState === 'none' ? 1 : 2;

  return (
    <Stack space="space.300">
      <ProgressTracker
        label="Closing steps"
        items={STAGES.map((label, i) => ({ id: label, label, percentageComplete: i < stage ? 100 : 0, status: i < stage ? 'visited' : i === stage ? 'current' : 'unvisited' }))}
      />
      {m.status === 'open' ? (
        <Stack space="space.200">
          <Losses matterId={m.id} losses={data.losses ?? []} onDone={load} />
          <DiscloseForm matterId={m.id} suggested={suggestedAnnouncement} onDone={load} />
        </Stack>
      ) : null}
      {m.status === 'disclosed' && m.closeState === 'none' ? <EndTimes data={data} onChanged={load} me={me} /> : null}
      {closing ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>{m.closeState === 'ceasing' ? 'Writing end times…' : m.closeState === 'sealing' ? 'Sealing the record…' : 'Copying the seal (and the files, if a project is set) to Jira…'}</Text>
        </Inline>
      ) : null}
      {m.status === 'closed' && m.sealHash ? (
        <Stack space="space.150">
          <SectionMessage appearance="success" title={`${codename} is closed and sealed`}>
            <Stack space="space.100">
              <Text>{`Sealed ${fmtUtc(m.sealedAt)} · ${m.entryCount ?? ''} entries · ${m.endKind === 'stood-down' ? 'closed without an announcement' : 'announced'} ${fmtUtc(m.disclosedAt)}`}</Text>
              <Text>
                Seal: <Code>{m.sealHash}</Code>
              </Text>
              <Text>
                {m.anchorState === 'ok'
                  ? `A copy of the seal is on ${(m.anchorDetail ?? 'the root item').replace(/^(jira|confluence):/, '')} (${(m.anchorDetail ?? '').startsWith('confluence:') ? 'page property and footer comment' : 'issue property and internal comment'}).`
                  : m.anchorState === 'failed'
                    ? 'The seal is not yet copied to Jira. The app retries every hour.'
                    : 'Copying the seal to Jira…'}
              </Text>
            </Stack>
          </SectionMessage>
          <KeepInJira matterId={m.id} archiveKey={m.archiveKey ?? null} archived={Boolean(m.archivedAt)} defaultProject={m.archiveProject ?? null} onDone={load} />
          <VerifyStored matterId={m.id} onRun={onVerify} />
        </Stack>
      ) : null}
      <Stack space="space.100">
        <Heading as="h4">Export and verify</Heading>
        <Text>
          {m.status === 'closed'
            ? 'Download the insider list, the evidence and a summary. Check any exported file, including two tamper tests.'
            : 'Before sealing, an export is a working copy.'}
        </Text>
        {tools ? (
          <ToolsFrame matterId={m.id} codename={codename} sealed={Boolean(m.sealHash)} status={m.status} />
        ) : (
          <Inline>
            <Button
              appearance={m.status === 'closed' ? 'primary' : 'default'}
              onClick={() => {
                setTools(true);
                onVerify?.();
              }}
            >
              Open export and verify
            </Button>
          </Inline>
        )}
      </Stack>
    </Stack>
  );
};
