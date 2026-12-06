// The Register tab (F4): who is on the list, how they got there, and the questions it raises (F14).
import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  DatePicker,
  DynamicTable,
  ErrorMessage,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Stack,
  Text,
  Textfield,
  TimePicker,
  Tooltip,
  User,
  UserPicker,
} from '@forge/react';
import { call, fromUtcParts, short, utcParts } from './common';
import { DemoPanel } from './demo';
import { BASIS, HISTORY_BASES, STATUS, VIA, type MemberStatus } from './labels';
import type { Register, Row, Unexplained } from './types';

export type Filter = 'all' | MemberStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'pending_ack', label: 'Pending' },
  { key: 'notified', label: 'Notified' },
  { key: 'active', label: 'Active' },
  { key: 'ended', label: 'Ended' },
];

const UnexplainedCard = ({ matterId, c, onDone }: { matterId: string; c: Unexplained; onDone: () => void }) => {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const send = (outcome: 'explained' | 'open') =>
    call<{ ok: boolean; message?: string }>('resolveUnexplained', { matterId, accountId: c.account_id, outcome, note })
      .then((r) => (r.ok ? onDone() : setErr(r.message ?? 'Could not save.')))
      .catch(() => setErr('Could not save.'));
  return (
    <SectionMessage appearance={c.strong ? 'warning' : 'information'} title={`Nobody brought ${c.name} in${c.state === 'under-review' ? ' · kept open' : ''}`}>
      <Stack space="space.100">
        <Text>
          {c.firstAccessAt
            ? `Opened ${short(c.firstAccessAt)}${(c.opens ?? 1) > 1 ? `, ${c.opens} times` : ''}${c.strong ? ` (${c.burst} within ten minutes)` : ''}. No mention, assignment or link came first. Worth asking; not a finding.`
            : `${c.text} Worth asking; not a finding.`}
        </Text>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Textfield value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why did they need it?" width={280} />
          <Button onClick={() => send('explained')} isDisabled={note.trim().length < 3}>
            Explained
          </Button>
          {c.state === 'new' ? (
            <Button appearance="subtle" onClick={() => send('open')}>
              Keep open
            </Button>
          ) : null}
        </Inline>
        {err ? <ErrorMessage>{err}</ErrorMessage> : null}
      </Stack>
    </SectionMessage>
  );
};

type CorrectionKind = 'person' | 'item' | 'identified';

/**
 * Corrections: the record never changes, so a mistake is put right by a new entry with a reason. Take someone off
 * the list, take an item out of the matter, or change when the information was identified.
 */
