// Judge kit screens (F10): first run (express demo or guided), new demo run, play the cast, simulate a person.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, SectionMessage, Select, Spinner, Stack, Text, Textfield } from '@forge/react';
import { router } from '@forge/bridge';
import { call } from './common';

interface DemoHome {
  ok: boolean;
  message?: string;
  projects?: { key: string; name: string; type: string }[];
  cast?: { id: string; name: string; role: string }[];
  runs?: { n: number; projectKey: string; incident: string; bug: string; matterId: string | null; codename: string | null }[];
}
type Result = { ok: boolean; message?: string; matterId?: string; codename?: string; incident?: string; bug?: string; created?: boolean; steps?: number; people?: number; seconds?: number };

function useDemoHome() {
  const [home, setHome] = useState<DemoHome | null>(null);
  const load = useCallback(() => {
    call<DemoHome>('demoHome')
      .then(setHome)
      .catch(() => setHome({ ok: false, message: 'Could not load.' }));
  }, []);
  useEffect(load, [load]);
  return { home, load };
}

const ProjectPicker = ({ projects, value, onChange }: { projects: NonNullable<DemoHome['projects']>; value: string; onChange: (k: string) => void }) => (
  <Stack space="space.050">
    <Label labelFor="il-demo-project">Project for the sample issues</Label>
    <Box xcss={{ width: '280px' }}>
      <Select
        inputId="il-demo-project"
        options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
        value={projects.filter((p) => p.key === value).map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))[0]}
        onChange={(o: { value: string } | null) => onChange(o?.value ?? '')}
      />
    </Box>
  </Stack>
);

const HOW = [
  { n: '1', title: 'Flag', text: 'Compliance marks the incident as inside information.' },
  { n: '2', title: 'Record', text: 'Everyone who opens it sees a notice and is recorded, with who brought them in.' },
  { n: '3', title: 'Seal', text: 'At the announcement the list is sealed, exported and checkable.' },
];

/** The problem in two lines and the product in three steps: on the first-run screen and behind "How it works". */
export const Explainer = ({ big }: { big?: boolean }) => (
  <Stack space="space.200">
    <Stack space="space.100">
      <Heading as={big ? 'h1' : 'h3'}>Who knew, and when?</Heading>
      <Text size={big ? 'large' : 'medium'}>
        A security incident at a listed company can be inside information. From then on the company must keep a list of everyone who had access, with times. Today that list is rebuilt from memory. Insider Ledger builds it from the work itself.
      </Text>
    </Stack>
    <Inline space="space.200" shouldWrap alignBlock="stretch">
      {HOW.map((h) => (
        <Box key={h.n} padding="space.200" backgroundColor="elevation.surface" xcss={{ width: '260px', borderRadius: 'radius.large' }}>
          <Stack space="space.050">
            <Text weight="bold">{`${h.n} · ${h.title}`}</Text>
            <Text>{h.text}</Text>
          </Stack>
        </Box>
      ))}
    </Inline>
  </Stack>
);

/** Shown when there are no matters yet: the problem in two lines, then one button. */
export const FirstRun = ({ onOpenMatter, onChanged }: { onOpenMatter: (id: string) => void; onChanged: () => void }) => {
  const { home } = useDemoHome();
  const [project, setProject] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  useEffect(() => {
    if (!project && home?.projects?.length) setProject(home.projects[0].key);
  }, [home, project]);

  const express = () => {
    setBusy('express');
    setMsg(null);
    call<Result>('demo', { op: 'express', projectKey: project })
      .then((r) => (r.ok && r.matterId ? onOpenMatter(r.matterId) : setMsg({ kind: 'error', text: r.message ?? 'Could not create the sample incident.' })))
      .catch(() => setMsg({ kind: 'error', text: 'Could not create the sample incident.' }))
      .finally(() => setBusy(null));
  };
  const scenario = () => {
    setBusy('scenario');
    setMsg(null);
    call<Result>('demo', { op: 'scenario', projectKey: project })
      .then((r) => {
        if (!r.ok) return setMsg({ kind: 'error', text: r.message ?? 'Could not create the sample issues.' });
        setMsg({ kind: 'success', text: `${r.created ? 'Created' : 'Already there'}: incident ${r.incident} and an ordinary bug, ${r.bug}. Watch the rules suggest the incident below.` });
        onChanged();
      })
      .catch(() => setMsg({ kind: 'error', text: 'Could not create the sample issues.' }))
      .finally(() => setBusy(null));
  };

  if (!home) return <Spinner label="Loading" />;
  const projects = home.projects ?? [];
  return (
    <Box padding="space.400" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.300">
        <Explainer big />
        {projects.length === 0 ? (
          <SectionMessage appearance="warning" title="Create a Jira project first">
            <Text>The sample incident adds six issues to a project you can see. Create any project, then come back.</Text>
          </SectionMessage>
        ) : (
          <Inline space="space.200" alignBlock="end" shouldWrap>
            <ProjectPicker projects={projects} value={project} onChange={setProject} />
            <Button appearance="primary" onClick={express} isDisabled={!project || busy !== null}>
              Try a sample incident
            </Button>
            {busy === 'express' ? <Spinner size="small" label="Creating the sample incident" /> : null}
          </Inline>
        )}
        <Text size="small" color="color.text.subtle">
          About a minute. It adds six sample issues, flags the incident in your name and replays a scripted morning: 20 simulated people, from engineers to the board and outside advisers, join through the same rules as real work. Simulated people are marked as such.
        </Text>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text size="small">Rather do each step yourself?</Text>
          <Button appearance="subtle" spacing="compact" onClick={scenario} isDisabled={!project || busy !== null}>
            Create the issues only
          </Button>
          {busy === 'scenario' ? <Spinner size="small" label="Creating" /> : null}
        </Inline>
        {msg ? <SectionMessage appearance={msg.kind}><Text>{msg.text}</Text></SectionMessage> : null}
      </Stack>
    </Box>
  );
};

