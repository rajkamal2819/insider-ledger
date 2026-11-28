// The Register tab (F4): who is on the list, how they got there, and the questions it raises (F14).
import { useState } from 'react';
import {
  Box,
  Button,
  DynamicTable,
  ErrorMessage,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
  Tooltip,
  User,
  UserPicker,
} from '@forge/react';
import { call, short } from './common';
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

const AddPerson = ({ matterId, onAdded }: { matterId: string; onAdded: () => void }) => {
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const add = () =>
    call<{ ok: boolean; message?: string }>('addPerson', { matterId, accountId: person, reason })
      .then((r) => {
        if (r.ok) {
          setMsg({ kind: 'success', text: 'Added as Notified until they open the work.' });
          setReason('');
          onAdded();
        } else setMsg({ kind: 'error', text: r.message ?? 'Could not add.' });
      })
      .catch(() => setMsg({ kind: 'error', text: 'Could not add.' }));
  if (!open) {
    return (
      <Inline>
        <Button appearance="subtle" onClick={() => setOpen(true)}>
          + Add someone told outside Jira
        </Button>
      </Inline>
    );
  }
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.100">
        <Text weight="semibold">Add someone told by phone, email or in a meeting</Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Box xcss={{ width: '240px' }}>
            <UserPicker label="Person" name="il-person" onChange={(u) => setPerson(u?.id ?? null)} />
          </Box>
          <Stack space="space.050">
            <Label labelFor="il-told">How and why they were told</Label>
            <Textfield id="il-told" value={reason} onChange={(e) => setReason(e.target.value)} width={300} placeholder="Briefed by phone for the customer notice" />
          </Stack>
          <Button appearance="primary" onClick={add} isDisabled={!person || reason.trim().length < 3}>
            Add to the list
          </Button>
          <Button appearance="subtle" onClick={() => setOpen(false)}>
            Close
          </Button>
        </Inline>
        {msg ? <SectionMessage appearance={msg.kind}><Text>{msg.text}</Text></SectionMessage> : null}
      </Stack>
    </Box>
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
  else if (r.notified_via === 'manual') parts.push('declared');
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
              <Text>{short(r.first_access_at)}</Text>
              {r.first_item ? <Text size="small" color="color.text.subtle">{r.first_item}</Text> : null}
            </Stack>
          ) : (
            'Not yet'
          ),
        },
        { key: 'r', content: r.reason ?? '—' },
        { key: 'a', content: r.ack_at ? short(r.ack_at) : '—' },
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
      {(reg.unexplained ?? []).map((c) => (
        <UnexplainedCard key={c.account_id} matterId={m.id} c={c} onDone={onChanged} />
      ))}
      <DynamicTable head={head} rows={tableRows} rowsPerPage={25} emptyView={<Text>Nobody in this view.</Text>} />
      <Text size="small" color="color.text.subtle">
        Times in your time zone, stored in UTC. Seen by: the in-page check, Jira's or Confluence's view event, or both.
      </Text>
      {m.status === 'open' ? <AddPerson matterId={m.id} onAdded={onChanged} /> : null}
      {m.is_demo ? <DemoPanel matterId={m.id} hasSimulated={rows.some((r) => r.simulated)} isOpen={m.status === 'open'} onChanged={onChanged} /> : null}
    </Stack>
  );
};
