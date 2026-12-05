// Words the console uses for statuses and paths, in one place (workspace/plan/08_ux_and_copy.md section 6).

export type MemberStatus = 'notified' | 'pending_ack' | 'active' | 'ended';
export type LozengeLook = 'default' | 'inprogress' | 'success' | 'moved' | 'removed' | 'new';

export const STATUS: Record<MemberStatus, { label: string; look: LozengeLook; hint: string }> = {
  notified: { label: 'Notified', look: 'default', hint: 'Mentioned, assigned or added, and has not opened it yet.' },
  pending_ack: { label: 'Pending', look: 'moved', hint: 'Opened it and has not acknowledged the notice yet.' },
  active: { label: 'Active', look: 'success', hint: 'Opened it and acknowledged the notice.' },
  ended: { label: 'Ended', look: 'removed', hint: 'Access ended, with a confirmed time.' },
};

/** How someone was brought in, as a short tag. */
export const VIA: Record<string, string> = {
  mention: 'mention',
  'comment-mention': 'comment mention',
  assign: 'assigned',
  manual: 'told outside Jira',
  outside: 'told outside Atlassian',
  'agent-checkin': 'agent check-in',
  automation: 'automation',
};

/** How someone first had access when nobody brought them in. */
export const BASIS: Record<string, string> = {
  opened: 'opened',
  flagged: 'flagged it',
  reporter: 'reporter',
  assignee: 'assignee',
  commenter: 'commenter',
  editor: 'editor',
  author: 'page author',
  told: 'told outside Atlassian',
};

export const HISTORY_BASES = new Set(['reporter', 'assignee', 'commenter', 'editor', 'author', 'history']);

export const MATTER_STATE: Record<string, { label: string; look: LozengeLook }> = {
  open: { label: 'Open', look: 'inprogress' },
  disclosed: { label: 'Announced', look: 'moved' },
  'stood-down': { label: 'Not announced', look: 'moved' },
  closed: { label: 'Sealed', look: 'success' },
};

/** The matter's state label. A matter that stopped recording without an announcement reads "Not announced". */
export const stateOf = (s: string, endKind?: string | null) =>
  MATTER_STATE[s === 'disclosed' && endKind === 'stood-down' ? 'stood-down' : s] ?? { label: s, look: 'default' as LozengeLook };
