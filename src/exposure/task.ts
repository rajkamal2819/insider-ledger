// Turns an exposure gap into work for whoever runs the project (F7). The officer picks a project; the app creates a
// task there as the officer, listing who can open the matter's issues without being on the list. The names are plain
// text, not mentions, so nobody on it is alerted; the root project's lead is mentioned so Jira tells them. The
// task names the codename and issue keys only, never a summary. The record notes that it was raised.

import { getMatter } from '../db/repo';
import { record } from '../ledger/service';
import { adfDoc, adfMention, adfParagraph, adfText, createIssue, projectIssueTypes, projectLead, type AdfNode } from '../platform/jira';
import { measureExposure } from './measure';
import { errText } from '../util/log';

export const projectOf = (issueKey: string) => issueKey.replace(/-\d+$/, '');

export function taskSummary(codename: string, rootKey: string): string {
  return `Insider Ledger · ${codename}: review who can open ${rootKey}`;
}

/** Pure: the task's description. */
export function taskBody(x: { codename: string; keys: string[]; names: string[]; leadId: string | null; rootProject: string }) {
  const list: AdfNode = {
    type: 'bulletList',
    content: x.names.map((n) => ({ type: 'listItem', content: [adfParagraph(adfText(n))] })),
  };
  const lead = x.leadId
    ? adfParagraph(adfText(`Project lead for ${x.rootProject}: `), adfMention(x.leadId), adfText('.'))
    : adfParagraph(adfText(`For whoever administers ${x.rootProject}.`));
  return adfDoc(
    adfParagraph(
      adfText(
        `Compliance keeps an insider list for ${x.codename}. These ${x.names.length} people can open ${x.keys.join(', ')} through a project role, group or permission, and are not on that list.`,
      ),
    ),
    list,
    adfParagraph(
      adfText(
        'If they do not need the work, remove the access that gives it to them, or put the issues under an issue security level that only the people on the list can see. If they do need it, tell compliance so they can be added to the list.',
      ),
    ),
    lead,
    adfParagraph(adfText('Raised from Insider Ledger. This task does not say what the matter is about; please keep it that way.', [{ type: 'em' }])),
  );
}

export type TaskResult = { ok: true; key: string; people: number } | { ok: false; code: string; message: string };

export async function raiseExposureTask(officer: string, matterId: string, projectKey: string): Promise<TaskResult> {
  const matter = await getMatter(matterId);
  if (!matter || matter.status !== 'open') return { ok: false, code: 'state', message: 'Only an open matter can raise a task.' };
  if (!/^[A-Z][A-Z0-9_]+$/.test(projectKey)) return { ok: false, code: 'invalid', message: 'Choose the project to create the task in.' };
  const exp = await measureExposure(matterId, officer);
  if (!exp.unrecorded.length) {
    return {
      ok: false,
      code: 'nothing',
      message: exp.simulated?.unrecorded ? 'Everyone with no record here is simulated, so there is nothing to ask a Jira admin.' : 'Everyone who can open this work is on the list.',
    };
  }
  const rootKey = exp.itemKeys[0];
  const rootProject = projectOf(rootKey);
  let leadId: string | null = null;
  try {
    leadId = await projectLead(rootProject);
  } catch (err) {
    console.warn('task: project lead', errText(err));
  }
  const types = await projectIssueTypes(projectKey);
  const std = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const type = std.find((t) => t.name.toLowerCase() === 'task') ?? std[0];
  if (!type) return { ok: false, code: 'invalid', message: 'That project has no issue type for a task.' };
  const names = exp.unrecorded.map((u) => u.name).sort((a, b) => a.localeCompare(b));
  const created = await createIssue({
    as: 'user',
    projectKey,
    issueTypeId: type.id,
    summary: taskSummary(matter.codename, rootKey),
    descriptionAdf: taskBody({ codename: matter.codename, keys: exp.itemKeys, names, leadId, rootProject }),
  });
  await record(matterId, {
    type: 'RESTRICT_RECOMMENDED',
    time_basis: 'action',
    actor: officer,
    payload: { task_key: created.key, project: projectKey, people: names.length, items: exp.itemKeys.length },
    source: 'user-action',
  });
  return { ok: true, key: created.key, people: names.length };
}