const Corrections = ({ reg, onDone }: { reg: Register; onDone: () => void }) => {
  const m = reg.matter!;
  const [kind, setKind] = useState<CorrectionKind | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const id0 = utcParts(m.identified_at ?? m.created_at);
  const [date, setDate] = useState(id0.date);
  const [time, setTime] = useState(id0.time);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = reg.rows ?? [];
  const items = (reg.items ?? []).filter((i) => i.origin !== 'root');
  const pick = (k: CorrectionKind | null) => {
    setKind(k);
    setConfirming(false);
    setMsg(null);
    setReason('');
  };
  const ready = reason.trim().length >= 5 && (kind === 'person' ? Boolean(person) : kind === 'item' ? Boolean(item) : Boolean(date && time));
  const send = () => {
    setBusy(true);
    setMsg(null);
    call<{ ok: boolean; message?: string }>('correct', { matterId: m.id, kind, accountId: person, itemId: item, at: fromUtcParts(date, time), reason })
      .then((r) => {
        if (r.ok) {
          pick(null);
          onDone();
        } else setMsg(r.message ?? 'Could not save the correction.');
      })
      .catch(() => setMsg('Could not save the correction.'))
      .finally(() => setBusy(false));
  };
  if (!kind) {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text size="small" color="color.text.subtle">Corrections go on the record as new entries:</Text>
        <Button appearance="subtle" spacing="compact" onClick={() => pick('person')}>
          Take someone off the list
        </Button>
        {items.length ? (
          <Button appearance="subtle" spacing="compact" onClick={() => pick('item')}>
            Take an item out
          </Button>
        ) : null}
        <Button appearance="subtle" spacing="compact" onClick={() => pick('identified')}>
          Change when it was identified
        </Button>
      </Inline>
    );
  }
  const title = kind === 'person' ? 'Take someone off the list (added in error)' : kind === 'item' ? 'Take an item out of the matter (joined in error)' : 'Change when the information was identified';
  const note =
    kind === 'person'
      ? 'Their entries stay in the record with this correction. If they open the work again, they come back on the list.'
      : kind === 'item'
        ? 'The item stops being recorded and shows no notice. People who opened it stay on the list; take them off one by one if needed.'
        : 'The insider list uses this time as its creation time. The record keeps the old and the new time.';
  return (
    <Box padding="space.150" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.100">
        <Text weight="semibold">{title}</Text>
        <Text size="small">{note}</Text>
        <Inline space="space.150" alignBlock="end" shouldWrap>
          {kind === 'person' ? (
            <Box xcss={{ width: '240px' }}>
              <Select inputId="il-fix-person" placeholder="Person" options={rows.map((r) => ({ label: r.display_name, value: r.account_id }))} onChange={(o: { value: string } | null) => setPerson(o?.value ?? null)} />
            </Box>
          ) : null}
          {kind === 'item' ? (
            <Box xcss={{ width: '240px' }}>
              <Select inputId="il-fix-item" placeholder="Item" options={items.map((i) => ({ label: i.key ?? i.title ?? i.id, value: i.id }))} onChange={(o: { value: string } | null) => setItem(o?.value ?? null)} />
            </Box>
          ) : null}
          {kind === 'identified' ? (
            <>
              <DatePicker placeholder="YYYY-MM-DD" value={date} onChange={setDate} dateFormat="YYYY-MM-DD" />
              <TimePicker placeholder="HH:mm" value={time} onChange={setTime} timeIsEditable timeFormat="HH:mm" />
            </>
          ) : null}
          <Textfield value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (goes on the record)" width={300} />
        </Inline>
        <Inline space="space.100">
          {confirming ? (
            <Button appearance="warning" onClick={send} isDisabled={busy}>
              Yes, record this correction
            </Button>
          ) : (
            <Button appearance="primary" onClick={() => setConfirming(true)} isDisabled={!ready}>
              Record the correction
            </Button>
          )}
          <Button appearance="subtle" onClick={() => pick(null)}>
            Cancel
          </Button>
        </Inline>
        {msg ? <ErrorMessage>{msg}</ErrorMessage> : null}
      </Stack>
    </Box>
  );
};

interface Remindable {
  accountId: string;
  name: string;
  why: 'not-opened' | 'not-acknowledged';
  lastReminded: string | null;
}
interface ReminderInfo {
  ok: boolean;
  open?: boolean;
  issueKey?: string | null;
  due?: Remindable[];
  waiting?: Remindable[];
  skipped?: number;
}

/** People on the list who have not acknowledged, and one button that has Jira email each of them privately. */
const Reminders = ({ matterId, version, onSent }: { matterId: string; version: number; onSent: () => void }) => {
  const [info, setInfo] = useState<ReminderInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    call<ReminderInfo>('reminders', { matterId })
      .then(setInfo)
      .catch(() => setInfo(null));
  }, [matterId, version]);
  if (!info?.ok || !info.open) return null;
  const due = info.due ?? [];
  const waiting = info.waiting ?? [];
  if (!due.length && !waiting.length) return null;
  const send = () => {
    setBusy(true);
    setMsg(null);
    call<{ ok: boolean; sent?: number; message?: string }>('sendReminders', { matterId })
      .then((r) => {
        setMsg(r.ok ? `Jira is emailing ${r.sent === 1 ? '1 person' : `${r.sent} people`}. Each reminder is in the record.` : (r.message ?? 'Could not send.'));
        if (r.ok) onSent();
      })
      .catch(() => setMsg('Could not send.'))
      .finally(() => setBusy(false));
  };
  const who = (x: Remindable) => `${x.name}${x.why === 'not-opened' ? ' (told, not opened)' : ''}`;
  return (
    <Box paddingInline="space.150" paddingBlock="space.100" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.075">
        {due.length ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text weight="semibold">{`${due.length === 1 ? '1 person has' : `${due.length} people have`} not acknowledged:`}</Text>
            <Text>{due.map(who).join(', ')}</Text>
            <Button spacing="compact" onClick={send} isDisabled={busy || !info.issueKey}>
              Email a reminder
            </Button>
          </Inline>
        ) : null}
        {waiting.length ? <Text size="small">{`Reminded in the last day: ${waiting.map((w) => `${w.name} (${short(w.lastReminded)})`).join(', ')}.`}</Text> : null}
        <Text size="small" color="color.text.subtle">
          {info.issueKey
            ? `Jira emails each person privately about ${info.issueKey}: no comment is added and nobody else is told. They can acknowledge on the work or from the app page.`
            : 'Reminders need a Jira issue in the matter.'}
        </Text>
        {msg ? <Text size="small">{msg}</Text> : null}
      </Stack>
    </Box>
  );
};

