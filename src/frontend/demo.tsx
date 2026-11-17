// Judge kit screens (F10): first run (express demo or guided), new demo run, play the cast, simulate a person.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack, Text, Textfield } from '@forge/react';
import { router } from '@forge/bridge';
import { call } from './common';

interface DemoHome {
  ok: boolean;
  message?: string;
  projects?: { key: string; name: string; type: string }[];
  cast?: { id: string; name: string; role: string }[];
  runs?: { n: number; projectKey: string; incident: string; bug: string; matterId: string | null; codename: string | null }[];
}
type Result = { ok: boolean; message?: string; matterId?: string; codename?: string; incident?: string; bug?: string; created?: boolean; steps?: number };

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
    <Label labelFor="il-demo-project">Project for the demo issues</Label>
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

const STEPS = [
  { title: 'Create the scenario', text: 'Adds a ransomware incident, a sub-task, a linked task and an ordinary bug to the project you choose.' },
  { title: 'Look at the suggestion', text: 'The rules suggest the incident (Highest priority, security label) and ignore the bug. Flag the incident from the card.' },
  { title: 'Open the incident', text: 'The notice appears for you. Acknowledge it; your status moves to Active live.' },
  { title: 'Play the cast', text: 'On the matter, Play the cast adds simulated people through the real rules, on a scenario clock.' },
  { title: 'Link any issue to the incident', text: 'It joins the matter, and people who worked on it are added.' },
  { title: 'Measure exposure', text: 'Exposure tab: who could open the work against who is on the list.' },
  { title: 'Close and seal', text: 'Close and export tab: record the announcement, review end times, seal.' },
  { title: 'Export and verify', text: 'Download the files and run the two tamper tests.' },
];

/** Shown when there are no matters yet. */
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
      .then((r) => (r.ok && r.matterId ? onOpenMatter(r.matterId) : setMsg({ kind: 'error', text: r.message ?? 'Could not start the demo.' })))
      .catch(() => setMsg({ kind: 'error', text: 'Could not start the demo.' }))
      .finally(() => setBusy(null));
  };
  const scenario = () => {
    setBusy('scenario');
    setMsg(null);
    call<Result>('demo', { op: 'scenario', projectKey: project })
      .then((r) => {
        if (!r.ok) return setMsg({ kind: 'error', text: r.message ?? 'Could not create the scenario.' });
        setMsg({ kind: 'success', text: `${r.created ? 'Created' : 'Already there'}: incident ${r.incident} and ordinary bug ${r.bug}. The suggestion card for the incident appears above the flag form.` });
        onChanged();
      })
      .catch(() => setMsg({ kind: 'error', text: 'Could not create the scenario.' }))
      .finally(() => setBusy(null));
  };

  if (!home) return <Spinner label="Loading" />;
  const projects = home.projects ?? [];
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading as="h2">See it work</Heading>
        <Text>Insider Ledger builds the insider list from what people actually do in Jira and Confluence, and seals it as a record you can check. Try it on demo data first.</Text>
      </Stack>
      {projects.length === 0 ? (
        <SectionMessage appearance="warning" title="Create a Jira project first">
          <Text>The demo adds a few issues to an existing project. Create any project (a software or service project), then come back.</Text>
        </SectionMessage>
      ) : (
        <ProjectPicker projects={projects} value={project} onChange={setProject} />
      )}
      <Inline space="space.300" shouldWrap alignBlock="stretch">
        <Box padding="space.300" backgroundColor="color.background.accent.blue.subtlest" xcss={{ width: '380px', borderRadius: 'radius.large' }}>
          <Stack space="space.150">
            <Heading as="h3">Run the express demo</Heading>
            <Text>One click. Creates the scenario, flags the incident as a demo matter in your name and plays a cast of simulated people. The register and spread fill live within about a minute.</Text>
            <Inline space="space.100" alignBlock="center">
              <Button appearance="primary" onClick={express} isDisabled={!project || busy !== null}>
                Run express demo
              </Button>
              {busy === 'express' ? <Spinner size="small" label="Creating the scenario" /> : null}
            </Inline>
          </Stack>
        </Box>
        <Box padding="space.300" backgroundColor="color.background.neutral.subtle" xcss={{ width: '420px', borderRadius: 'radius.large' }}>
          <Stack space="space.100">
            <Heading as="h3">Or do each step yourself</Heading>
            {STEPS.map((s, i) => (
              <Text key={s.title}>
                <Text weight="semibold">{`${i + 1}. ${s.title}. `}</Text>
                {s.text}
              </Text>
            ))}
            <Inline space="space.100" alignBlock="center">
              <Button onClick={scenario} isDisabled={!project || busy !== null}>
                Create the scenario
              </Button>
              {busy === 'scenario' ? <Spinner size="small" label="Creating" /> : null}
            </Inline>
          </Stack>
        </Box>
      </Inline>
      {msg ? <SectionMessage appearance={msg.kind}><Text>{msg.text}</Text></SectionMessage> : null}
      <SectionMessage appearance="information" title="What is real and what is simulated">
        <Stack space="space.050">
          <Text>Real: your flag, your acknowledgment, every item you open, links you add, exposure, closing, the seal and the export.</Text>
          <Text>Simulated: the cast (marked "simulated" on every row and in every export) and their times, which run on a scenario clock.</Text>
          <Text>To see another real person captured, invite a second account of your own and open the incident in a private window.</Text>
        </Stack>
      </SectionMessage>
    </Stack>
  );
};

