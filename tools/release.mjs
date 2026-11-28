// Makes a release build in dist/<variant>/: the app's code with the manifest for that release
// (tools/release-manifest.mjs). Deploying it is a separate, deliberate step.
//
//   npm run build:ui
//   node tools/release.mjs codegeist                          # the judges' build, same app as development
//   node tools/release.mjs marketplace --app-id <app ari>     # the Jira-only Marketplace registration
//   cd dist/<variant> && forge lint && forge deploy -e production
import { cp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { releaseManifest } from './release-manifest.mjs';

const [variant, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const appId = flag('--app-id');
if (!variant) {
  console.error('Usage: node tools/release.mjs <codegeist|marketplace> [--app-id ari:cloud:ecosystem::app/<uuid>]');
  process.exit(1);
}
if (variant === 'marketplace' && !appId) {
  console.error('The Marketplace build is its own app registration: pass --app-id (from `forge register`).');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');
for (const built of ['static/tools/main.js', 'static/map/main.js']) {
  await stat(join(root, built)).catch(() => {
    console.error(`Missing ${built}: run npm run build:ui first.`);
    process.exit(1);
  });
}

const out = join(root, 'dist', variant);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const item of ['src', 'static', 'package.json', 'package-lock.json', 'tsconfig.json']) {
  await cp(join(root, item), join(out, item), { recursive: true });
}
// The release shares the project's installed packages.
await symlink(join(root, 'node_modules'), join(out, 'node_modules'), 'dir');
const manifest = releaseManifest(await readFile(join(root, 'manifest.yml'), 'utf8'), variant, appId);
await writeFile(join(out, 'manifest.yml'), manifest);
console.log(`dist/${variant} is ready. Next: cd dist/${variant} && forge lint`);
