// Setup tab (F10): what this site can do, compliance officers, the company for the export header, rules, about.
import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, Lozenge, SectionMessage, Spinner, Stack, Text, Textfield, UserPicker } from '@forge/react';
import { rovo } from '@forge/bridge';
import { call } from './common';
import { DemoSetup } from './demo';

interface Setup {
  ok: boolean;
  message?: string;
  capabilities?: { key: string; label: string; state: 'yes' | 'no' | 'not-yet' | 'not-used'; detail: string }[];
  officers?: { accountId: string; name: string }[];
  company?: { name: string; address: string };
  rules?: Record<string, unknown>;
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
    ? { ...c, state: 'yes', detail: 'Rovo is on. Open Rovo chat and choose the Insider Ledger agent; it answers only from the record and cites the rows it used.' }
    : { ...c, state: 'no', detail: 'Rovo is not on for this site. The same questions are answered in the Spread and time tab.' };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Box padding="space.200" backgroundColor="color.background.neutral.subtle">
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
          <Inline key={c.key} space="space.150" alignBlock="start">
            <Box xcss={{ width: '140px', minWidth: '140px' }}>
              <Lozenge appearance={STATE[c.state].appearance}>{STATE[c.state].label}</Lozenge>
            </Box>
            <Stack space="space.0">
              <Text weight="medium">{c.label}</Text>
              <Text>{c.detail}</Text>
            </Stack>
          </Inline>
        ))}
      </Section>

      <Section title="Compliance officers">
        <Text>Officers can flag work, see every register, close matters and export. Everyone else only ever sees their own status.</Text>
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
        <Text>Rules only suggest; an officer always decides. An issue is suggested when it scores at least the threshold.</Text>
        {rules ? (
          <Stack space="space.050">
            <Text>Severity: Highest priority, or SEV-1 or SEV-2 in the summary. Nature: a security label or an incident issue type.</Text>
            {rules.securityLabels ? <Text>{`Security labels: ${rules.securityLabels.join(', ')}`}</Text> : null}
            {rules.keywords ? <Text>{`Words in the summary: ${rules.keywords.join(', ')}`}</Text> : null}
            {rules.revenueSystems ? <Text>{`Revenue systems: ${rules.revenueSystems.join(', ')}`}</Text> : null}
            {rules.threshold !== undefined ? <Text>{`Threshold: ${rules.threshold}`}</Text> : null}
          </Stack>
        ) : null}
      </Section>

      <Section title="Demo">
        <DemoSetup onOpenMatter={onOpenMatter} />
      </Section>

      <Section title="About">
        <Text>Insider Ledger records who opened flagged work in Jira, Jira Service Management and Confluence, who brought them in and why, and seals the list as a hash-chained record when the information is made public.</Text>
        <Text>It cannot see conversations outside these products, downloads, screenshots, or what anyone understood. "Had access" means the app saw them open the work.</Text>
        <Text>The app makes no outbound calls and stores nothing about items that are not flagged. Uninstalling the app deletes its data: export every closed matter to your records system first.</Text>
        <Text>Insider Ledger supports your compliance process; it does not give legal advice.</Text>
      </Section>
    </Stack>
  );
};