/** Unexplained access, folded into one line above the register so the list stays in view; the questions open on request. */
const UnexplainedQuestions = ({ matterId, cards, onDone }: { matterId: string; cards: Unexplained[]; onDone: () => void }) => {
  const [open, setOpen] = useState(false);
  if (!cards.length) return null;
  const strong = cards.some((c) => c.strong);
  return (
    <Stack space="space.100">
      <Box paddingInline="space.150" paddingBlock="space.100" backgroundColor={strong ? 'color.background.warning' : 'color.background.information'} xcss={{ borderRadius: 'radius.large' }}>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="semibold">{`${cards.length === 1 ? '1 person' : `${cards.length} people`} opened it with no introduction:`}</Text>
          <Text>{cards.map((c) => c.name).join(', ')}</Text>
          <Text size="small" color="color.text.subtle">Worth asking; not a finding.</Text>
          <Button appearance="subtle" spacing="compact" onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Review'}
          </Button>
        </Inline>
      </Box>
      {open ? cards.map((c) => <UnexplainedCard key={c.account_id} matterId={matterId} c={c} onDone={onDone} />) : null}
    </Stack>
  );
};

const AddPerson = ({ matterId, rows, me, onAdded, late }: { matterId: string; rows: Row[]; me: string | null; onAdded: () => void; late?: boolean }) => {
  const [mode, setMode] = useState<'closed' | 'atlassian' | 'outside'>('closed');
  const [person, setPerson] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [firm, setFirm] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [toldBy, setToldBy] = useState<string | null>(me);
  const now = utcParts(new Date().toISOString());
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const done = (text: string) => {
    setMsg({ kind: 'success', text });
    setReason('');
    setName('');
    setFirm('');
    setRole('');
    setPhone('');
    onAdded();
  };
  const addAtlassian = () =>
    call<{ ok: boolean; message?: string }>('addPerson', { matterId, accountId: person, reason, toldAt: fromUtcParts(date, time) })
      .then((r) => (r.ok ? done('Added as Notified until they open the work.') : setMsg({ kind: 'error', text: r.message ?? 'Could not add.' })))
      .catch(() => setMsg({ kind: 'error', text: 'Could not add.' }));
  const addOutside = () =>
    call<{ ok: boolean; message?: string }>('addOutsidePerson', { matterId, name, firm, role, phone, toldBy, toldAt: fromUtcParts(date, time), reason })
      .then((r) =>
        r.ok
          ? done(`Added ${name.trim()}, with access from when they were told. Record their written acknowledgment when it arrives.`)
          : setMsg({ kind: 'error', text: r.message ?? 'Could not add.' }),
      )
      .catch(() => setMsg({ kind: 'error', text: 'Could not add.' }));
  if (mode === 'closed') {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {late ? <Text size="small" color="color.text.subtle">Recording has stopped. You can still add someone who was told before the announcement:</Text> : null}
        <Button appearance="subtle" onClick={() => setMode('atlassian')}>
          + Add someone told outside Jira
        </Button>
        <Button appearance="subtle" onClick={() => setMode('outside')}>
          + Add someone outside Atlassian
        </Button>
      </Inline>
    );
  }
  const tellers = [
    ...(me ? [{ label: 'You', value: me }] : []),
    ...rows.filter((r) => r.account_id !== me && r.status !== 'ended').map((r) => ({ label: r.display_name, value: r.account_id })),
  ];
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button appearance={mode === 'atlassian' ? 'primary' : 'subtle'} onClick={() => setMode('atlassian')}>
            Has an Atlassian account
          </Button>
          <Button appearance={mode === 'outside' ? 'primary' : 'subtle'} onClick={() => setMode('outside')}>
            Outside Atlassian
          </Button>
          <Button appearance="subtle" onClick={() => setMode('closed')}>
            Close
          </Button>
        </Inline>
        {mode === 'atlassian' ? (
          <Stack space="space.100">
            <Text>Someone with an account here who was told by phone, email or in a meeting. They become Active when they open the work and acknowledge.</Text>
            <Inline space="space.200" alignBlock="end" shouldWrap>
              <Box xcss={{ width: '240px' }}>
                <UserPicker label="Person" name="il-person" onChange={(u) => setPerson(u?.id ?? null)} />
              </Box>
              <Stack space="space.050">
                <Label labelFor="il-told-date">Told on (UTC)</Label>
                <DatePicker placeholder="YYYY-MM-DD" id="il-told-date" value={date} onChange={setDate} dateFormat="YYYY-MM-DD" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-told-time">Time (UTC)</Label>
                <TimePicker placeholder="HH:mm" id="il-told-time" value={time} onChange={setTime} timeIsEditable timeFormat="HH:mm" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-told">How and why they were told</Label>
                <Textfield id="il-told" value={reason} onChange={(e) => setReason(e.target.value)} width={300} placeholder="Briefed by phone for the customer notice" />
              </Stack>
              <Button appearance="primary" onClick={addAtlassian} isDisabled={!person || reason.trim().length < 3}>
                Add to the list
              </Button>
            </Inline>
          </Stack>
        ) : (
          <Stack space="space.100">
            <Text>
              Outside counsel, auditors, forensics or PR firms, bankers: anyone told who has no account here. Their access starts when they were told. They
              cannot see the notice in Jira, so record their written acknowledgment here when it arrives.
            </Text>
            <Inline space="space.200" alignBlock="end" shouldWrap>
              <Stack space="space.050">
                <Label labelFor="il-out-name">Full name</Label>
                <Textfield id="il-out-name" value={name} onChange={(e) => setName(e.target.value)} width={220} placeholder="Alex Morgan" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-out-firm">Firm</Label>
                <Textfield id="il-out-firm" value={firm} onChange={(e) => setFirm(e.target.value)} width={200} placeholder="Example Law LLP" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-out-role">Role</Label>
                <Textfield id="il-out-role" value={role} onChange={(e) => setRole(e.target.value)} width={200} placeholder="Outside counsel" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-out-phone">Work phone (for the export)</Label>
                <Textfield id="il-out-phone" value={phone} onChange={(e) => setPhone(e.target.value)} width={180} placeholder="+44 20 7946 0000" />
              </Stack>
            </Inline>
            <Inline space="space.200" alignBlock="end" shouldWrap>
              <Box xcss={{ width: '220px' }}>
                <Label labelFor="il-out-by">Told by</Label>
                <Select
                  inputId="il-out-by"
                  options={tellers}
                  value={tellers.find((t) => t.value === toldBy) ?? null}
                  onChange={(o: { value: string } | null) => setToldBy(o?.value ?? null)}
                />
              </Box>
              <Stack space="space.050">
                <Label labelFor="il-out-date">Told on (UTC)</Label>
                <DatePicker placeholder="YYYY-MM-DD" id="il-out-date" value={date} onChange={setDate} dateFormat="YYYY-MM-DD" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-out-time">Time (UTC)</Label>
                <TimePicker placeholder="HH:mm" id="il-out-time" value={time} onChange={setTime} timeIsEditable timeFormat="HH:mm" />
              </Stack>
              <Stack space="space.050">
                <Label labelFor="il-out-why">Why they were told</Label>
                <Textfield id="il-out-why" value={reason} onChange={(e) => setReason(e.target.value)} width={300} placeholder="Advising on the disclosure obligations" />
              </Stack>
            </Inline>
            <Inline>
              <Button
                appearance="primary"
                onClick={addOutside}
                isDisabled={name.trim().length < 2 || reason.trim().length < 3 || !toldBy || !date || !time}
              >
                Add to the list
              </Button>
            </Inline>
          </Stack>
        )}
        {msg ? <SectionMessage appearance={msg.kind}><Text>{msg.text}</Text></SectionMessage> : null}
      </Stack>
    </Box>
  );
};

