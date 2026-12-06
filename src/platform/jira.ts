// Thin wrapper over Jira REST calls. All product calls go through here so errors are handled in one place.

import api, { route } from '@forge/api';
import { withRetry } from './retry';

export type Identity = 'app' | 'user';

export class JiraError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: string,
  ) {
    super(`Jira ${status} on ${path}: ${body.slice(0, 300)}`);
  }
}

function client(as: Identity) {
  return as === 'user' ? api.asUser() : api.asApp();
}

async function call<T>(as: Identity, r: ReturnType<typeof route>, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await withRetry(() =>
    client(as).requestJira(r, {
      method: init?.method ?? 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!res.ok) throw new JiraError(res.status, String(r.value ?? r), text);
  return (text ? JSON.parse(text) : undefined) as T;
}

export interface JiraUserRef {
  accountId: string;
  accountType?: string;
  displayName?: string;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    created?: string;
    reporter?: JiraUserRef | null;
    assignee?: JiraUserRef | null;
    creator?: JiraUserRef | null;
    project?: { id: string; key: string; projectTypeKey?: string };
    issuetype?: { name?: string };
  };
}

export function getIssue(as: Identity, idOrKey: string): Promise<JiraIssue> {
  return call<JiraIssue>(as, route`/rest/api/3/issue/${idOrKey}?fields=summary,created,reporter,assignee,creator,project,issuetype`);
}

export function getIssueForRules(idOrKey: string): Promise<unknown> {
  return call<unknown>('app', route`/rest/api/3/issue/${idOrKey}?fields=summary,priority,issuetype,labels,components`);
}

/** Of these issue IDs, the ones the calling user can browse. One call, made as the user. */
export async function browsableIssues(issueIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(issueIds)].filter((id) => /^\d+$/.test(id)).slice(0, 1000);
  if (!ids.length) return new Set();
  const res = await call<{ projectPermissions?: { permission: string; issues?: number[] }[] }>('user', route`/rest/api/3/permissions/check`, {
    method: 'POST',
    body: { projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], issues: ids.map(Number) }] },
  });
  const ok = new Set<string>();
  for (const p of res.projectPermissions ?? []) if (p.permission === 'BROWSE_PROJECTS') for (const i of p.issues ?? []) ok.add(String(i));
  return ok;
}

/**
 * Emails people about an issue through Jira, as the app: no comment is added and nobody else is told. Jira sends
 * it only to those who can browse the issue.
 */
export async function notifyUsers(issueIdOrKey: string, accountIds: string[], subject: string, textBody: string, htmlBody: string): Promise<void> {
  await call<void>('app', route`/rest/api/3/issue/${issueIdOrKey}/notify`, {
    method: 'POST',
    body: { subject, textBody, htmlBody, to: { users: accountIds.map((accountId) => ({ accountId })) }, restrict: { permissions: [{ key: 'BROWSE' }] } },
  });
}

/** Attaches text files to an issue in one multipart request. */
export async function attachFiles(as: Identity, issueIdOrKey: string, files: { name: string; type: string; content: string }[]): Promise<void> {
  const boundary = `----insiderledger${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const body =
    files
      .map((f) => `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '-')}"\r\nContent-Type: ${f.type}\r\n\r\n${f.content}\r\n`)
      .join('') + `--${boundary}--\r\n`;
  const r = route`/rest/api/3/issue/${issueIdOrKey}/attachments`;
  const res = await withRetry(() =>
    client(as).requestJira(r, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-Atlassian-Token': 'no-check', 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: new TextEncoder().encode(body).buffer as ArrayBuffer,
    }),
  );
  if (!res.ok) throw new JiraError(res.status, String(r.value ?? r), await res.text());
}

/** Issues linked to, and sub-tasks of, an issue. */
export async function getIssueRelations(idOrKey: string): Promise<{ links: string[]; subtasks: string[] }> {
  const res = await call<{ fields: { issuelinks?: { inwardIssue?: { id: string }; outwardIssue?: { id: string } }[]; subtasks?: { id: string }[] } }>(
    'app',
    route`/rest/api/3/issue/${idOrKey}?fields=issuelinks,subtasks`,
  );
  const links = (res.fields.issuelinks ?? []).map((l) => (l.inwardIssue ?? l.outwardIssue)?.id).filter((x): x is string => Boolean(x));
  return { links, subtasks: (res.fields.subtasks ?? []).map((s) => s.id) };
}

