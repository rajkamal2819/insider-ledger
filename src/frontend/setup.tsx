// Setup tab (F10): what this site can do, compliance officers, the company for the export header, rules, about.
import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack, Tag, TagGroup, Text, Textfield, UserPicker } from '@forge/react';
import { rovo } from '@forge/bridge';
import { call, short } from './common';
import { DemoSetup } from './demo';

interface Setup {
  ok: boolean;
  message?: string;
  capabilities?: { key: string; label: string; state: 'yes' | 'no' | 'not-yet' | 'not-used'; detail: string }[];
  officers?: { accountId: string; name: string }[];
  company?: { name: string; address: string };
  rules?: Record<string, unknown>;
  settings?: { pageLinks: boolean; archiveProject: string | null };
  projects?: { key: string; name: string }[];
  history?: { intact: boolean; count: number; rows: { seq: number; at: string; text: string }[] };
}

const STATE: Record<string, { label: string; appearance: 'success' | 'removed' | 'moved' | 'default' }> = {
  yes: { label: 'Yes', appearance: 'success' },
  no: { label: 'No', appearance: 'removed' },
  'not-yet': { label: 'Not seen yet', appearance: 'moved' },
  'not-used': { label: 'Not in this build', appearance: 'default' },
};

type Cap = NonNullable<Setup['capabilities']>[number];
/** Rovo availability is only known in the browser, so the Setup tab settles that one line itself. */
const rovoLine = (c: Cap, on: boolean): Cap =>
  on
    ? { ...c, state: 'yes', detail: 'On. In Rovo chat, pick the Insider Ledger agent. It answers from the record and cites entries.' }
    : { ...c, state: 'no', detail: 'Rovo is not on for this site. Ask the record on a matter\'s Spread tab instead.' };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
    <Stack space="space.150">
      <Heading as="h3">{title}</Heading>
      {children}
    </Stack>
  </Box>
);

