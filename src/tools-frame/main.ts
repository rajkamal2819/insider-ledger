// The console's Frame: file downloads (UI Kit cannot start a download; a Custom UI frame can) and the verifier.
// The UI Kit page tells the frame which matter is open through the bridge's events API.

import { events, invoke, view } from '@forge/bridge';
import type { EvidenceFile } from '../verifier/core';
import { el, mountVerifier } from './verifyUi';

interface Ctx {
  matterId: string;
  codename: string;
  sealed: boolean;
  status: string;
}

interface ExportResponse {
  ok: boolean;
  sealed?: boolean;
  asOf?: string;
  entries?: number;
  files?: { name: string; type: string; content: string }[];
  message?: string;
}

// Follow Jira's own light or dark theme (sets data-color-mode on <html>), not the operating system's.
view.theme.enable().catch(() => undefined);

let ctx: Ctx | null = null;
const app = document.getElementById('app') as HTMLElement;
const head = el('div', { class: 'muted' }, 'Waiting for the console…');
const downloads = el('div', { class: 'downloads' });
const prepare = el('button', { class: 'primary', type: 'button' }, 'Prepare the three files');
const status = el('div', { class: 'muted small' });

function download(name: string, type: string, content: string): HTMLElement {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = el('a', { href: url, download: name, class: 'file' }, name);
  const size = el('span', { class: 'muted small' }, ` ${Math.max(1, Math.round(content.length / 1024))} KB`);
  return el('div', { class: 'file-row' }, a, size);
}

async function exportNow(asOf?: string): Promise<ExportResponse | null> {
  if (!ctx) return null;
  return (await invoke('exportMatter', { matterId: ctx.matterId, ...(asOf ? { asOf } : {}) })) as ExportResponse;
}

// The list as the record stood at a past time (UTC): what it said then, provably part of the full record.
const asOfInput = el('input', { type: 'datetime-local', class: 'asof', 'aria-label': 'As the record stood at, in UTC' }) as HTMLInputElement;
const asOfButton = el('button', { type: 'button' }, 'Prepare the list as it stood then');
asOfButton.addEventListener('click', async () => {
  if (!ctx) return;
  const v = asOfInput.value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
    status.textContent = 'Choose a date and time (UTC) first.';
    return;
  }
  status.textContent = 'Preparing…';
  downloads.replaceChildren();
  try {
    const r = await exportNow(`${v.slice(0, 16)}:00.000Z`);
    if (!r?.ok || !r.files) {
      status.textContent = r?.message ?? 'Could not prepare the files.';
      return;
    }
    for (const f of r.files) downloads.append(download(f.name, f.type, f.content));
    status.textContent = `The list as the record stood at ${v.replace('T', ' ')} UTC: the first ${r.entries ?? 0} entries. Its header gives the last entry's hash, so anyone can check it against the full evidence file.`;
  } catch {
    status.textContent = 'Could not prepare the files. Try again.';
  }
});

prepare.addEventListener('click', async () => {
  if (!ctx) return;
  status.textContent = 'Preparing…';
  downloads.replaceChildren();
  try {
    const r = await exportNow();
    if (!r?.ok || !r.files) {
      status.textContent = r?.message ?? 'Could not prepare the files.';
      return;
    }
    for (const f of r.files) downloads.append(download(f.name, f.type, f.content));
    status.textContent = r.sealed
      ? 'Click each file to save it. Store them in your records system: uninstalling the app deletes its data.'
      : 'This matter is not sealed yet, so these files are a working copy. Close the matter to seal the record.';
  } catch {
    status.textContent = 'Could not prepare the files. Try again.';
  }
});

app.append(
  el('h3', {}, 'Export'),
  head,
  el('p', { class: 'muted' }, 'Insider list (CSV, template columns) · Evidence (JSON, the whole record) · Summary (a page to print or file).'),
  el('div', { class: 'row buttons' }, prepare),
  el('div', { class: 'row asof-row' }, el('span', { class: 'muted small' }, 'Or the list as it stood at (UTC)'), asOfInput, asOfButton),
  status,
  downloads,
);

const verifierRoot = el('div', { class: 'verifier' });
app.append(verifierRoot);
mountVerifier(verifierRoot, {
  loadCurrent: async () => {
    const r = await exportNow();
    const ev = r?.files?.find((f) => f.name.endsWith('-evidence.json'));
    if (!ev) return null;
    const file = JSON.parse(ev.content) as EvidenceFile;
    // The seal is not prefilled from the file: check 2 is only meaningful with the copy kept in Jira.
    return { file, seal: null };
  },
});

events.on('IL_TOOLS_CONTEXT', (c: Ctx) => {
  ctx = c;
  head.textContent = `${c.codename} · ${c.sealed ? 'sealed' : c.status}`;
  downloads.replaceChildren();
  status.textContent = '';
});
// Ask the console for the matter; it answers with IL_TOOLS_CONTEXT.
void events.emit('IL_TOOLS_READY', {});