/** On a sample incident: replay the scripted morning, and add a simulated person to try the rules. */
export const DemoPanel = ({ matterId, hasSimulated, isOpen, onChanged }: { matterId: string; hasSimulated: boolean; isOpen: boolean; onChanged: () => void }) => {
  const { home } = useDemoHome();
  const [shown, setShown] = useState(false);
  const [name, setName] = useState('');
  const [action, setAction] = useState<'open' | 'mention' | 'assign'>('open');
  const [by, setBy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  if (!isOpen) return null;
  const play = () => {
    setPlaying(true);
    call<Result>('demo', { op: 'play', matterId })
      .then((r) => setMsg(r.ok ? `Replaying the morning: ${r.people ?? ''} simulated people over about a minute.` : (r.message ?? 'Could not play.')))
      .finally(() => setPlaying(false));
  };
  const simulate = () =>
    call<Result>('simulate', { matterId, name, action, by }).then((r) => {
      setMsg(r.message ?? (r.ok ? 'Done.' : 'Could not simulate.'));
      if (r.ok) onChanged();
    });
  const cast = home?.cast ?? [];
  const actions = [
    { label: 'opens the incident', value: 'open' },
    { label: 'is mentioned in a comment by…', value: 'mention' },
    { label: 'is assigned work by…', value: 'assign' },
  ];
  if (!shown) {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {!hasSimulated ? (
          <Button onClick={play} isDisabled={playing}>
            Replay the morning
          </Button>
        ) : null}
        <Button appearance="subtle" onClick={() => setShown(true)}>
          Add a simulated person
        </Button>
        {msg ? <Text>{msg}</Text> : null}
      </Inline>
    );
  }
  return (
    <Box padding="space.200" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.150">
        <Text weight="semibold">Add a simulated person</Text>
        <Text>Try the rules: someone who opens the incident with no introduction raises a question.</Text>
        <Inline space="space.150" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="il-sim-name">Name</Label>
            <Textfield id="il-sim-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sasha" width={160} />
          </Stack>
          <Box xcss={{ width: '240px' }}>
            <Select inputId="il-sim-action" options={actions} defaultValue={actions[0]} onChange={(o: { value: 'open' | 'mention' | 'assign' } | null) => setAction(o?.value ?? 'open')} />
          </Box>
          {action !== 'open' ? (
            <Box xcss={{ width: '200px' }}>
              <Select inputId="il-sim-by" placeholder="Who" options={cast.map((c) => ({ label: c.name, value: c.id }))} onChange={(o: { value: string } | null) => setBy(o?.value ?? null)} />
            </Box>
          ) : null}
          <Button appearance="primary" onClick={simulate} isDisabled={name.trim().length < 2 || (action !== 'open' && !by)}>
            Simulate
          </Button>
          <Button appearance="subtle" onClick={() => setShown(false)}>
            Close
          </Button>
        </Inline>
        {msg ? <Text>{msg}</Text> : null}
      </Stack>
    </Box>
  );
};

/** Setup → Sample incident: another one. */
export const DemoSetup = ({ onOpenMatter }: { onOpenMatter: (id: string) => void }) => {
  const { home } = useDemoHome();
  const [project, setProject] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!project && home?.projects?.length) setProject(home.runs?.[home.runs.length - 1]?.projectKey ?? home.projects[0].key);
  }, [home, project]);
  if (!home) return <Spinner />;
  const run = () => {
    setBusy(true);
    call<Result>('demo', { op: 'new-run', projectKey: project })
      .then((r) => (r.ok && r.matterId ? onOpenMatter(r.matterId) : setMsg(r.message ?? 'Could not create a new sample incident.')))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.150">
      <Text>Adds a fresh sample incident and its matter, to try everything again from the start. Nothing is deleted; entries never are.</Text>
      {(home.runs ?? []).length ? <Text>{`Sample incidents so far: ${(home.runs ?? []).map((r) => `${r.codename ?? 'not flagged'} (${r.incident})`).join(', ')}`}</Text> : null}
      <Inline space="space.200" alignBlock="end" shouldWrap>
        {home.projects?.length ? <ProjectPicker projects={home.projects} value={project} onChange={setProject} /> : null}
        <Button onClick={run} isDisabled={!project || busy}>
          New sample incident
        </Button>
        {busy ? <Spinner size="small" /> : null}
      </Inline>
      {msg ? <Text>{msg}</Text> : null}
    </Stack>
  );
};

export const openIssue = (key: string) => router.open(`/browse/${key}`);
