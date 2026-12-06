// Getting started, on a sample incident (F10): one line saying what to try next, with one button to do it. The full list
// of steps opens on request, each marked in words, not only by colour. Hiding it lasts for the session.
import { useState } from 'react';
import { Box, Button, Inline, Stack, Text } from '@forge/react';
import { nextStep, type GuideAction, type GuideStep } from './guideSteps';

// Kept outside the component so the choice survives switching tabs and reloading the matter.
let hiddenForSession = false;

export const DemoGuide = ({ steps, onAction }: { steps: GuideStep[]; onAction: (a: GuideAction) => void }) => {
  const [hidden, setHidden] = useState(hiddenForSession);
  const [all, setAll] = useState(false);
  const next = nextStep(steps);
  const done = steps.filter((s) => s.done).length;
  const hide = (h: boolean) => {
    hiddenForSession = h;
    setHidden(h);
  };
  if (hidden) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Text size="small" color="color.text.subtle">{`Getting started · ${done} of ${steps.length} done`}</Text>
        <Button appearance="subtle" spacing="compact" onClick={() => hide(false)}>
          Show
        </Button>
      </Inline>
    );
  }
  return (
    <Box paddingInline="space.150" paddingBlock="space.100" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.100">
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Text size="small" weight="semibold">{`Getting started · ${done} of ${steps.length}`}</Text>
          {next ? (
            <>
              <Text>{`Next: ${next.next}`}</Text>
              <Button appearance="primary" spacing="compact" onClick={() => onAction(next.action.kind)}>
                {next.action.label}
              </Button>
            </>
          ) : (
            <Text>You have seen the whole loop. Everything here also works on your own work: open any issue, then ••• → Insider Ledger.</Text>
          )}
          <Button appearance="subtle" spacing="compact" onClick={() => setAll(!all)}>
            {all ? 'Fewer steps' : 'All steps'}
          </Button>
          <Button appearance="subtle" spacing="compact" onClick={() => hide(true)}>
            Hide
          </Button>
        </Inline>
        {all ? (
          <Inline space="space.200" shouldWrap>
            {steps.map((s, i) => (
              <Text key={s.id} size="small" color={s.done ? 'color.text.success' : next?.id === s.id ? 'color.text' : 'color.text.subtle'} weight={next?.id === s.id ? 'semibold' : 'regular'}>
                {`${i + 1}. ${s.label} · ${s.done ? 'done' : next?.id === s.id ? 'next' : 'to do'}`}
              </Text>
            ))}
          </Inline>
        ) : null}
      </Stack>
    </Box>
  );
};
