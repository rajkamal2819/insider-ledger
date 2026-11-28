// Builds the console's Frame bundle (static/tools/main.js) and the offline verifier (tools/verify.html).
// Run before every deploy: `npm run build:ui`.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

await build({
  entryPoints: ['src/tools-frame/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  outfile: 'static/tools/main.js',
  logLevel: 'warning',
});

await build({
  entryPoints: ['src/map-frame/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  outfile: 'static/map/main.js',
  logLevel: 'warning',
});

const offline = await build({
  entryPoints: ['src/tools-frame/offline.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  write: false,
  logLevel: 'warning',
});
const css = await readFile('static/tools/style.css', 'utf8');
const js = offline.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Insider Ledger · offline verifier</title>
<style>${css}</style>
</head>
<body>
<div id="app">
<h1>Insider Ledger · offline verifier</h1>
<p class="muted">Checks an exported evidence file with no app and no network. Open this file in any browser, choose the evidence file and type the seal from the Jira comment or the notification email.</p>
<p class="muted small">The hash rule: hash(n) = SHA-256(prev_hash + "\\n" + canonical(entry n)); prev_hash(1) = SHA-256("insider-ledger/v1/" + matter_id). Canonical JSON: keys sorted, no whitespace, UTF-8, integers only, null for absent values, ISO 8601 times with milliseconds and Z. The rule is also written inside every evidence file.</p>
</div>
<script>${js}</script>
</body>
</html>
`;
await writeFile('tools/verify.html', html);
console.log('built static/tools/main.js, static/map/main.js and tools/verify.html');
