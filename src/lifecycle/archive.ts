// The record outlives the app (F9): a sealed matter's three files (the insider list, the evidence and the summary)
// are attached to a "sealed record" issue in a Jira project the officer chooses, ideally one only compliance can
// see. Uninstalling the app deletes its own storage; Jira keeps this issue and its attachments. Done automatically at
// seal when a project is set in Setup, or by hand from the matter afterwards. The sealed chain is not touched.

import { getMatter, listItems } from '../db/repo';
import { setArchivedAt } from '../db/lifecycle';
import { exportFiles } from '../export/service';
import { addComment, adfDoc, adfParagraph, adfText, attachFiles, type Identity } from '../platform/jira';
import { recordIssue } from './heartbeat';
import { getSettings } from '../setup/settingsLog';

export type ArchiveResult = { ok: true; key: string } | { ok: false; code: string; message: string };

/** Pure: the record issue's description. */
export function archiveBody(x: { codename: string; seal: string; entries: number | null; sealedAt: string | null; rootKey: string | null; demo: boolean }) {
  const when = x.sealedAt ? `${x.sealedAt.slice(0, 16).replace('T', ' ')} UTC` : 'at close';
  return adfDoc(
    adfParagraph(adfText(`The sealed insider list for ${x.codename}, kept in Jira so it outlives the app. Attached: the list (CSV), the evidence (JSON) and a summary (HTML).`)),
    adfParagraph(adfText('Seal: '), adfText(x.seal, [{ type: 'code' }]), adfText(` · ${x.entries ?? '?'} entries · sealed ${when}.`)),
    adfParagraph(
      adfText(
        `To check the evidence file, open it in the Insider Ledger verifier and type the seal${x.rootKey ? ` from the comment on ${x.rootKey}` : ''}. Keep this issue where only compliance can see it: the list names people.`,
      ),
    ),
    ...(x.demo ? [adfParagraph(adfText('Sample incident: simulated people and scripted times. Not a real insider list.', [{ type: 'strong' }]))] : []),
  );
}

export async function archiveSealed(matterId: string, as: Identity, projectInput?: string | null): Promise<ArchiveResult> {
  const m = await getMatter(matterId);
  if (!m || m.status !== 'closed' || !m.seal_hash) return { ok: false, code: 'state', message: 'Only a sealed matter can be kept.' };
  if (m.archive_key && m.archived_at) return { ok: true, key: m.archive_key };
  const project = (projectInput ?? (await getSettings()).archiveProject ?? '').trim();
  if (!m.archive_key && !/^[A-Z][A-Z0-9_]+$/.test(project)) return { ok: false, code: 'no-project', message: 'Choose the project to keep sealed records in.' };
  const files = await exportFiles(matterId);
  if (!files) return { ok: false, code: 'not-found', message: 'No such matter.' };
  // The matter's record issue: the one its daily anchors went to, or a new one now.
  const key = m.archive_key ?? (await recordIssue(m, project, as));
  const items = await listItems(matterId);
  const root = items.find((i) => i.id === m.root_item_id) ?? items[0];
  const isDemo = Boolean(Number(m.is_demo));
  await addComment(key, archiveBody({ codename: m.codename, seal: m.seal_hash, entries: m.entry_count ?? null, sealedAt: m.sealed_at ?? null, rootKey: root?.product === 'jira' ? root.item_key : null, demo: isDemo }));
  await attachFiles(as, key, files.files);
  await setArchivedAt(matterId, new Date().toISOString());
  return { ok: true, key };
}
