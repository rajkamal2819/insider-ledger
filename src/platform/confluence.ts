// Thin wrapper over Confluence REST v2 calls.

import api, { route } from '@forge/api';
import { withRetry } from './retry';
import type { Identity } from './jira';

export class ConfluenceError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Confluence ${status}: ${body.slice(0, 300)}`);
  }
}

async function call<T>(as: Identity, r: ReturnType<typeof route>, init?: { method?: string; body?: unknown }): Promise<T> {
  const client = as === 'user' ? api.asUser() : api.asApp();
  const res = await withRetry(() =>
    client.requestConfluence(r, {
      method: init?.method ?? 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!res.ok) throw new ConfluenceError(res.status, text);
  return (text ? JSON.parse(text) : undefined) as T;
}

export interface ConfluencePage {
  id: string;
  title: string;
  spaceId: string;
  authorId?: string;
  createdAt?: string;
  body?: { storage?: { value?: string } };
}

export function getPage(as: Identity, id: string, withBody = false): Promise<ConfluencePage> {
  return withBody
    ? call<ConfluencePage>(as, route`/wiki/api/v2/pages/${id}?body-format=storage`)
    : call<ConfluencePage>(as, route`/wiki/api/v2/pages/${id}`);
}

export interface PageVersion {
  number: number;
  authorId?: string;
  createdAt: string;
}

export async function getPageVersions(id: string): Promise<PageVersion[]> {
  const res = await call<{ results: PageVersion[] }>('app', route`/wiki/api/v2/pages/${id}/versions?limit=50`);
  return res.results ?? [];
}

/** Creates the property; if it already exists the page keeps its earlier value (it holds only an opaque matter ID). */
export async function setPageProperty(pageId: string, key: string, value: unknown): Promise<void> {
  try {
    await call('app', route`/wiki/api/v2/pages/${pageId}/properties`, { method: 'POST', body: { key, value } });
  } catch (err) {
    if (err instanceof ConfluenceError && err.status === 409) return;
    throw err;
  }
}

/** Pure: Jira issue keys a Confluence page body links to (smart links, plain links and Jira macros). */
export function linkedIssueKeys(storage: string): string[] {
  const keys = new Set<string>();
  for (const m of storage.matchAll(/\/browse\/([A-Z][A-Z0-9_]+-\d+)/g)) keys.add(m[1]);
  for (const m of storage.matchAll(/<ac:parameter ac:name="key">([A-Z][A-Z0-9_]+-\d+)<\/ac:parameter>/g)) keys.add(m[1]);
  return [...keys];
}

/** Pure: a Confluence page ID from a URL or a bare number. */
export function pageIdFrom(input: string): string | null {
  const s = input.trim();
  const fromUrl = s.match(/\/pages\/(\d+)/) ?? s.match(/[?&]pageId=(\d+)/);
  if (fromUrl) return fromUrl[1];
  return /^\d+$/.test(s) ? s : null;
}

export async function getPageProperty<T>(pageId: string, key: string): Promise<T | null> {
  const res = await call<{ results: { key: string; value: T }[] }>('app', route`/wiki/api/v2/pages/${pageId}/properties?key=${key}`);
  return res.results?.[0]?.value ?? null;
}

/** Replaces a page property's value (used for the seal, which must overwrite the earlier "flagged" value). */
export async function putPageProperty(pageId: string, key: string, value: unknown): Promise<void> {
  const res = await call<{ results: { id: string; version: { number: number } }[] }>('app', route`/wiki/api/v2/pages/${pageId}/properties?key=${key}`);
  const existing = res.results?.[0];
  if (!existing) {
    await call('app', route`/wiki/api/v2/pages/${pageId}/properties`, { method: 'POST', body: { key, value } });
    return;
  }
  await call('app', route`/wiki/api/v2/pages/${pageId}/properties/${existing.id}`, {
    method: 'PUT',
    body: { key, value, version: { number: existing.version.number + 1 } },
  });
}

export async function addFooterComment(pageId: string, storageHtml: string): Promise<string> {
  const res = await call<{ id: string }>('app', route`/wiki/api/v2/footer-comments`, {
    method: 'POST',
    body: { pageId, body: { representation: 'storage', value: storageHtml } },
  });
  return res.id;
}

/** Whether Confluence is installed on the site and reachable by the app. */
export async function confluenceAvailable(): Promise<boolean> {
  try {
    // Pages, not spaces: the app has read:page:confluence and no space scope.
    await call('app', route`/wiki/api/v2/pages?limit=1`);
    return true;
  } catch {
    return false;
  }
}