/** Demo controls on a demo matter: play the cast and simulate a person. */
export const DemoPanel = ({ matterId, hasSimulated, isOpen, onChanged }: { matterId: string; hasSimulated: boolean; isOpen: boolean; onChanged: () => void }) => {
  const { home } = useDemoHome();
  const [name, setName] = useState('');
  const [action, setAction] = useState<'open' | 'mention' | 'assign'>('open');
  const [by, setBy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  if (!isOpen) return null;
  const play = () => {
    setPlaying(true);
    call<Result>('demo', { op: 'play', matterId })
      .then((r) => setMsg(r.ok ? `The cast is playing: ${r.steps} steps over about a minute. Watch the register and the spread.` : (r.message ?? 'Could not play.')))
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
  return (
    <Box padding="space.200" backgroundColor="color.background.accent.blue.subtlest">
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Demo controls</Heading>
          <Lozenge appearance="new">Simulated people only</Lozenge>
        </Inline>
        {!hasSimulated ? (
          <Inline space="space.100" alignBlock="center">
            <Button appearance="primary" onClick={play} isDisabled={playing}>
              Play the cast
            </Button>
            <Text>Seven simulated people go through the real rules over about a minute.</Text>
          </Inline>
        ) : null}
        <Text>Simulate a person to test the rules yourself: someone who opens the incident with no introduction shows as "nobody brought them in".</Text>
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
          <Button onClick={simulate} isDisabled={name.trim().length < 2 || (action !== 'open' && !by)}>
            Simulate
          </Button>
        </Inline>
        {msg ? <Text>{msg}</Text> : null}
      </Stack>
    </Box>
  );
};

/** Setup → Demo: another run. */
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
      .then((r) => (r.ok && r.matterId ? onOpenMatter(r.matterId) : setMsg(r.message ?? 'Could not start a new run.')))
      .finally(() => setBusy(false));
  };
  return (
    <Stack space="space.150">
      <Text>A new run creates a fresh incident and a new demo matter with the next codename. Nothing is deleted: entries never are.</Text>
      {(home.runs ?? []).length ? <Text>{`Runs so far: ${(home.runs ?? []).map((r) => `${r.codename ?? 'not flagged'} (${r.incident})`).join(', ')}`}</Text> : null}
      <Inline space="space.200" alignBlock="end" shouldWrap>
        {home.projects?.length ? <ProjectPicker projects={home.projects} value={project} onChange={setProject} /> : null}
        <Button onClick={run} isDisabled={!project || busy}>
          New demo run
        </Button>
        {busy ? <Spinner size="small" /> : null}
      </Inline>
      {msg ? <Text>{msg}</Text> : null}
    </Stack>
  );
};

export const openIssue = (key: string) => router.open(`/browse/${key}`);
