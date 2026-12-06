// The record outlives the app (F9): a sealed matter's three files (the insider list, the evidence and the summary)
// are attached to a "sealed record" issue in a Jira project the officer chooses, ideally one only compliance can
// see. Uninstalling the app deletes its own storage; Jira keeps this issue and its attachments. Done automatically at
// seal when a project is set in Setup, or by hand from the matter afterwards. The sealed chain is not touched.

import { getMatter, listItems } from '../db/repo';
import { setArchiveKey } from '../db/lifecycle';
import { exportFiles } from '../export/service';
import { adfDoc, adfParagraph, adfText, attachFiles, createIssue, projectIssueTypes, type Identity } from '../platform/jira';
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
    ...(x.demo ? [adfParagraph(adfText('Demo scenario: simulated people and scenario times. Not a real insider list.', [{ type: 'strong' }]))] : []),
  );
}

export async function archiveSealed(matterId: string, as: Identity, projectInput?: string | null): Promise<ArchiveResult> {
  const m = await getMatter(matterId);
  if (!m || m.status !== 'closed' || !m.seal_hash) return { ok: false, code: 'state', message: 'Only a sealed matter can be kept.' };
  if (m.archive_key) return { ok: true, key: m.archive_key };
  const project = (projectInput ?? (await getSettings()).archiveProject ?? '').trim();
  if (!/^[A-Z][A-Z0-9_]+$/.test(project)) return { ok: false, code: 'no-project', message: 'Choose the project to keep sealed records in.' };
  const types = await projectIssueTypes(project);
  const std = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const type = std.find((t) => t.name.toLowerCase() === 'task') ?? std[0];
  if (!type) return { ok: false, code: 'invalid', message: 'That project has no issue type for a record.' };
  const files = await exportFiles(matterId);
  if (!files) return { ok: false, code: 'not-found', message: 'No such matter.' };
  const items = await listItems(matterId);
  const root = items.find((i) => i.id === m.root_item_id) ?? items[0];
  const isDemo = Boolean(Number(m.is_demo));
  const created = await createIssue({
    as,
    projectKey: project,
    issueTypeId: type.id,
    summary: `Insider Ledger · ${m.codename}: sealed record${isDemo ? ' (demo)' : ''}`,
    descriptionAdf: archiveBody({ codename: m.codename, seal: m.seal_hash, entries: m.entry_count ?? null, sealedAt: m.sealed_at ?? null, rootKey: root?.product === 'jira' ? root.item_key : null, demo: isDemo }),
  });
  await attachFiles(as, created.key, files.files);
  await setArchiveKey(matterId, created.key);
  return { ok: true, key: created.key };
}
