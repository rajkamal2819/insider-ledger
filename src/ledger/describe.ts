// One plain sentence per ledger entry, for the console's Record tab. Pure, so it is tested without Forge.
// Wording follows workspace/plan/08_ux_and_copy.md: "opened", "had access", "brought in"; never "knew".

import type { Entry, JsonObject } from './types';
import { attestationLine } from '../lifecycle/channels';

const s = (p: JsonObject, k: string): string | null => (typeof p[k] === 'string' && p[k] !== '' ? (p[k] as string) : null);
const n = (p: JsonObject, k: string): number | null => (typeof p[k] === 'number' ? (p[k] as number) : null);

const VIA: Record<string, string> = {
  mention: 'with a mention in the description',
  'comment-mention': 'with a mention in a comment',
  assign: 'by assigning work',
};

const HISTORY: Record<string, string> = {
  reporter: 'reported it before the flag',
  assignee: 'was assigned before the flag',
  commenter: 'commented before the flag',
  editor: 'edited it before the flag',
  author: 'wrote the page before the flag',
  history: 'appears in its history before the flag',
};

export interface Names {
  person: (accountId: string | null) => string;
  item: (itemId: string | null, payload: JsonObject) => string;
}

/** The console calls the viewer "You"; this keeps the sentence grammatical. */
function youGrammar(text: string): string {
  return text
    .replace(/^You was /, 'You were ')
    .replace(/^You's /, 'Your ')
    .replace(/ You's /g, ' your ')
    .replace(/(?<=\S )You\b/g, 'you');
}

export function describeEntry(e: Entry, names: Names): string {
  return youGrammar(sentence(e, names));
}

function sentence(e: Entry, names: Names): string {
  const p = e.payload;
  const who = names.person(e.subject);
  const by = names.person(e.actor);
  const item = names.item(e.item_id, p);
  switch (e.type) {
    case 'MATTER_OPENED': {
      const opened = `${by} opened the matter as ${s(p, 'codename') ?? 'a codename'}.`;
      const idAt = s(p, 'identified_at');
      return s(p, 'identified_basis') === 'declared' && idAt
        ? `${opened} Identified earlier, at ${idAt.slice(0, 16).replace('T', ' ')} UTC: "${s(p, 'identified_note') ?? ''}"`
        : opened;
    }
    case 'ITEM_FLAGGED':
      return `${by} flagged ${item}.`;
    case 'ITEM_INHERITED': {
      const via = s(p, 'via');
      const from = s(p, 'from_item');
      const how = via === 'link' ? 'was linked to' : via === 'subtask' ? 'is a sub-task of' : via === 'clone' ? 'is a clone of' : via === 'page-link' ? 'links to' : 'joined from';
      return `${item} joined: it ${how} ${from ?? 'a flagged item'}.`;
    }
    case 'ITEM_REMOVED': {
      const why = s(p, 'reason');
      return why ? `${by} took ${item} out of the matter as a correction: "${why}"` : `${item} was removed from the matter.`;
    }
    case 'ITEM_RELEASED':
      return `${item} was released: notices stopped.`;
    case 'ACCESS_BACKFILLED':
      return `${who} ${HISTORY[s(p, 'basis') ?? 'history'] ?? HISTORY.history} (${item}).`;
    case 'ACCESS_FIRST': {
      const basis = s(p, 'basis');
      if (basis === 'flagged') return `${who} had access as the person who flagged it.`;
      if (basis === 'told') return `${who} had access from when they were told.`;
      return `${who} opened ${item} for the first time.`;
    }
    case 'INTRODUCED': {
      const via = s(p, 'via') ?? '';
      if (via === 'manual') return `${by} added ${who}: told outside Jira.`;
      if (via === 'outside') {
        const firm = s(p, 'firm');
        return `${by} told ${who}${firm ? ` (${firm})` : ''}, outside Atlassian.`;
      }
      if (via === 'automation') return `${who} was mentioned or assigned by an automation.`;
      return `${by} brought in ${who} ${VIA[via] ?? `(${via})`}.`;
    }
    case 'REASON_GIVEN': {
      const recordedBy = s(p, 'recorded_by');
      if (recordedBy && recordedBy !== e.actor) return `${names.person(recordedBy)} recorded why ${by} told ${who}: "${s(p, 'text') ?? ''}"`;
      return `${by} gave a reason for ${who}: "${s(p, 'text') ?? ''}"`;
    }
    case 'ACKNOWLEDGED':
      if (s(p, 'surface') === 'recorded-by-officer') return `${by} recorded that ${who} acknowledged in writing.`;
      return `${who} acknowledged the notice.`;
    case 'AGENT_CHECKIN':
      return `An agent checked in for ${who} on ${s(p, 'item') ?? item}. Not counted as access.`;
    case 'UNEXPLAINED_FLAGGED':
      return `${by} kept the question about ${who} open for review.`;
    case 'UNEXPLAINED_RESOLVED':
      return `${by} explained why ${who} needed it: ${(s(p, 'outcome') ?? '').replace(/^explained:\s*/, '')}`;
    case 'EXPOSURE_SNAPSHOT':
      return `Exposure measured: ${n(p, 'could_open') ?? '?'} could open it, ${n(p, 'unrecorded') ?? '?'} of them with no record.`;
    case 'RESTRICT_RECOMMENDED': {
      const task = s(p, 'task_key');
      const people = n(p, 'people');
      return task
        ? `${by} asked for access to be reviewed: ${people ?? 'some'} ${people === 1 ? 'person' : 'people'} with no record, in task ${task}.`
        : `Restriction recommended.`;
    }
    case 'ITEM_RESTRICTED':
      return `${item} was restricted.`;
    case 'ACCESS_GRANTED':
      return `${who} was given access.`;
    case 'RESTRICTION_REMOVED':
      return `Restriction removed from ${item}.`;
    case 'MATTER_DISCLOSED': {
      const ref = s(p, 'reference');
      return `${by} recorded the announcement${ref ? ` (${ref})` : ''}.`;
    }
    case 'MATTER_STOOD_DOWN':
      return `${by} closed the matter without an announcement: "${s(p, 'reason') ?? ''}"`;
    case 'ACCESS_CEASED':
      return `Access ended for ${who}${s(p, 'basis') === 'permission-removed' ? ' (lost access, detected)' : ''}.`;
    case 'SEALED':
      return `Sealed: ${n(p, 'entry_count') ?? e.seq} entries and ${n(p, 'evidence_count') ?? 0} evidence rows.`;
    case 'AMENDMENT': {
      const kind = s(p, 'kind');
      const why = s(p, 'reason');
      if (kind === 'person-removed') return `${by} took ${who} off the list as a correction: "${why ?? ''}"`;
      if (kind === 'identified-at') {
        const t = (x: string | null) => (x ? `${x.slice(0, 16).replace('T', ' ')} UTC` : '?');
        return `${by} changed when it was identified to ${t(s(p, 'to'))} (was ${t(s(p, 'from'))}): "${why ?? ''}"`;
      }
      if (kind === 'settings') return `${by} changed the settings: ${s(p, 'summary') ?? 'see the entry'}.`;
      return `${by} made a correction.`;
    }
    case 'NOTE':
      return `Note.`;
    case 'REMINDER_SENT':
      return `${by} reminded ${who} to acknowledge the notice (an email from Jira about ${s(p, 'issue') ?? 'the work'}).`;
    case 'ATTESTED': {
      const note = s(p, 'note');
      return `${by} signed off the channels the app cannot see: ${attestationLine(e)}.${note ? ` Note: "${note}"` : ''}`;
    }
    case 'SETTING_CHANGED': {
      const change = s(p, 'change');
      if (change === 'first-officer') return `${who} became the first compliance officer: a Jira administrator who opened the app first.`;
      if (change === 'officer-added') return `${by} made ${who} a compliance officer.`;
      if (change === 'officer-removed') return `${by} removed ${who} as a compliance officer.`;
      if (change === 'company') return `${by} set the company details for exports to "${s(p, 'name') ?? ''}".`;
      if (change === 'page-links') return `${by} turned ${p.on === true ? 'on' : 'off'} pages joining a matter by linking to its issue.`;
      if (change === 'archive-project') return s(p, 'project') ? `${by} chose ${s(p, 'project')} as the project that keeps sealed records.` : `${by} stopped keeping sealed records in Jira automatically.`;
      return `${by} changed a setting.`;
    }
    case 'DRAFT_SIGNED':
      return `${by} signed a draft.`;
    default:
      return e.type;
  }
}