/** Records the written acknowledgment of someone outside Atlassian (they never see the in-app notice). */
const OutsideAck = ({ matterId, personId, onDone }: { matterId: string; personId: string; onDone: () => void }) => {
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = () =>
    call<{ ok: boolean; message?: string }>('recordOutsideAck', { matterId, personId })
      .then((r) => (r.ok ? onDone() : setErr(r.message ?? 'Could not save.')))
      .catch(() => setErr('Could not save.'));
  if (err) return <Text>{err}</Text>;
  return confirming ? (
    <Inline space="space.050" shouldWrap>
      <Button appearance="primary" spacing="compact" onClick={send}>
        Received now
      </Button>
      <Button appearance="subtle" spacing="compact" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </Inline>
  ) : (
    <Button appearance="subtle" spacing="compact" onClick={() => setConfirming(true)}>
      Record written acknowledgment
    </Button>
  );
};

/** Which paths saw this person open the work. Agent check-ins are listed apart: they are not access. */
function evidence(r: Row): { text: string; hint: string } {
  const b = r.evidence_beacon;
  const e = r.evidence_event;
  const parts: string[] = [];
  if (b && e) parts.push('page + event');
  else if (b) parts.push('page');
  else if (e) parts.push('event');
  else if (r.first_access_basis && HISTORY_BASES.has(r.first_access_basis)) parts.push('history');
  else if (r.first_access_basis === 'flagged') parts.push('flag');
  else if (r.notified_via === 'manual' || r.first_access_basis === 'told') parts.push('declared');
  if (r.agent_checkins) parts.push(`agent ×${r.agent_checkins}`);
  const hint = `In-page check: ${b}. Jira or Confluence view events: ${e}.${r.agent_checkins ? ` Agent check-ins: ${r.agent_checkins} (not counted as access).` : ''}`;
  return { text: parts.join(' · ') || '—', hint };
}

