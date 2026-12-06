// Everything shown on the work itself: the invisible beacon with its notice and reason prompt (F2, F3, F5),
// the quiet status panel on flagged issues and pages, and flagging from the issue's ••• menu (F1).
import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import { events, requestJira, router, view } from '@forge/bridge';
import { FLAG_PROPERTY } from '../matter/constants';
import { call, consolePath, short } from './common';
import { stateOf } from './labels';

export interface NoticeText {
  title: string;
  intro: string;
  duties: string[];
  confirm: string;
  version: string;
}

const ReasonPrompt = ({ prompt, onDone }: { prompt: { id: string; toName: string }; onDone: () => void }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    call<{ ok: boolean; message?: string }>('giveReason', { promptId: prompt.id, text })
      .then((r) => (r.ok ? onDone() : setError(r.message ?? 'Could not save.')))
      .catch(() => setError('Could not save.'))
      .finally(() => setBusy(false));
  };
  return (
    <ModalTransition>
      <Modal onClose={onDone}>
        <ModalHeader>
          <ModalTitle>Why does {prompt.toName} need this?</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <Stack space="space.100">
            <Text>You brought them into flagged work. One line; compliance sees it next to their name.</Text>
            <Label labelFor="il-reason">Reason</Label>
            <Textfield id="il-reason" value={text} onChange={(e) => setText(e.target.value)} placeholder="Needs the auth logs" />
            {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={onDone}>
            Later
          </Button>
          <Button appearance="primary" onClick={save} isDisabled={busy || text.trim().length < 2}>
            Save
          </Button>
        </ModalFooter>
      </Modal>
    </ModalTransition>
  );
};

const STATUS_CHANGED = 'IL_STATUS_CHANGED';

