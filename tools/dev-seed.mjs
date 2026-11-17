#!/usr/bin/env node
// Development seed (P1-11): creates the test scenario on a development site through REST.
// Idempotent: finds existing projects, issues and pages by name and reuses them.
// Needs FORGE_EMAIL and FORGE_API_TOKEN (a site admin) and SITE, e.g. SITE=your-site.atlassian.net.
// Usage: node tools/dev-seed.mjs   (reads .env in the current directory if present)
// The judge-facing seed button (P4-06) is a separate, in-app version of this.

import { readFileSync, existsSync } from 'node:fs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { FORGE_EMAIL, FORGE_API_TOKEN } = process.env;
const SITE = process.env.SITE;
if (!FORGE_EMAIL || !FORGE_API_TOKEN || !SITE) {
  console.error('Set FORGE_EMAIL, FORGE_API_TOKEN and SITE (for example your-site.atlassian.net) in .env.');
  process.exit(1);
}
const AUTH = 'Basic ' + Buffer.from(`${FORGE_EMAIL}:${FORGE_API_TOKEN}`).toString('base64');

async function api(method, path, body) {
  const res = await fetch(`https://${SITE}${path}`, {
    method,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const me = await api('GET', '/rest/api/3/myself');

async function project(key, name, typeKey, template) {
  try {
    return await api('GET', `/rest/api/3/project/${key}`);
  } catch {
    await api('POST', '/rest/api/3/project', {
      key, name, projectTypeKey: typeKey, projectTemplateKey: template, leadAccountId: me.accountId, assigneeType: 'UNASSIGNED',
    });
    console.log(`created project ${key}`);
    return api('GET', `/rest/api/3/project/${key}`);
  }
}

async function issueTypeId(projectKey, name) {
  const meta = await api('GET', `/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const list = meta.issueTypes ?? meta.values ?? [];
  const t = list.find((x) => x.name === name);
  if (!t) throw new Error(`no issue type ${name} in ${projectKey}`);
  return t.id;
}

async function issue(projectKey, typeName, summary, extra = {}) {
  const jql = `project = ${projectKey} AND summary ~ "\\"${summary.replace(/"/g, '')}\\""`;
  const found = await api('POST', '/rest/api/3/search/jql', { jql, fields: ['summary'], maxResults: 5 });
  const hit = (found.issues ?? []).find((i) => i.fields.summary === summary);
  if (hit) return hit.key;
  const created = await api('POST', '/rest/api/3/issue', {
    fields: { project: { key: projectKey }, issuetype: { id: await issueTypeId(projectKey, typeName) }, summary, ...extra },
  });
  console.log(`created ${created.key}: ${summary}`);
  return created.key;
}

await project('INC', 'Incident Response', 'service_desk', 'com.atlassian.servicedesk:itil-v2-service-desk-project');
await project('ENG', 'Engineering', 'software', 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic');

const incident = await issue('INC', 'Incident', 'SEV-1: credential stuffing on the payments API', {
  priority: { name: 'Highest' },
  labels: ['security'],
  reporter: { id: me.accountId },
  description: {
    type: 'doc', version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Test incident. Unusual login volume against the payments API.' }] }],
  },
});
const task = await issue('ENG', 'Task', 'Tighten rate limits on the payments gateway');
const bug = await issue('ENG', 'Bug', 'Dashboard date picker shows the wrong month');

const links = await api('GET', `/rest/api/3/issue/${incident}?fields=issuelinks`);
const linked = (links.fields.issuelinks ?? []).some((l) => (l.outwardIssue ?? l.inwardIssue)?.key === task);
if (!linked) {
  await api('POST', '/rest/api/3/issueLink', { type: { name: 'Relates' }, inwardIssue: { key: incident }, outwardIssue: { key: task } });
  console.log(`linked ${incident} <-> ${task}`);
}

const spaces = await api('GET', '/wiki/api/v2/spaces?limit=50');
const space = (spaces.results ?? []).find((s) => s.type !== 'personal');
if (space) {
  const title = 'Customer notice draft (test)';
  const pages = await api('GET', `/wiki/api/v2/spaces/${space.id}/pages?title=${encodeURIComponent(title)}`);
  if (!(pages.results ?? []).length) {
    await api('POST', '/wiki/api/v2/pages', {
      spaceId: space.id, status: 'current', title,
      body: { representation: 'storage', value: `<p>Draft customer notice for incident ${incident}. Test page.</p>` },
    });
    console.log(`created page "${title}" in ${space.key}`);
  }
}

console.log(JSON.stringify({ incident, task, ordinaryBug: bug, confluenceSpace: space?.key ?? null }));
