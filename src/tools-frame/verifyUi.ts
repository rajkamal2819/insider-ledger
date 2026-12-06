// The verifier screen, shared by the console's Frame and the offline tools/verify.html. Plain DOM, no
// framework, no inline styles (the Frame's content security policy forbids them), no network calls.

import { tamperEdit, tamperRecompute, tamperTarget, verifyFile, type EvidenceFile, type Sha256, type VerifyReport } from '../verifier/core';

export const webSha256: Sha256 = async (text) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c !== null) e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
}

function check(label: string, state: 'pass' | 'fail' | 'skip', detail: string): HTMLElement {
  const badge = state === 'pass' ? 'Passed' : state === 'fail' ? 'Failed' : 'Not run';
  return el('div', { class: `check ${state}` }, el('span', { class: 'badge' }, badge), el('div', {}, el('strong', {}, label), el('div', { class: 'muted' }, detail)));
}

export function renderReport(r: VerifyReport, title: string): HTMLElement {
  const box = el('div', { class: `report ${r.ok ? 'ok' : r.chain.ok && r.seal.matches === null ? 'partial' : 'bad'}` });
  box.append(el('div', { class: 'report-title' }, title), el('div', { class: 'summary' }, r.summary));
  box.append(
    check(
      'Check 1 · The chain is internally consistent',
      r.chain.ok ? 'pass' : 'fail',
      r.chain.ok ? `${r.chain.count} entries; every hash follows from the one before it.` : `${r.chain.problem ?? ''}${r.chain.firstBadSeq ? ` (entry ${r.chain.firstBadSeq})` : ''}`,
    ),
    check(
      'Check 2 · The last hash matches the seal kept outside the app',
      r.seal.matches === null ? 'skip' : r.seal.matches ? 'pass' : 'fail',
      r.seal.matches === null
        ? 'Type or paste the seal from the Jira comment, the issue, or the notification email.'
        : r.seal.matches
          ? 'The record ends exactly where it was sealed.'
          : `The chain ends at ${r.chain.head?.slice(0, 16) ?? '—'}…, which is not the seal.`,
    ),
    check(
      'Check 3 · The evidence rows match the sealed digest',
      !r.evidence.checked ? 'skip' : r.evidence.ok ? 'pass' : 'fail',
      !r.evidence.checked ? 'The record is not sealed yet.' : r.evidence.ok ? `${r.evidence.covered} evidence rows hash to the digest in the seal.` : 'The evidence rows have been changed since sealing.',
    ),
  );
  box.append(
    el('p', { class: 'muted small' }, 'Check 1 alone is not enough: someone who edits a row and recomputes every later hash produces a consistent chain. Check 2 catches that, because the seal was copied outside the app when the matter closed.'),
  );
  return box;
}

export interface VerifierOptions {
  /** Loads the current matter's evidence file (console only). */
  loadCurrent?: () => Promise<{ file: EvidenceFile; seal: string | null } | null>;
}

/** Mounts the "verify a file" and "tamper test" sections. */
export function mountVerifier(root: HTMLElement, opts: VerifierOptions = {}): { setFile: (f: EvidenceFile, name: string) => void } {
  let file: EvidenceFile | null = null;
  let fileName = '';

  const fileInput = el('input', { type: 'file', accept: '.json,application/json', id: 'il-file' });
  const sealInput = el('input', { type: 'text', id: 'il-seal', placeholder: 'Seal: 64 hexadecimal characters', spellcheck: 'false', autocomplete: 'off' });
  const loaded = el('div', { class: 'muted' }, 'No file loaded.');
  const out = el('div', { class: 'out' });
  const verifyBtn = el('button', { class: 'primary', type: 'button' }, 'Verify');
  const t1 = el('button', { type: 'button' }, 'Tamper test 1: edit one value');
  const t2 = el('button', { type: 'button' }, 'Tamper test 2: edit and recompute every hash');

  const setFile = (f: EvidenceFile, name: string) => {
    file = f;
    fileName = name;
    loaded.textContent = `Loaded ${name}: ${f.matter?.codename ?? '?'} · ${f.entries?.length ?? 0} entries${f.matter?.is_demo ? ' · sample incident' : ''}.`;
    out.replaceChildren();
  };

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      setFile(JSON.parse(await f.text()) as EvidenceFile, f.name);
    } catch {
      file = null;
      loaded.textContent = 'That file is not valid JSON.';
    }
  });

  const run = async (target: EvidenceFile, title: string) => {
    out.prepend(renderReport(await verifyFile(webSha256, target, sealInput.value.trim() || null), title));
  };

  verifyBtn.addEventListener('click', async () => {
    if (!file) return void (loaded.textContent = 'Choose an evidence file first.');
    await run(file, `Verify ${fileName}`);
  });
  t1.addEventListener('click', async () => {
    if (!file) return void (loaded.textContent = 'Choose an evidence file first.');
    const seq = tamperTarget(file);
    await run(tamperEdit(file, seq), `Tamper test 1 · entry ${seq}'s time moved one minute earlier, nothing else changed`);
  });
  t2.addEventListener('click', async () => {
    if (!file) return void (loaded.textContent = 'Choose an evidence file first.');
    const seq = tamperTarget(file);
    await run(await tamperRecompute(webSha256, file, seq), `Tamper test 2 · entry ${seq}'s time moved, then every later hash recomputed`);
  });

  const loadRow = el('div', { class: 'row' }, el('label', { for: 'il-file' }, 'Evidence file (.json)'), fileInput);
  if (opts.loadCurrent) {
    const cur = el('button', { type: 'button' }, 'Use this matter’s record');
    cur.addEventListener('click', async () => {
      loaded.textContent = 'Loading…';
      const r = await opts.loadCurrent!();
      if (!r) return void (loaded.textContent = 'Could not load the record.');
      setFile(r.file, 'the stored record');
      if (r.seal) sealInput.value = r.seal;
    });
    loadRow.append(cur);
  }

  root.append(
    el('h3', {}, 'Verify an evidence file'),
    el('p', { class: 'muted' }, 'Runs in this browser. Nothing is uploaded.'),
    loadRow,
    loaded,
    el('div', { class: 'row' }, el('label', { for: 'il-seal' }, 'Seal from Jira'), sealInput),
    el('div', { class: 'row buttons' }, verifyBtn),
    el('h3', {}, 'Tamper test'),
    el('p', { class: 'muted' }, 'Both tests change a copy in this browser. The stored record is never touched.'),
    el('div', { class: 'row buttons' }, t1, t2),
    out,
  );
  return { setFile };
}