export const Notice = ({ text, isDemo, onDone }: { text: NoticeText; isDemo: boolean; onDone: (acknowledged: boolean) => void }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ack = () => {
    setBusy(true);
    call<{ ok: boolean }>('acknowledge')
      .then((r) => {
        if (!r.ok) return setError('Could not record your acknowledgment. Try again.');
        events.emit(STATUS_CHANGED, {}).catch(() => undefined);
        onDone(true);
      })
      .catch(() => setError('Could not record your acknowledgment. Try again.'))
      .finally(() => setBusy(false));
  };
  return (
    <ModalTransition>
      <Modal onClose={() => onDone(false)}>
        <ModalHeader>
          <ModalTitle>{text.title}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <Stack space="space.150">
            {isDemo ? (
              <Inline>
                <Lozenge appearance="new">Sample incident</Lozenge>
              </Inline>
            ) : null}
            <Text>{text.intro}</Text>
            {text.duties.map((d) => (
              <Text key={d}>• {d}</Text>
            ))}
            <Text>{text.confirm}</Text>
            {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={() => onDone(false)}>
            Later
          </Button>
          <Button appearance="primary" onClick={ack} isDisabled={busy}>
            Acknowledge
          </Button>
        </ModalFooter>
      </Modal>
    </ModalTransition>
  );
};

interface Opened {
  ok: boolean;
  flagged?: boolean;
  needsAck?: boolean;
  isDemo?: boolean;
  notice?: NoticeText | null;
  reasonPrompts?: { id: string; toName: string }[];
}

/** Invisible: reports the open, and shows the notice if this person has not acknowledged yet. */
/**
 * Whether this issue carries the app's flag property, read in the browser with the viewer's own permissions, so
 * an unflagged issue (nearly every open) costs no app function at all. Confluence needs no check: its background
 * script loads only on flagged pages (a display condition). When the answer is unclear, the app is asked anyway:
 * a missed open on flagged work is worse than an extra call.
 */
async function mightBeFlagged(): Promise<boolean> {
  try {
    const ctx = (await view.getContext()) as { extension?: { issue?: { id?: string } } };
    const issueId = ctx.extension?.issue?.id;
    if (issueId) {
      const r = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueId)}/properties/${FLAG_PROPERTY}`);
      return r.status !== 404;
    }
  } catch {
    // Unclear: fall through and ask the app.
  }
  return true;
}

export const Beacon = () => {
  const sent = useRef(false);
  const [state, setState] = useState<Opened | null>(null);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    mightBeFlagged()
      .then((maybe) => (maybe ? call<Opened>('itemOpened').then(setState) : undefined))
      .catch(() => undefined);
  }, []);
  if (!state?.flagged) return null;
  if (state.needsAck && state.notice) {
    return <Notice text={state.notice} isDemo={Boolean(state.isDemo)} onDone={() => setState({ ...state, needsAck: false })} />;
  }
  const next = state.reasonPrompts?.[0];
  if (next) {
    return <ReasonPrompt prompt={next} onDone={() => setState({ ...state, reasonPrompts: state.reasonPrompts?.slice(1) })} />;
  }
  return null;
};

// ---------------------------------------------------------------- status on the work item

interface Status {
  ok: boolean;
  message?: string;
  officer?: boolean;
  flagged?: boolean;
  matter?: { id: string | null; codename: string; state: string; isDemo: boolean; sealedAt: string | null; seal: string | null } | null;
  me?: { status: string; firstAccessAt: string | null; ackAt: string | null; endedAt: string | null } | null;
  counts?: { onList: number; pending: number; notified: number; unexplained: number } | null;
  suggestion?: string[] | null;
  suggestedCodename?: string | null;
  notice?: NoticeText | null;
}

function useStatus() {
  const [s, setS] = useState<Status | null>(null);
  const load = () =>
    call<Status>('itemStatus')
      .then(setS)
      .catch(() => setS({ ok: false, message: 'Could not load.' }));
  useEffect(() => {
    void load();
    // The notice on the same page says when it was acknowledged; the panel then reloads. Same-page events only:
    // nothing about other matters reaches this viewer, and the panel never polls.
    const sub = events.on(STATUS_CHANGED, () => void load()).catch(() => null);
    return () => {
      sub.then((x) => x?.unsubscribe()).catch(() => undefined);
    };
  }, []);
  return { s, load };
}

function useOpenConsole() {
  const ctx = useProductContext() as { localId?: string; environmentId?: string } | undefined;
  return (path: string) => {
    const url = consolePath(ctx?.localId, ctx?.environmentId, path);
    if (url) return router.navigate(url).catch(() => undefined);
    return router.navigate({ target: 'module', moduleKey: 'il-console', path } as never).catch(() => undefined);
  };
}

const StatusBody = ({ s, onChanged }: { s: Status; onChanged: () => void }) => {
  const [reading, setReading] = useState(false);
  const openConsole = useOpenConsole();
  const m = s.matter;
  if (!m) return <Text>Not flagged.</Text>;
  const st = stateOf(m.state);
  const me = s.me;
  return (
    <Stack space="space.150">
      <Inline space="space.075" alignBlock="center" shouldWrap>
        <Lozenge appearance="moved">Inside information</Lozenge>
        <Text weight="semibold">{m.codename}</Text>
        <Lozenge appearance={st.look}>{st.label}</Lozenge>
        {m.isDemo ? <Lozenge appearance="new">Sample</Lozenge> : null}
      </Inline>
      {m.state === 'closed' ? (
        <Text>{`Sealed ${short(m.sealedAt)}. Compliance has closed this matter.`}</Text>
      ) : m.state === 'disclosed' || m.state === 'stood-down' ? (
        <Text>Recording has stopped. Compliance is closing the list.</Text>
      ) : (
        <Text>Don't trade the company's shares or share this outside the people working on it. Bring people in here, so they are recorded.</Text>
      )}
      {me?.ackAt ? (
        <Text>{`You acknowledged ${short(me.ackAt)}.`}</Text>
      ) : s.notice ? (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>You have not acknowledged yet.</Text>
          <Button appearance="primary" onClick={() => setReading(true)}>
            Read and acknowledge
          </Button>
        </Inline>
      ) : null}
      {s.officer && s.counts ? (
        <Box padding="space.100" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'radius.large' }}>
          <Stack space="space.075">
            <Text>{`${s.counts.onList} on the list · ${s.counts.pending} pending${s.counts.unexplained ? ` · ${s.counts.unexplained} with no introduction` : ''}`}</Text>
            {m.id ? (
              <Inline>
                <Button onClick={() => openConsole(`/matter/${encodeURIComponent(m.id ?? '')}`)}>Open the register</Button>
              </Inline>
            ) : null}
          </Stack>
        </Box>
      ) : null}
      {reading && s.notice ? (
        <Notice
          text={s.notice}
          isDemo={m.isDemo}
          onDone={(acked) => {
            setReading(false);
            if (acked) onChanged();
          }}
        />
      ) : null}
    </Stack>
  );
};

/** The issue context panel and the page byline: shown only where the app set its property, so only on flagged work. */
export const ItemPanel = () => {
  const { s, load } = useStatus();
  if (!s) return <Spinner size="small" label="Loading" />;
  if (!s.ok) return <Text>{s.message ?? 'Could not load.'}</Text>;
  return <StatusBody s={s} onChanged={load} />;
};

/** ••• → Insider Ledger on an issue. Officers flag from here; everyone else sees their own status. */
export const IssueAction = () => {
  const ctx = useProductContext() as { extension?: { issue?: { key?: string } } } | undefined;
  const issueKey = ctx?.extension?.issue?.key ?? 'this issue';
  const { s, load } = useStatus();
  const [codename, setCodename] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ matterId: string; codename: string; backfilled: number } | null>(null);
  const openConsole = useOpenConsole();
  useEffect(() => {
    if (s?.suggestedCodename && !codename) setCodename(s.suggestedCodename);
  }, [s, codename]);
  const close = () => view.close().catch(() => undefined);

  if (!s) return <Spinner label="Loading" />;
  if (!s.ok) return <Text>{s.message ?? 'Could not load.'}</Text>;

  const flag = () => {
    setBusy(true);
    setError(null);
    call<{ ok: boolean; message?: string; matterId?: string; codename?: string; backfilled?: number }>('flagHere', { codename, description })
      .then((r) => {
        if (r.ok && r.matterId) {
          setDone({ matterId: r.matterId, codename: r.codename ?? codename, backfilled: r.backfilled ?? 0 });
          void load();
        } else setError(r.message ?? 'Could not flag it.');
      })
      .catch(() => setError('Could not flag it.'))
      .finally(() => setBusy(false));
  };

  let body: React.ReactNode;
  if (done) {
    body = (
      <SectionMessage appearance="success" title={`${issueKey} is flagged as ${done.codename}`}>
        <Text>{`${done.backfilled ? `${done.backfilled === 1 ? '1 person' : `${done.backfilled} people`} from its history ${done.backfilled === 1 ? 'is' : 'are'} on the list. ` : ''}From now on, everyone who opens it sees the notice and is recorded.`}</Text>
      </SectionMessage>
    );
  } else if (s.flagged) {
    body = <StatusBody s={s} onChanged={load} />;
  } else if (!s.officer) {
    body = <Text>{`${issueKey} is not flagged. Only compliance officers can flag work as inside information.`}</Text>;
  } else {
    body = (
      <Stack space="space.200">
        {s.suggestion?.length ? (
          <SectionMessage appearance="warning" title="The rules suggest this may be inside information">
            <Stack space="space.050">
              {s.suggestion.map((r) => (
                <Text key={r}>• {r}</Text>
              ))}
            </Stack>
          </SectionMessage>
        ) : null}
        <Text>You decide. Once flagged, everyone who opens it sees a notice and is recorded, starting with the people already in its history.</Text>
        <Inline space="space.200" shouldWrap alignBlock="end">
          <Stack space="space.050">
            <Label labelFor="il-here-codename">Codename</Label>
            <Textfield id="il-here-codename" value={codename} onChange={(e) => setCodename(e.target.value)} width={180} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="il-here-desc">What it is (optional)</Label>
            <Textfield id="il-here-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Security incident on a revenue system" width={300} />
          </Stack>
        </Inline>
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <Heading as="h3">{done || s.flagged ? 'Insider Ledger' : `Flag ${issueKey} as inside information`}</Heading>
      {body}
      <Inline space="space.100" alignInline="end">
        {done ? (
          <Button onClick={() => openConsole(`/matter/${encodeURIComponent(done.matterId)}`)}>Open the register</Button>
        ) : null}
        <Button appearance={!done && !s.flagged && s.officer ? 'subtle' : 'primary'} onClick={close}>
          {done || s.flagged || !s.officer ? 'Done' : 'Cancel'}
        </Button>
        {!done && !s.flagged && s.officer ? (
          <Button appearance="primary" onClick={flag} isDisabled={busy || codename.trim().length < 2}>
            Flag
          </Button>
        ) : null}
      </Inline>
    </Stack>
  );
};