export interface JiraComment {
  id: string;
  author?: JiraUserRef;
  created: string;
}

export async function getComments(as: Identity, issueId: string): Promise<JiraComment[]> {
  const res = await call<{ comments: JiraComment[] }>(as, route`/rest/api/3/issue/${issueId}/comment?maxResults=100&orderBy=created`);
  return res.comments ?? [];
}

export interface JiraChangelog {
  id: string;
  author?: JiraUserRef;
  created: string;
  items: { field: string; to?: string | null }[];
}

/** Plain text of an ADF document. */
export function adfToText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === 'text') return n.text ?? '';
  return (n.content ?? []).map(adfToText).join(n.type === 'doc' ? '\n' : '');
}

/** The text of every comment on an issue, oldest first, read as the app. */
export async function getCommentBodies(issueIdOrKey: string): Promise<string[]> {
  const res = await call<{ comments?: { body?: unknown }[] }>('app', route`/rest/api/3/issue/${issueIdOrKey}/comment?maxResults=1000&orderBy=created`);
  return (res.comments ?? []).map((c) => adfToText(c.body));
}

export async function getChangelog(as: Identity, issueId: string): Promise<JiraChangelog[]> {
  const res = await call<{ values: JiraChangelog[] }>(as, route`/rest/api/3/issue/${issueId}/changelog?maxResults=100`);
  return res.values ?? [];
}

export function setIssueProperty(issueId: string, key: string, value: unknown): Promise<void> {
  return call<void>('app', route`/rest/api/3/issue/${issueId}/properties/${key}`, { method: 'PUT', body: value });
}

/** Whether the calling user has Jira's global Administer permission. Must run as the user. */
/** Removes an issue property; a property that is already gone is fine. */
export async function deleteIssueProperty(issueId: string, key: string): Promise<void> {
  try {
    await call<void>('app', route`/rest/api/3/issue/${issueId}/properties/${key}`, { method: 'DELETE' });
  } catch (err) {
    if (!(err instanceof JiraError) || err.status !== 404) throw err;
  }
}

export async function callerIsJiraAdmin(): Promise<boolean> {
  const res = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
    'user',
    route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
  );
  return Boolean(res.permissions?.ADMINISTER?.havePermission);
}

/** Pure: whether a set of Jira group names includes a site or Jira administrators group. */
export function isAdminGroupSet(names: string[]): boolean {
  return names.some((n) => {
    const g = n.toLowerCase();
    return g === 'site-admins' || g === 'system-administrators' || g === 'administrators' || g === 'jira-administrators' || g.startsWith('jira-admins-') || g.startsWith('org-admins');
  });
}

/** Admin check as the app (no user consent needed): looks at the account's Jira groups. */
export async function isJiraAdmin(accountId: string): Promise<boolean> {
  const groups = await call<{ name: string }[]>('app', route`/rest/api/3/user/groups?accountId=${accountId}`);
  return isAdminGroupSet((groups ?? []).map((g) => g.name));
}

/**
 * People (not app accounts) who can browse an issue. The endpoint needs a search term; "." matches every
 * account (verified on a site, 17 Nov 2026). Pages through results.
 */
export async function usersWhoCanView(issueKey: string, limit = 5000): Promise<JiraUserRef[]> {
  const out: JiraUserRef[] = [];
  for (let startAt = 0; startAt < limit; startAt += 1000) {
    const page = await call<(JiraUserRef & { active?: boolean })[]>(
      'app',
      // This endpoint ignores issueId (verified 17 Nov 2026); it needs the issue key.
      route`/rest/api/3/user/viewissue/search?query=.&issueKey=${issueKey}&maxResults=1000&startAt=${String(startAt)}`,
    );
    out.push(...page.filter((u) => u.accountType === 'atlassian' && u.active !== false));
    if (page.length < 1000) break;
  }
  return out;
}

/** Users by account ID, 100 per request (the bulk endpoint's page size). */
export async function getUsers(accountIds: string[]): Promise<JiraUserRef[]> {
  const out: JiraUserRef[] = [];
  for (let i = 0; i < accountIds.length; i += 100) {
    const params = new URLSearchParams();
    for (const id of accountIds.slice(i, i + 100)) params.append('accountId', id);
    params.set('maxResults', '100');
    const res = await call<{ values: JiraUserRef[] }>('app', route`/rest/api/3/user/bulk?${params}`);
    out.push(...(res.values ?? []));
  }
  return out;
}

