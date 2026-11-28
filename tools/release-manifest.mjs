// The manifest for a release build. Pure (text in, text out), so it is tested with the unit tests.
//
//   codegeist   — the full product: Jira required, Confluence optional, shared by installation link.
//   marketplace — Jira only. A free Marketplace listing cannot be compatible with several Atlassian apps, and an
//                 app submitted for listing cannot also be shared by link, so this is a separate registration.
//
// Both leave out the developer endpoints (the lab web trigger, its queue and functions). Comments in the source
// manifest are kept where their nodes are kept.
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';

export const VARIANTS = ['codegeist', 'marketplace'];

const DEV_FUNCTIONS = new Set(['lab-s4-fn', 'lab-s4-consumer-fn']);
const DEV_CONSUMERS = new Set(['s4-consumer']);
const CONFLUENCE_MODULES = ['confluence:backgroundScript', 'confluence:contentBylineItem'];
const CONFLUENCE_TRIGGERS = new Set(['on-page-change']);
const CONFLUENCE_FUNCTIONS = new Set(['on-page-change-fn']);

const value = (node) => (isScalar(node) ? node.value : node);
const keyOf = (node) => (isMap(node) ? node.get('key') : undefined);

function keep(seq, test) {
  if (isSeq(seq)) seq.items = seq.items.filter(test);
}

export function releaseManifest(text, variant, appId) {
  if (!VARIANTS.includes(variant)) throw new Error(`Unknown variant "${variant}". Use ${VARIANTS.join(' or ')}.`);
  const doc = parseDocument(text);
  const modules = doc.get('modules');
  if (!isMap(modules)) throw new Error('The manifest has no modules.');

  modules.delete('webtrigger');
  keep(modules.get('consumer'), (c) => !DEV_CONSUMERS.has(keyOf(c)));
  keep(modules.get('function'), (f) => !DEV_FUNCTIONS.has(keyOf(f)));

  if (variant === 'marketplace') {
    for (const m of CONFLUENCE_MODULES) modules.delete(m);
    keep(modules.get('trigger'), (t) => !CONFLUENCE_TRIGGERS.has(keyOf(t)));
    for (const t of modules.get('trigger')?.items ?? []) keep(t.get('events'), (e) => !String(value(e)).startsWith('avi:confluence:'));
    keep(modules.get('function'), (f) => !CONFLUENCE_FUNCTIONS.has(keyOf(f)));
    keep(doc.getIn(['permissions', 'scopes']), (s) => !/confluence/.test(String(value(s))));
    doc.deleteIn(['app', 'compatibility']);
  }
  if (appId) {
    if (!/^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/.test(appId)) throw new Error('The app id must look like ari:cloud:ecosystem::app/<uuid>.');
    doc.setIn(['app', 'id'], appId);
  }
  let out = doc.toString({ lineWidth: 0 });
  // Comments that only describe the Confluence half would mislead in the Jira-only build.
  if (variant === 'marketplace') out = out.replace(/^[ \t]*#.*(Confluence optional|confluence:|Confluence needs|loads only on flagged pages|Jira's issue view).*\n/gm, '');
  return out;
}
