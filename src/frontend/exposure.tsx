// The Exposure tab (F7): who could open the work against who is on the list. A risk indicator only:
// "could open" says nothing about whether anyone did.
import { useEffect, useRef, useState } from 'react';
import { Box, Button, DonutChart, Heading, Inline, SectionMessage, Spinner, Stack, Tag, TagGroup, Text } from '@forge/react';
import { call, short } from './common';
import type { Register } from './types';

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
}

const Big = ({ n, label }: { n: number; label: string }) => (
  <Box padding="space.200" backgroundColor="elevation.surface" xcss={{ borderRadius: 'radius.large', minWidth: '150px', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' }}>
    <Stack space="space.0">
      <Heading as="h1">{String(n)}</Heading>
      <Text>{label}</Text>
    </Stack>
  </Box>
);

export const ExposureView = ({ matterId, last, open, recording }: { matterId: string; last: Register['lastExposure']; open: boolean; recording: boolean }) => {
  const [exp, setExp] = useState<Exposure | null>(null);
  const [busy, setBusy] = useState(false);
  const auto = useRef(false);
  const measure = () => {
    setBusy(true);
    call<Exposure>('measureExposure', { matterId })
      .then(setExp)
      .catch(() => setExp({ ok: false, message: 'Could not measure.' }))
      .finally(() => setBusy(false));
  };
  // The first visit to an open matter measures once, so the tab never opens empty. Later visits show the last
  // measurement. A closed matter never measures by itself: its record has stopped.
  useEffect(() => {
    if (!last && open && recording && !auto.current) {
      auto.current = true;
      measure();
    }
  }, [last, open]);

  const couldOpen = exp?.ok ? (exp.couldOpen ?? 0) : (last?.couldOpen ?? null);
  const unrecorded = exp?.ok ? (exp.unrecorded?.length ?? 0) + (exp.simulated?.unrecorded ?? 0) : (last?.unrecorded ?? 0);
  const when = exp?.ok ? exp.measuredAt : last?.at;
  const notMeasured = exp?.ok ? (exp.itemsNotMeasured ?? 0) : (last?.notMeasured ?? 0);
  const pagesOnly = couldOpen === 0 && notMeasured > 0;
  const simCount = exp?.ok ? (exp.simulated?.couldOpen ?? 0) : (last?.simulatedCouldOpen ?? 0);
  const realUnrecorded = exp?.ok ? (exp.unrecorded ?? []) : [];
  const simGroups = exp?.ok ? (exp.simulated?.groups ?? []) : [];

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
        <Inline space="space.400" shouldWrap alignBlock="center">
          <Stack space="space.150">
            <Inline space="space.150" shouldWrap>
              <Big n={couldOpen} label="could open it" />
              <Big n={Math.max(0, couldOpen - unrecorded)} label="of them on the list" />
              <Big n={unrecorded} label="with no record" />
            </Inline>
            <Text size="small" color="color.text.subtle">
              {`Measured ${short(when)} from Jira's browse permissions.${simCount ? ` Demo: includes ${simCount} simulated people from the scenario's project roles.` : ''}${notMeasured ? ` ${notMeasured} Confluence page(s) not measured.` : ''}${exp?.ok ? '' : ' Measure again to see names.'}`}
            </Text>
          </Stack>
          {couldOpen > 0 ? (
            <Box xcss={{ width: '300px' }}>
              <DonutChart
                data={[
                  { who: 'On the list', people: Math.max(0, couldOpen - unrecorded) },
                  { who: 'No record', people: unrecorded },
                ]}
                colorAccessor="who"
                valueAccessor="people"
                labelAccessor="who"
                colorPalette={[
                  { key: 'On the list', value: '#22A06B' },
                  { key: 'No record', value: '#E56910' },
                ] as never}
                width={300}
                height={240}
                showBorder={false}
                hideMenu
              />
            </Box>
          ) : null}
        </Inline>
      ) : null}
      {exp?.ok && !pagesOnly ? (
        realUnrecorded.length + simGroups.length > 0 ? (
          <SectionMessage appearance="warning" title={`${unrecorded} could open it with no record: remove them if they don't need it`}>
            <Stack space="space.100">
              <TagGroup>
                {realUnrecorded.map((u) => (
                  <Tag key={u.accountId} text={u.name} />
                ))}
                {simGroups.map((g) => (
                  <Tag key={g.group} text={`${g.group} · ${g.count} (simulated)`} color="purpleLight" />
                ))}
              </TagGroup>
              <Text>They can open it through a project role or group. Remove them there, or put the issues under a security level only the list can see.</Text>
            </Stack>
          </SectionMessage>
        ) : (
          <SectionMessage appearance="success">
            <Text>Everyone who can open this work is on the list.</Text>
          </SectionMessage>
        )
      ) : null}
      {exp?.ok && (exp.lostAccess?.length ?? 0) > 0 ? <Text>{`On the list but can no longer open it: ${(exp.lostAccess ?? []).map((u) => u.name).join(', ')}.`}</Text> : null}
    </Stack>
  );
};