export const RegisterView = ({
  reg,
  filter,
  setFilter,
  onChanged,
}: {
  reg: Register;
  filter: Filter;
  setFilter: (f: Filter) => void;
  onChanged: () => void;
}) => {
  const m = reg.matter!;
  const rows = reg.rows ?? [];
  const me = reg.me;
  const names = reg.introducedByNames ?? {};
  const nameOf = (id: string | null) => (!id ? '—' : id === me ? 'You' : names[id] ?? rows.find((r) => r.account_id === id)?.display_name ?? 'Someone');
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter);
  const person = (r: Row) => {
    if (r.account_id === me) return <Text weight="semibold">You</Text>;
    if (r.simulated || r.account_id.startsWith('sim:')) {
      return (
        <Stack space="space.0">
          <Inline space="space.075" alignBlock="center" shouldWrap>
            <Text>{r.display_name.includes('(simulated)') ? r.display_name : `${r.display_name} (simulated)`}</Text>
            {r.external ? <Lozenge appearance="new">External</Lozenge> : null}
          </Inline>
          {r.role ? <Text size="small" color="color.text.subtle">{[r.role, r.external].filter(Boolean).join(', ')}</Text> : null}
        </Stack>
      );
    }
    if (r.outside) {
      return (
        <Stack space="space.0">
          <Inline space="space.075" alignBlock="center" shouldWrap>
            <Text>{r.display_name}</Text>
            <Lozenge appearance="new">Outside Atlassian</Lozenge>
          </Inline>
          {r.role || r.external ? <Text size="small" color="color.text.subtle">{[r.role, r.external].filter(Boolean).join(', ')}</Text> : null}
        </Stack>
      );
    }
    return <User accountId={r.account_id} />;
  };
  const broughtIn = (r: Row) => {
    if (r.introduced_by) return <Text>{`${nameOf(r.introduced_by)} · ${VIA[r.notified_via ?? ''] ?? r.notified_via ?? ''}`}</Text>;
    if (r.notified_via === 'manual' || r.notified_via === 'agent-checkin') return <Text>{VIA[r.notified_via]}</Text>;
    if (r.first_access_basis === 'flagged') return <Text>Flagged it</Text>;
    if (r.first_access_basis && HISTORY_BASES.has(r.first_access_basis)) return <Text>{`Before the flag · ${BASIS[r.first_access_basis] ?? r.first_access_basis}`}</Text>;
    if (r.first_access_basis === 'opened') return <Lozenge appearance="moved">Nobody</Lozenge>;
    return <Text>—</Text>;
  };
  const head = {
    cells: ['Person', 'Status', 'Brought in by', 'First opened', 'Reason', 'Acknowledged', 'Seen by'].map((c) => ({ key: c, content: c })),
  };
  const tableRows = shown.map((r) => {
    const ev = evidence(r);
    return {
      key: r.account_id,
      cells: [
        { key: 'p', content: person(r) },
        {
          key: 's',
          content: (
            <Tooltip content={STATUS[r.status].hint}>
              <Lozenge appearance={STATUS[r.status].look}>{STATUS[r.status].label}</Lozenge>
            </Tooltip>
          ),
        },
        { key: 'b', content: broughtIn(r) },
        {
          key: 'f',
          content: r.first_access_at ? (
            <Stack space="space.0">
              <Text>{r.first_access_basis === 'told' ? `Told ${short(r.first_access_at)}` : short(r.first_access_at)}</Text>
              {r.first_item ? <Text size="small" color="color.text.subtle">{r.first_item}</Text> : null}
            </Stack>
          ) : (
            'Not yet'
          ),
        },
        { key: 'r', content: r.reason ?? '—' },
        {
          key: 'a',
          content: r.ack_at ? (
            short(r.ack_at)
          ) : r.outside && (m.close_state ?? 'none') === 'none' && m.status !== 'closed' ? (
            <OutsideAck matterId={m.id} personId={r.account_id} onDone={onChanged} />
          ) : (
            '—'
          ),
        },
        {
          key: 'e',
          content: (
            <Tooltip content={ev.hint}>
              <Text>{ev.text}</Text>
            </Tooltip>
          ),
        },
      ],
    };
  });

  return (
    <Stack space="space.200">
      <Inline space="space.100" shouldWrap>
        {FILTERS.map((f) => (
          <Button key={f.key} appearance={filter === f.key ? 'primary' : 'subtle'} onClick={() => setFilter(f.key)}>
            {`${f.label} ${f.key === 'all' ? rows.length : rows.filter((r) => r.status === f.key).length}`}
          </Button>
        ))}
      </Inline>
      <UnexplainedQuestions matterId={m.id} cards={reg.unexplained ?? []} onDone={onChanged} />
      <DynamicTable head={head} rows={tableRows} rowsPerPage={25} emptyView={<Text>Nobody in this view.</Text>} />
      <Text size="small" color="color.text.subtle">
        Times are UTC. Seen by: the in-page check, Jira's or Confluence's view event, or both.
      </Text>
      {m.status === 'open' ? <Reminders matterId={m.id} version={reg.chain?.count ?? 0} onSent={onChanged} /> : null}
      {m.status === 'open' || (m.status === 'disclosed' && (m.close_state ?? 'none') === 'none') ? (
        <AddPerson matterId={m.id} rows={rows} me={me ?? null} onAdded={onChanged} late={m.status !== 'open'} />
      ) : null}
      {m.status === 'open' ? <Corrections reg={reg} onDone={onChanged} /> : null}
      {m.is_demo ? <DemoPanel matterId={m.id} hasSimulated={rows.some((r) => r.simulated)} isOpen={m.status === 'open'} onChanged={onChanged} /> : null}
    </Stack>
  );
};
