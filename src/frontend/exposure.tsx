// The Exposure tab (F7): who could open the work against who is on the list, and what to do about the gap.
// A risk indicator only: "could open" says nothing about whether anyone did. Each visit measures again (reads
// only); the record gets an entry only when an open matter's figures change.
import { useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, SectionMessage, Select, Spinner, Stack, Tag, TagGroup, Text, TextArea } from '@forge/react';
import { router } from '@forge/bridge';
import { call, short } from './common';
import type { Register } from './types';

interface Listed {
  total: number;
  canOpen: number;
  outside: number;
  ended: number;
  cannotOpen: number;
  simulatedCannotOpen: number;
}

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
  simulated?: { couldOpen: number; unrecorded: number; groups: { group: string; count: number }[] } | null;
  recorded?: boolean;
  real?: { couldOpen: number; onList: number; unrecorded: number };
  listed?: Listed;
  itemKeys?: string[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Pure: one sentence that reconciles the register's count with "of them on the list" here. */
export function reconcileText(l: Listed): string {
  const off = l.total - l.canOpen;
  if (off <= 0) return `All ${l.total} people on the list can open the work now.`;
  const parts = [
    l.outside ? `${l.outside} outside Atlassian` : '',
    l.cannotOpen ? `${l.cannotOpen} cannot open it in Jira now` : '',
    l.ended ? `${l.ended} whose access has ended` : '',
    l.simulatedCannotOpen ? `${l.simulatedCannotOpen} simulated without access` : '',
  ].filter(Boolean);
  return `The list has ${l.total}: ${l.canOpen} of them can open the work now, and ${off} cannot (${parts.join(', ')}).`;
}

const Big = ({ n, label, sub }: { n: number; label: string; sub?: string }) => (
  <Box paddingInline="space.200" paddingBlock="space.150" backgroundColor="elevation.surface" xcss={{ borderRadius: 'radius.large', minWidth: '150px', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' }}>
    <Stack space="space.0">
      <Heading as="h2">{String(n)}</Heading>
      <Text>{label}</Text>
      {sub ? <Text size="small" color="color.text.subtle">{sub}</Text> : null}
    </Stack>
  </Box>
);

/** One bar, two parts: on the list (green) and no record (orange), with the numbers in words beside it. */
const GapBar = ({ onList, unrecorded }: { onList: number; unrecorded: number }) => {
  const total = onList + unrecorded;
  if (!total) return null;
  const pct = (n: number) => `${Math.round((n / total) * 1000) / 10}%`;
  return (
    <Stack space="space.050">
      <Box xcss={{ width: '100%', maxWidth: '520px', borderRadius: 'radius.small', overflow: 'hidden' }}>
        <Inline space="space.0">
          {onList ? <Box backgroundColor="color.background.success.bold" xcss={{ width: pct(onList), height: '12px' }} /> : null}
          {unrecorded ? <Box backgroundColor="color.background.warning.bold" xcss={{ width: pct(unrecorded), height: '12px' }} /> : null}
        </Inline>
      </Box>
      <Text size="small">{`${onList} of ${total} on the list · ${unrecorded} with no record`}</Text>
    </Stack>
  );
};

/** What to do about the people with no record: copy their names, or ask the project's admin in a Jira task. */
const Actions = ({ matterId, names }: { matterId: string; names: string[] }) => {
  const [text, setText] = useState(false);
  const [asking, setAsking] = useState(false);
  const [projects, setProjects] = useState<{ key: string; name: string }[] | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ key: string; people: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!asking || projects) return;
    call<{ ok: boolean; projects?: { key: string; name: string }[] }>('taskProjects')
      .then((r) => setProjects(r.projects ?? []))
      .catch(() => setProjects([]));
  }, [asking, projects]);
  const raise = () => {
    if (!project) return;
    setBusy(true);
    setMsg(null);
    call<{ ok: boolean; key?: string; people?: number; message?: string }>('exposureTask', { matterId, projectKey: project })
      .then((r) => (r.ok && r.key ? setDone({ key: r.key, people: r.people ?? 0 }) : setMsg(r.message ?? 'Could not create the task.')))
      .catch(() => setMsg('Could not create the task.'))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.100">
      <Inline space="space.100" shouldWrap>
        {names.length ? (
          <Button onClick={() => setText(!text)}>{text ? 'Hide the list' : `Copy the ${plural(names.length, 'name', 'names')}`}</Button>
        ) : null}
        {names.length && !done ? (
          <Button appearance="primary" onClick={() => setAsking(!asking)}>
            Ask the project admin to remove them
          </Button>
        ) : null}
      </Inline>
      {text ? <TextArea isReadOnly value={names.join('\n')} minimumRows={Math.min(8, names.length)} /> : null}
      {asking && !done ? (
        <Box padding="space.150" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
          <Stack space="space.100">
            <Text>
              Creates a Jira task as you, listing these people by name (no mentions, so they are not alerted) and mentioning the project lead. It shows the codename and issue keys, not what the matter is about. Pick a project that only admins or compliance can see.
            </Text>
            <Inline space="space.150" alignBlock="end" shouldWrap>
              <Box xcss={{ width: '280px' }}>
                <Stack space="space.050">
                  <Label labelFor="il-task-project">Create the task in</Label>
                  <Select
                    inputId="il-task-project"
                    isLoading={!projects}
                    placeholder="Project"
                    options={(projects ?? []).map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
                    onChange={(o: { value: string } | null) => setProject(o?.value ?? null)}
                  />
                </Stack>
              </Box>
              <Button appearance="primary" onClick={raise} isDisabled={!project || busy}>
                Create the task
              </Button>
              {busy ? <Spinner size="small" /> : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}
      {done ? (
        <SectionMessage appearance="success" title={`Task ${done.key} created`}>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text>{`It asks for ${plural(done.people, 'person', 'people')} to be reviewed. The record notes it.`}</Text>
            <Button appearance="subtle" onClick={() => void router.open(`/browse/${done.key}`).catch(() => undefined)}>
              Open it
            </Button>
          </Inline>
        </SectionMessage>
      ) : null}
      {msg ? <Text color="color.text.danger">{msg}</Text> : null}
    </Stack>
  );
};

export const ExposureView = ({ matterId, last, open, recording }: { matterId: string; last: Register['lastExposure']; open: boolean; recording: boolean }) => {
  const [exp, setExp] = useState<Exposure | null>(null);
  const [busy, setBusy] = useState(false);
  const measure = () => {
    setBusy(true);
    call<Exposure>('measureExposure', { matterId })
      .then(setExp)
      .catch(() => setExp({ ok: false, message: 'Could not measure.' }))
      .finally(() => setBusy(false));
  };
  // Each visit to an open matter measures again, so names are always shown; it reads only, and the record gets an
  // entry only when a figure changes. A closed matter shows its last measurement until asked.
  useEffect(() => {
    if (open && recording) measure();
  }, [open, recording, matterId]);

  const fresh = exp?.ok ? exp : null;
  const couldOpen = fresh ? (fresh.couldOpen ?? 0) : (last?.couldOpen ?? null);
  const unrecorded = fresh ? (fresh.unrecorded?.length ?? 0) + (fresh.simulated?.unrecorded ?? 0) : (last?.unrecorded ?? 0);
  const when = fresh ? fresh.measuredAt : last?.at;
  const notMeasured = fresh ? (fresh.itemsNotMeasured ?? 0) : (last?.notMeasured ?? 0);
  const pagesOnly = couldOpen === 0 && notMeasured > 0;
  const simOpen = fresh ? (fresh.simulated?.couldOpen ?? 0) : (last?.simulatedCouldOpen ?? 0);
  const simUnrecorded = fresh ? (fresh.simulated?.unrecorded ?? 0) : (last?.simulatedUnrecorded ?? 0);
  const realUnrecorded = fresh?.unrecorded ?? [];
  const simGroups = fresh?.simulated?.groups ?? [];
  const onList = couldOpen === null ? 0 : Math.max(0, couldOpen - unrecorded);
  const split = (realN: number, simN: number) => (simOpen ? `${realN} real · ${simN} simulated` : undefined);

  return (
    <Stack space="space.250">
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Text>Who could open this work, against who is on the list.</Text>
        <Button onClick={measure} isDisabled={busy}>
          {couldOpen === null ? 'Measure now' : 'Measure again'}
        </Button>
        {busy ? <Spinner size="small" label="Measuring" /> : null}
      </Inline>
      {!recording ? (
        <Text size="small" color="color.text.subtle">
          Recording has stopped for this matter. A new measurement is shown here and not added to its record.
        </Text>
      ) : null}
      {exp && !exp.ok ? (
        <SectionMessage appearance="error">
          <Text>{exp.message ?? 'Could not measure.'}</Text>
        </SectionMessage>
      ) : null}
      {pagesOnly ? (
        <SectionMessage appearance="information">
          <Text>This matter has only Confluence pages, and this build measures Jira issues. Check the page restrictions in Confluence.</Text>
        </SectionMessage>
      ) : null}
      {couldOpen !== null && !pagesOnly ? (
        <Stack space="space.150">
          <Inline space="space.150" shouldWrap>
            <Big n={couldOpen} label="could open it" sub={split(couldOpen - simOpen, simOpen)} />
            <Big n={onList} label="of them on the list" sub={split(onList - (simOpen - simUnrecorded), simOpen - simUnrecorded)} />
            <Big n={unrecorded} label="with no record" sub={split(unrecorded - simUnrecorded, simUnrecorded)} />
          </Inline>
          <GapBar onList={onList} unrecorded={unrecorded} />
          <Text size="small" color="color.text.subtle">
            {`Measured ${short(when)} from Jira's browse permissions.${simOpen ? ` Demo: ${simOpen} of the ${couldOpen} are simulated people from the scenario's project roles.` : ''}${notMeasured ? ` ${notMeasured} Confluence page(s) not measured.` : ''}${fresh ? (fresh.recorded ? ' Added to the record.' : recording ? ' Same as the last recorded measurement, so nothing was added.' : '') : ''}`}
          </Text>
          {fresh?.listed ? <Text size="small">{reconcileText(fresh.listed)}</Text> : null}
        </Stack>
      ) : null}
      {fresh && !pagesOnly ? (
        realUnrecorded.length + simGroups.length > 0 ? (
          <SectionMessage appearance="warning" title={`${unrecorded} could open it with no record: remove them if they don't need it`}>
            <Stack space="space.150">
              <TagGroup>
                {realUnrecorded.map((u) => (
                  <Tag key={u.accountId} text={u.name} />
                ))}
                {simGroups.map((g) => (
                  <Tag key={g.group} text={`${g.group} · ${g.count} (simulated)`} color="purpleLight" />
                ))}
              </TagGroup>
              <Text>They can open it through a project role, group or permission. Remove that access, or put the issues under a security level only the list can see.</Text>
              {recording && realUnrecorded.length ? (
                <Actions matterId={matterId} names={realUnrecorded.map((u) => u.name)} />
              ) : simGroups.length && !realUnrecorded.length ? (
                <Text size="small" color="color.text.subtle">In a real matter you could copy the names or ask the project admin in a Jira task from here. These people are simulated, so there is nobody to remove.</Text>
              ) : null}
            </Stack>
          </SectionMessage>
        ) : (
          <SectionMessage appearance="success">
            <Text>Everyone who can open this work is on the list.</Text>
          </SectionMessage>
        )
      ) : null}
      {fresh && (fresh.lostAccess?.length ?? 0) > 0 ? (
        <Text>{`On the list but can no longer open it: ${(fresh.lostAccess ?? []).map((u) => u.name).join(', ')}. They stay on the list until the end; see Close and export.`}</Text>
      ) : null}
    </Stack>
  );
};