export const SetupTab = ({ onOpenMatter }: { onOpenMatter: (id: string) => void }) => {
  const [s, setS] = useState<Setup | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [person, setPerson] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    call<Setup>('setupHome')
      .then((r) => {
        setS(r);
        setName(r.company?.name ?? '');
        setAddress(r.company?.address ?? '');
      })
      .catch(() => setS({ ok: false, message: 'Could not load.' }));
  }, []);
  useEffect(load, [load]);
  const [rovoOn, setRovoOn] = useState<boolean | null>(null);
  useEffect(() => {
    rovo.isEnabled().then(setRovoOn).catch(() => setRovoOn(false));
  }, []);
  if (!s) return <Spinner label="Loading" />;
  if (!s.ok) return <SectionMessage appearance="error"><Text>{s.message ?? 'Could not load.'}</Text></SectionMessage>;

  const officer = (op: 'add' | 'remove', accountId: string) =>
    call<{ ok: boolean; message?: string }>('officer', { op, accountId }).then((r) => {
      setMsg(r.ok ? null : (r.message ?? 'Could not change.'));
      load();
    });
  const rules = s.rules as { keywords?: string[]; securityLabels?: string[]; revenueSystems?: string[]; threshold?: number } | undefined;

  return (
    <Stack space="space.300">
      <Section title="What this site can do">
        {(s.capabilities ?? []).map((raw) => (raw.key === 'rovo' && rovoOn !== null ? rovoLine(raw, rovoOn) : raw)).map((c) => (
          <Inline key={c.key} space="space.150" alignBlock="center" shouldWrap>
            <Box xcss={{ width: '120px', minWidth: '120px' }}>
              <Lozenge appearance={STATE[c.state].appearance}>{STATE[c.state].label}</Lozenge>
            </Box>
            <Box xcss={{ width: '190px', minWidth: '190px' }}>
              <Text weight="medium">{c.label}</Text>
            </Box>
            <Text color="color.text.subtle">{c.detail}</Text>
          </Inline>
        ))}
      </Section>

      <Section title="Compliance officers">
        <Text color="color.text.subtle">Officers flag work, see registers, close matters and export. Everyone else sees only their own status.</Text>
        {(s.officers ?? []).map((o) => (
          <Inline key={o.accountId} space="space.100" alignBlock="center">
            <Text>{o.name}</Text>
            {(s.officers ?? []).length > 1 ? (
              <Button appearance="subtle" onClick={() => officer('remove', o.accountId)}>
                Remove
              </Button>
            ) : null}
          </Inline>
        ))}
        <Inline space="space.150" alignBlock="end">
          <Box xcss={{ width: '260px' }}>
            <UserPicker label="Add an officer" name="il-officer" onChange={(u) => setPerson(u?.id ?? null)} />
          </Box>
          <Button onClick={() => person && officer('add', person)} isDisabled={!person}>
            Add
          </Button>
        </Inline>
        {msg ? <Text>{msg}</Text> : null}
      </Section>

      <Section title="Company (for the export header)">
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="il-co-name">Issuer name</Label>
            <Textfield id="il-co-name" value={name} onChange={(e) => setName(e.target.value)} width={260} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-co-addr">Registered address</Label>
            <Textfield id="il-co-addr" value={address} onChange={(e) => setAddress(e.target.value)} width={360} />
          </Stack>
          <Button onClick={() => call('saveCompany', { name, address }).then(load)}>Save</Button>
        </Inline>
      </Section>

      <Section title="Suggestion rules">
        <Text color="color.text.subtle">Rules only suggest; an officer decides. They score severity (Highest priority, SEV-1 or SEV-2), nature (a security label or incident type), these words and these systems.</Text>
        {rules ? (
          <Stack space="space.100">
            {rules.securityLabels ? <Inline space="space.100" alignBlock="center" shouldWrap><Text weight="medium">Labels</Text><TagGroup>{rules.securityLabels.map((x) => <Tag key={x} text={x} />)}</TagGroup></Inline> : null}
            {rules.keywords ? <Inline space="space.100" alignBlock="center" shouldWrap><Text weight="medium">Words</Text><TagGroup>{rules.keywords.map((x) => <Tag key={x} text={x} />)}</TagGroup></Inline> : null}
            {rules.revenueSystems ? <Inline space="space.100" alignBlock="center" shouldWrap><Text weight="medium">Systems</Text><TagGroup>{rules.revenueSystems.map((x) => <Tag key={x} text={x} />)}</TagGroup></Inline> : null}
            {rules.threshold !== undefined ? <Text size="small" color="color.text.subtle">{`Suggested at a score of ${rules.threshold} or more.`}</Text> : null}
          </Stack>
        ) : null}
      </Section>

      <Section title="Confluence pages">
        <Text>
          {s.settings?.pageLinks === false
            ? 'Off. A page that links to a flagged issue does not join its matter, and the app reads no page text.'
            : 'On. While a matter is open, a page created or edited to link to its flagged issue joins the matter. To find those links the app reads the text of pages as they change, and keeps nothing about pages that do not join.'}
        </Text>
        <Inline>
          <Button onClick={() => call('saveSetting', { pageLinks: s.settings?.pageLinks === false }).then(load)}>
            {s.settings?.pageLinks === false ? 'Turn on' : 'Turn off'}
          </Button>
        </Inline>
      </Section>

      <Section title="Sealed records">
        <Text>
          {s.settings?.archiveProject
            ? `Each matter gets a record issue in ${s.settings.archiveProject}. While the matter is open, a daily anchor (the number of entries and the last hash) is added there as a comment, so tampering shows before the seal too; when it is sealed, its three files are attached. They stay in Jira after the app is uninstalled. Make sure only compliance can see ${s.settings.archiveProject}.`
            : 'Choose a project to keep each sealed matter\'s files in Jira (a new issue with the three files attached), so they outlive the app. Pick one only compliance can see. Without one, keep them from the sealed matter by hand.'}
        </Text>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Box xcss={{ width: '300px' }}>
            <Select
              inputId="il-archive-project"
              placeholder="Not kept automatically"
              value={s.settings?.archiveProject ? { label: s.settings.archiveProject, value: s.settings.archiveProject } : null}
              options={[{ label: 'Not kept automatically', value: '' }, ...(s.projects ?? []).map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))]}
              onChange={(o: { value: string } | null) => void call('saveSetting', { archiveProject: o?.value ? o.value : null }).then(load)}
            />
          </Box>
        </Inline>
      </Section>

      <Section title="Settings history">
        <Text color="color.text.subtle">
          {`Every change to the officers, the company details and the switches above, with who made it. Kept in its own hash chain${s.history?.rows?.length ? (s.history.intact ? ', which checks out' : ', which does not check out: someone changed it outside the app') : ''}. Exports include the changes up to the seal.`}
        </Text>
        {(s.history?.rows ?? []).length ? (
          <Stack space="space.050">
            {(s.history?.rows ?? []).map((r) => (
              <Text key={r.seq} size="small">{`${short(r.at)} · ${r.text}`}</Text>
            ))}
          </Stack>
        ) : (
          <Text size="small">No changes recorded yet.</Text>
        )}
      </Section>

      <Section title="Sample incident">
        <DemoSetup onOpenMatter={onOpenMatter} />
      </Section>

      <Section title="About">
        <Text>Records who opened flagged work in Jira, Jira Service Management and Confluence, who brought them in and why, and seals the list when the news is public.</Text>
        <Text>It cannot see email, chat, downloads or what anyone understood. "Had access" means the app saw them open the work.</Text>
        <Text>No outbound calls. About work that is not flagged, only suggestions are kept, until an officer decides. Uninstalling deletes the app's data; a sealed matter's files are also attached to its root issue, so they stay in Jira.</Text>
        <Text>A record-keeping aid, not legal advice: your counsel decides what is inside information.</Text>
      </Section>
    </Stack>
  );
};
