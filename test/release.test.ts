import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
// @ts-expect-error: a plain ES module used by the release script
import { releaseManifest } from '../tools/release-manifest.mjs';

const source = readFileSync(resolve(__dirname, '..', 'manifest.yml'), 'utf8');
type Manifest = {
  modules: Record<string, { key: string; events?: string[]; function?: string }[]>;
  permissions: { scopes: string[] };
  app: { id: string; compatibility?: unknown };
};
const build = (variant: string, appId?: string) => parse(releaseManifest(source, variant, appId)) as Manifest;
const keys = (m: Manifest, module: string) => (m.modules[module] ?? []).map((x) => x.key);
const NEW_APP = 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000';

describe('release manifests', () => {
  it('the judges build keeps the whole product and drops the developer endpoints', () => {
    const m = build('codegeist');
    expect(m.modules.webtrigger).toBeUndefined();
    expect(keys(m, 'consumer')).toEqual(['il-jobs-consumer']);
    expect(keys(m, 'function').some((k) => k.startsWith('lab-'))).toBe(false);
    expect(m.modules['confluence:contentBylineItem']).toBeDefined();
    expect(m.app.compatibility).toBeDefined();
    expect(m.app.id).toBe(parse(source).app.id);
  });

  it('the Marketplace build is Jira only, under its own app id', () => {
    const m = build('marketplace', NEW_APP);
    expect(Object.keys(m.modules).some((k) => k.startsWith('confluence:'))).toBe(false);
    expect(keys(m, 'trigger')).not.toContain('on-page-change');
    expect(m.modules.trigger.flatMap((t) => t.events ?? []).some((e) => e.startsWith('avi:confluence:'))).toBe(false);
    expect(m.permissions.scopes.some((s) => s.includes('confluence'))).toBe(false);
    expect(m.app.compatibility).toBeUndefined();
    expect(m.app.id).toBe(NEW_APP);
  });

  it('every function a module points at still exists', () => {
    for (const variant of ['codegeist', 'marketplace']) {
      const m = build(variant, variant === 'marketplace' ? NEW_APP : undefined);
      const functions = new Set(keys(m, 'function'));
      const used = Object.entries(m.modules)
        .filter(([k]) => k !== 'function')
        .flatMap(([, list]) => list.flatMap((x) => [x.function, (x as { resolver?: { function?: string } }).resolver?.function]))
        .filter((f): f is string => Boolean(f));
      for (const f of used) expect(functions.has(f), `${variant}: ${f}`).toBe(true);
    }
  });

  it('refuses an unknown variant or a malformed app id', () => {
    expect(() => releaseManifest(source, 'staging')).toThrow(/Unknown variant/);
    expect(() => releaseManifest(source, 'marketplace', 'not-an-ari')).toThrow(/app id/);
  });
});
