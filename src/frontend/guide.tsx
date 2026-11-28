// The demo guide on demo matters (F10): where you are, what to try next, one button to do it.
import { useState } from 'react';
import { Box, Button, Inline, ProgressTracker, SectionMessage, Stack, Text } from '@forge/react';
import { nextStep, type GuideAction, type GuideStep } from './guideSteps';

export const DemoGuide = ({ steps, onAction }: { steps: GuideStep[]; onAction: (a: GuideAction) => void }) => {
  const [hidden, setHidden] = useState(false);
  const next = nextStep(steps);
  const done = steps.filter((s) => s.done).length;
  if (hidden) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Text size="small" color="color.text.subtle">{`Demo guide · ${done} of ${steps.length} done`}</Text>
        <Button appearance="subtle" spacing="compact" onClick={() => setHidden(false)}>
          Show
        </Button>
      </Inline>
    );
  }
  if (!next) {
    return (
      <SectionMessage appearance="success" title="You have seen the whole loop">
        <Text>Everything here also works on your own work: open any issue, then ••• → Insider Ledger to flag it.</Text>
      </SectionMessage>
    );
  }
  return (
    <Box padding="space.200" backgroundColor="color.background.accent.blue.subtlest" xcss={{ borderRadius: 'radius.large' }}>
      <Stack space="space.150">
        <ProgressTracker
          label="Demo guide"
          items={steps.map((s, i) => ({
            id: s.id,
            label: s.label,
            // A line joins two steps only when both are done, so a step done out of order stands alone.
            percentageComplete: s.done && steps[i + 1]?.done ? 100 : 0,
            status: s.done ? 'visited' : s.id === next.id ? 'current' : 'unvisited',
          }))}
        />
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Text weight="semibold">{`Next: ${next.next}`}</Text>
          <Button appearance="primary" onClick={() => onAction(next.action.kind)}>
            {next.action.label}
          </Button>
          <Button appearance="subtle" onClick={() => setHidden(true)}>
            Hide guide
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
};