export async function getIssueProperty<T>(issueIdOrKey: string, key: string): Promise<T | null> {
  try {
    const res = await call<{ value: T }>('app', route`/rest/api/3/issue/${issueIdOrKey}/properties/${key}`);
    return res?.value ?? null;
  } catch (err) {
    if (err instanceof JiraError && err.status === 404) return null;
    throw err;
  }
}

/** ADF document helpers for comments the app writes. */
export type AdfNode = Record<string, unknown>;
export const adfText = (text: string, marks?: { type: string }[]): AdfNode => (marks ? { type: 'text', text, marks } : { type: 'text', text });
export const adfMention = (accountId: string): AdfNode => ({ type: 'mention', attrs: { id: accountId } });
export const adfParagraph = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
export const adfDoc = (...content: AdfNode[]) => ({ type: 'doc', version: 1, content });

/**
 * Adds a comment as the app. On a service project the comment is an internal note (the
 * `sd.public.comment` property); on other projects the property is ignored.
 */
export async function addComment(issueIdOrKey: string, body: ReturnType<typeof adfDoc>, internal = true): Promise<string> {
  const res = await call<{ id: string }>('app', route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
    method: 'POST',
    body: internal ? { body, properties: [{ key: 'sd.public.comment', value: { internal: true } }] } : { body },
  });
  return res.id;
}

// ---------- demo scenario (F10) ----------

export interface JiraProject {
  id: string;
  key: string;
  name: string;
  projectTypeKey: string;
}

export async function listProjects(as: Identity): Promise<JiraProject[]> {
  const res = await call<{ values: JiraProject[] }>(as, route`/rest/api/3/project/search?maxResults=50&orderBy=name`);
  return res.values ?? [];
}

export interface JiraIssueType {
  id: string;
  name: string;
  subtask: boolean;
  hierarchyLevel?: number;
}

export async function projectIssueTypes(projectKey: string): Promise<JiraIssueType[]> {
  const res = await call<{ issueTypes?: JiraIssueType[]; values?: JiraIssueType[] }>(
    'app',
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`,
  );
  return res.issueTypes ?? res.values ?? [];
}

export interface NewIssue {
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description?: string;
  /** A ready-made description document; wins over `description`. */
  descriptionAdf?: ReturnType<typeof adfDoc>;
  labels?: string[];
  priority?: string;
  parentKey?: string;
  /** Who creates it: the app (default) or the calling user, which checks they may create issues there. */
  as?: Identity;
}

/** The lead of a project, or null. */
export async function projectLead(projectKey: string): Promise<string | null> {
  const res = await call<{ lead?: { accountId?: string } }>('app', route`/rest/api/3/project/${projectKey}`);
  return res.lead?.accountId ?? null;
}

function descriptionDoc(text: string) {
  return adfDoc(adfParagraph(adfText(text)));
}

/** Creates an issue as the app. Optional fields the project's screen does not allow are dropped and retried. */
export async function createIssue(n: NewIssue): Promise<{ id: string; key: string }> {
  const fields: Record<string, unknown> = {
    project: { key: n.projectKey },
    issuetype: { id: n.issueTypeId },
    summary: n.summary,
  };
  if (n.descriptionAdf) fields.description = n.descriptionAdf;
  else if (n.description) fields.description = descriptionDoc(n.description);
  if (n.labels?.length) fields.labels = n.labels;
  if (n.priority) fields.priority = { name: n.priority };
  if (n.parentKey) fields.parent = { key: n.parentKey };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await call<{ id: string; key: string }>(n.as ?? 'app', route`/rest/api/3/issue`, { method: 'POST', body: { fields } });
    } catch (err) {
      if (!(err instanceof JiraError) || err.status !== 400) throw err;
      let errors: Record<string, string> = {};
      try {
        errors = (JSON.parse(err.body) as { errors?: Record<string, string> }).errors ?? {};
      } catch {
        throw err;
      }
      const optional = Object.keys(errors).filter((k) => ['priority', 'labels', 'description'].includes(k) && k in fields);
      if (!optional.length) throw err;
      for (const k of optional) delete fields[k];
    }
  }
  throw new Error('createIssue: could not create the issue');
}

export async function linkIssues(inwardKey: string, outwardKey: string, typeName = 'Relates'): Promise<void> {
  await call<void>('app', route`/rest/api/3/issueLink`, {
    method: 'POST',
    body: { type: { name: typeName }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } },
  });
}
