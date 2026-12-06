// The first-open notice. Wording follows workspace/plan/08_ux_and_copy.md section 8 and its rules:
// "flagged as", never a legal conclusion; an in-app record, not a claim about written acknowledgment.
// Each acknowledgment stores the hash of the exact text the person saw.

import { createHash } from 'node:crypto';

export interface NoticeText {
  title: string;
  intro: string;
  duties: string[];
  confirm: string;
  version: string;
}

/**
 * The notice. 'opened' is shown on the work itself; 'listed' on the app page, for someone on the list who has not
 * opened the work (told by a mention, or reminded). Each wording has its own version.
 */
export function noticeFor(codename: string, surface: 'opened' | 'listed' = 'opened'): NoticeText {
  const base = {
    title: `Flagged as inside information · ${codename}`,
    intro:
      surface === 'listed'
        ? 'Compliance has put you on the insider list for work flagged as inside information. Until you are told otherwise:'
        : 'You have opened work that compliance has flagged as inside information. Until you are told otherwise:',
    duties: [
      "do not buy or sell the company's shares or related instruments, and do not recommend that anyone else does;",
      'do not share this information with anyone who is not already working on it;',
      'if you need to bring someone in, do it here, so they are recorded.',
    ],
    confirm:
      'By choosing Acknowledge you confirm that you have read this and understand your legal and regulatory duties and the sanctions that apply to insider dealing and unlawful disclosure of inside information.',
  };
  // The version covers the wording, not the codename, so all matters on the same wording share a version.
  const version = createHash('sha256')
    .update([base.intro, ...base.duties, base.confirm].join('\n'), 'utf8')
    .digest('hex')
    .slice(0, 16);
  return { ...base, version };
}

/** The console's one-line version of the limitation line; exports and agent answers keep the full one. */
export const LIMITATION_SHORT = 'Built from activity in Jira, Confluence and agent check-ins. It cannot see email, chat or other apps, so review it before relying on it.';

export const LIMITATION_LINE =
  'This list is built from activity in Jira and Confluence and from tools that check in with Insider Ledger. It cannot see email, chat, exports or other apps. Review it before relying on it.';
