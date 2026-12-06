// The spread map (F8), drawn in a Custom UI frame because UI Kit has no graph component. The console sends the
// matter's people through the bridge's events API; this frame only draws them. Nothing here calls the backend
// or writes anything. Press Play to watch the matter spread, drag to any moment, click a person to ask the record.

import { events, view } from '@forge/bridge';
import type { Origin } from '../queries/spread';
import { countsAt, layout, lineage, ticks, tickStep, type Layout, type MapData, type MapRow } from './layout';

view.theme.enable().catch(() => undefined);

const COLOUR: Record<Origin, string> = {
  flagged: '#1D7AFC',
  'brought-in': '#22A06B',
  'before-the-flag': '#8F7EE7',
  'self-discovered': '#E56910',
  'notified-only': '#8590A2',
};
const ORIGIN_TEXT: Record<Origin, string> = {
  flagged: 'Flagged it',
  'brought-in': 'Brought in',
  'before-the-flag': 'Before the flag',
  'self-discovered': 'No introduction',
  'notified-only': 'Told, not opened',
};
const VIA: Record<string, string> = {
  mention: 'mention',
  'comment-mention': 'comment mention',
  assign: 'assigned work',
  manual: 'told outside Jira',
  'agent-checkin': 'agent check-in',
  automation: 'automation',
};
const BASIS: Record<string, string> = { reporter: 'reporter', assignee: 'assignee', commenter: 'commenter', editor: 'editor', author: 'page author' };
const SVG = 'http://www.w3.org/2000/svg';

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== '') e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Times are UTC, like the rest of the app, the record and the export.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today = new Date().toISOString().slice(0, 10);
const hm = (t: number) => new Date(t).toISOString().slice(11, 16);
const when = (iso: string | null) => {
  if (!iso) return '';
  const t = new Date(iso).toISOString();
  return t.slice(0, 10) === today ? `${t.slice(11, 16)} UTC` : `${Number(t.slice(8, 10))} ${MONTHS[Number(t.slice(5, 7)) - 1]} ${t.slice(11, 16)} UTC`;
};
const plain = (name: string) => name.replace(/\s*\(simulated\)\s*$/, '');

let data: MapData | null = null;
let L: Layout | null = null;
/** The person whose lineage is lit up, if any. */
let traced: string | null = null;
let cursorT = Infinity;
let playing = 0;

const app = document.getElementById('app') as HTMLElement;
const bar = h('div', 'bar');
const play = h('button', 'play', '▶ Play the spread');
play.type = 'button';
const scrub = h('input', 'scrub');
scrub.type = 'range';
scrub.min = '0';
scrub.max = '1000';
scrub.value = '1000';
scrub.setAttribute('aria-label', 'Move through time');
const readout = h('div', 'readout');
bar.append(play, scrub, readout);
const legend = h('div', 'legend');
const chart = h('div', 'chart');
const tip = h('div', 'tip');
tip.hidden = true;
const trace = h('div', 'trace');
trace.hidden = true;
const foot = h('div', 'foot');
app.append(bar, legend, chart, trace, tip, foot);

function legendItems() {
  legend.replaceChildren();
  const item = (mark: HTMLElement, text: string) => {
    const span = h('span', 'item');
    span.append(mark, document.createTextNode(text));
    legend.append(span);
  };
  for (const o of ['flagged', 'before-the-flag', 'brought-in', 'self-discovered'] as Origin[]) {
    const dot = h('i', 'dot');
    dot.style.background = COLOUR[o];
    item(dot, ORIGIN_TEXT[o]);
  }
  const hollow = h('i', 'dot hollow');
  item(hollow, 'Told, not opened');
  item(h('i', 'glyph ack', '✓'), 'acknowledged');
  item(h('i', 'glyph agent', '◆'), 'agent check-in');
  item(h('i', 'glyph lost', '✕'), 'lost access');
  item(h('i', 'glyph ask', '?'), 'nobody brought them in');
}

function drawRows(g: SVGGElement, lay: Layout) {
  for (const r of lay.rows) {
    const c = COLOUR[r.origin];
    // Connector from the person who brought them in, at the moment they did.
    if (r.parentY !== null && r.linkX !== null) {
      const x = r.linkX;
      const y0 = r.parentY;
      const y1 = r.y;
      const dir = y1 > y0 ? 1 : -1;
      const d = `M ${x} ${y0} L ${x} ${y1 - dir * 7} Q ${x} ${y1} ${x + 7} ${y1}`;
      g.append(s('path', { d, class: `link${r.person.notified_via === 'manual' ? ' told' : ''}`, stroke: c }));
      g.append(s('circle', { cx: x, cy: y0, r: 2.5, fill: c }));
    }
    // Told and waiting, then the time on the list.
    if (r.toldX !== null) g.append(s('line', { x1: r.toldX, x2: r.origin === 'notified-only' ? r.endX : r.nodeX, y1: r.y, y2: r.y, class: 'wait' }));
    if (r.origin !== 'notified-only') g.append(s('line', { x1: r.nodeX, x2: r.endX, y1: r.y, y2: r.y, class: 'life', stroke: c }));
    if (r.person.question) g.append(s('circle', { cx: r.nodeX, cy: r.y, r: 10, class: 'ask-ring' }));
    g.append(
      s('circle', {
        cx: r.nodeX,
        cy: r.y,
        r: r.person.you ? 7.5 : 6,
        class: r.origin === 'notified-only' ? 'node hollow' : r.person.you ? 'node you' : 'node',
        fill: r.origin === 'notified-only' ? 'none' : c,
        stroke: r.origin === 'notified-only' ? c : '',
      }),
    );
    if (r.person.question) g.append(s('text', { x: r.nodeX - 13, y: r.y + 4, class: 'ask', 'text-anchor': 'end' }, '?'));
    if (r.ackX !== null) g.append(s('text', { x: r.ackX, y: r.y - 7, class: 'ack', 'text-anchor': 'middle' }, '✓'));
    for (const cx of r.checkinX) g.append(s('rect', { x: cx - 4, y: r.y - 4, width: 8, height: 8, class: 'agent', transform: `rotate(45 ${cx} ${r.y})` }));
    if (r.lostX !== null) g.append(s('text', { x: r.lostX, y: r.y + 4, class: 'lost', 'text-anchor': 'middle' }, '✕'));
  }
}

function drawBand(g: SVGGElement, lay: Layout) {
  const yOf = (n: number) => lay.bandBottom - (n / lay.maxCount) * (lay.bandBottom - lay.bandTop - 14);
  const path = (key: 'had' | 'told') => {
    let d = `M ${lay.left} ${lay.bandBottom}`;
    let prev = 0;
    for (const st of lay.steps) {
      const x = lay.x(st.t);
      d += ` L ${x} ${yOf(prev)} L ${x} ${yOf(st[key])}`;
      prev = st[key];
    }
    return { d: `${d} L ${lay.right} ${yOf(prev)}`, last: prev };
  };
  const told = path('told');
  const had = path('had');
  g.append(s('path', { d: `${had.d} L ${lay.right} ${lay.bandBottom} Z`, class: 'area' }));
  g.append(s('path', { d: told.d, class: 'told-line' }));
  g.append(s('path', { d: had.d, class: 'had-line' }));
  return { yOf, had: had.last, told: told.last };
}

function render() {
  if (!data) return;
  if (!traced) trace.hidden = true;
  const width = Math.max(560, app.clientWidth);
  const lay = layout(data, width);
  lay.ticks = ticks(lay.t0, lay.t1, tickStep(lay.t1 - lay.t0, lay.right - lay.left), lay.x, hm, () => 0);
  L = lay;
  const svg = s('svg', { width, height: lay.height, viewBox: `0 0 ${width} ${lay.height}`, role: 'img', 'aria-label': `How ${data.codename} spread: ${lay.rows.length} people over time` });
  const defs = s('defs');
  const clip = s('clipPath', { id: 'past' });
  const clipRect = s('rect', { id: 'past-rect', x: 0, y: 0, width, height: lay.height });
  clip.append(clipRect);
  defs.append(clip);
  svg.append(defs);

  // Row stripes and labels: always shown, so the names read at any moment.
  const labels = s('g', { class: 'labels' });
  lay.rows.forEach((r, i) => {
    if (i % 2 === 0) labels.append(s('rect', { x: 0, y: r.y - lay.rowHeight / 2, width, height: lay.rowHeight, class: 'stripe' }));
    const name = r.person.you ? 'You' : plain(r.person.display_name);
    const nameText = s('text', { x: 10, y: r.y - 2, class: 'name' }, name.length > 24 ? `${name.slice(0, 23)}…` : name);
    if (r.person.simulated) nameText.append(s('tspan', { class: 'sim' }, ' (simulated)'));
    labels.append(nameText);
    const role = r.person.you ? 'flagged it' : [r.person.role, r.person.external].filter(Boolean).join(' · ');
    labels.append(s('text', { x: 10, y: r.y + 11, class: 'role' }, role.length > 40 ? `${role.slice(0, 39)}…` : role));
  });
  svg.append(labels);

  const grid = s('g', { class: 'grid' });
  lay.ticks.forEach((tk, i) => {
    grid.append(s('line', { x1: tk.x, x2: tk.x, y1: lay.bandTop, y2: lay.height - 6, class: 'tick' }));
    // The first label carries the zone, so the axis says which clock it uses (the cursor chip sits at the right end).
    grid.append(s('text', { x: tk.x, y: lay.bandBottom + 18, class: 'tick-label', 'text-anchor': 'middle' }, i === 0 ? `${tk.label} UTC` : tk.label));
  });
  grid.append(s('line', { x1: lay.left, x2: lay.right, y1: lay.bandBottom, y2: lay.bandBottom, class: 'axis' }));
  const mark = (x: number, text: string, cls: string) => {
    grid.append(s('line', { x1: x, x2: x, y1: lay.bandTop, y2: lay.height - 6, class: `marker ${cls}` }));
    // Just above the axis, clear of the band's own labels at the top left.
    grid.append(s('text', { x: x + 4, y: lay.bandBottom - 5, class: `marker-label ${cls}` }, text));
  };
  mark(lay.flaggedX, 'Flagged', 'flag');
  if (lay.announcedX !== null) mark(lay.announcedX, lay.endLabel, 'announce');
  svg.append(grid);

  const faded = s('g', { class: 'faded' });
  drawBand(faded, lay);
  drawRows(faded, lay);
  const past = s('g', { 'clip-path': 'url(#past)' });
  const band = drawBand(past, lay);
  drawRows(past, lay);
  svg.append(faded, past);
  svg.append(s('text', { x: lay.left + 6, y: lay.bandTop + 10, class: 'band-label' }, 'had recorded access'));
  svg.append(s('text', { x: lay.left + 6, y: lay.bandTop + 23, class: 'band-label told' }, '- - on the list, including people told'));
  svg.append(s('text', { x: lay.right - 4, y: band.yOf(band.told) - 5, class: 'band-end told', 'text-anchor': 'end' }, `${band.told} on the list`));
  svg.append(s('text', { x: lay.right - 4, y: band.yOf(band.had) + 13, class: 'band-end', 'text-anchor': 'end' }, `${band.had} had access`));

  const cursor = s('g', { id: 'cursor' });
  cursor.append(s('line', { x1: 0, x2: 0, y1: lay.bandTop, y2: lay.height - 6, class: 'cursor' }));
  cursor.append(s('rect', { x: -24, y: lay.bandBottom + 6, width: 48, height: 18, rx: 4, class: 'cursor-chip' }));
  cursor.append(s('text', { x: 0, y: lay.bandBottom + 19, class: 'cursor-label', 'text-anchor': 'middle' }, ''));
  svg.append(cursor);

  if (traced) drawTrace(svg, lay, traced);

  // Hover, click and keyboard targets, one per row: Tab to a person, Enter to trace how it reached them.
  const hits = s('g');
  for (const r of lay.rows) {
    const label = r.person.you ? 'You' : plain(r.person.display_name);
    const hit = s('rect', { x: 0, y: r.y - lay.rowHeight / 2, width, height: lay.rowHeight, class: 'hit', tabindex: 0, role: 'button', 'aria-label': `${label}: show how it reached them` });
    hit.addEventListener('mousemove', (ev) => showTip(r, ev as MouseEvent));
    hit.addEventListener('mouseleave', () => (tip.hidden = true));
    const pick = () => {
      traced = traced === r.person.account_id ? null : r.person.account_id;
      render();
      void events.emit('IL_MAP_PICK', { name: plain(r.person.display_name), you: r.person.you });
    };
    hit.addEventListener('click', pick);
    hit.addEventListener('keydown', (ev) => {
      const k = (ev as KeyboardEvent).key;
      if (k === 'Enter' || k === ' ') {
        ev.preventDefault();
        pick();
      }
    });
    hits.append(hit);
  }
  svg.append(hits);
  chart.replaceChildren(svg);
  setCursor(cursorT);
}

/** Lights up the path from the top of the chain to one person, and says in words how it reached them. */
function drawTrace(svg: SVGSVGElement, lay: Layout, accountId: string) {
  if (!data) return;
  const path = lineage(data.people, accountId);
  const rowOf = new Map(lay.rows.map((r) => [r.person.account_id, r]));
  svg.classList.add('tracing');
  const g = s('g', { class: 'trace-layer' });
  path.forEach((p, i) => {
    const r = rowOf.get(p.account_id);
    if (!r) return;
    if (i > 0 && r.parentY !== null && r.linkX !== null) {
      const dir = r.y > r.parentY ? 1 : -1;
      g.append(s('path', { d: `M ${r.linkX} ${r.parentY} L ${r.linkX} ${r.y - dir * 7} Q ${r.linkX} ${r.y} ${r.linkX + 7} ${r.y}`, class: 'trace-link' }));
    }
    g.append(s('circle', { cx: r.nodeX, cy: r.y, r: 10, class: 'trace-node' }));
  });
  svg.append(g);
  const name = (p: { you: boolean; display_name: string }) => (p.you ? 'You' : plain(p.display_name));
  const steps = path.map((p, i) => {
    if (i === 0) {
      const r = rowOf.get(p.account_id);
      return r?.origin === 'flagged' ? `${name(p)} flagged it` : r?.origin === 'before-the-flag' ? `${name(p)} had it before the flag` : r?.origin === 'self-discovered' ? `${name(p)} opened it with nobody bringing them in` : `${name(p)}`;
    }
    const how = VIA[p.notified_via ?? ''] ?? p.notified_via ?? 'brought in';
    return `${name(path[i - 1])} brought in ${name(p)} (${how}${p.notified_at ? `, ${when(p.notified_at)}` : ''})${p.reason ? `: “${p.reason}”` : ''}`;
  });
  trace.hidden = false;
  trace.replaceChildren(h('b', '', `How it reached ${name(path[path.length - 1] ?? { you: false, display_name: '' })}: `), document.createTextNode(steps.join(' → ')));
  const clear = h('button', 'trace-clear', 'Clear');
  clear.type = 'button';
  clear.addEventListener('click', () => {
    traced = null;
    trace.hidden = true;
    render();
  });
  trace.append(clear);
}

function setCursor(t: number) {
  if (!L) return;
  const tt = Math.min(Math.max(t, L.t0), L.t1);
  cursorT = t >= L.t1 ? Infinity : tt;
  const x = L.x(tt);
  document.getElementById('past-rect')?.setAttribute('width', String(Math.max(0, x)));
  const cursor = document.getElementById('cursor');
  if (cursor) {
    cursor.setAttribute('transform', `translate(${x} 0)`);
    cursor.querySelector('.cursor-label')!.textContent = hm(tt);
  }
  scrub.value = String(Math.round(((tt - L.t0) / (L.t1 - L.t0)) * 1000));
  const c = countsAt(L.steps, tt);
  readout.replaceChildren();
  const b = (t2: string) => h('b', '', t2);
  readout.append(b(String(c.had)), document.createTextNode(` had recorded access before `), b(`${hm(tt)} UTC`));
  if (c.told > c.had) readout.append(document.createTextNode(` · ${c.told - c.had} more told, not opened`));
}

function showTip(r: MapRow, ev: MouseEvent) {
  const p = r.person;
  const by = p.introduced_by ? (data?.names[p.introduced_by] ?? 'someone') : null;
  const lines: string[] = [];
  if (r.origin === 'flagged') lines.push(`Flagged it ${when(p.first_access_at)}`);
  else if (r.origin === 'before-the-flag') lines.push(`Before the flag · ${BASIS[p.first_access_basis ?? ''] ?? 'history'} · ${when(p.first_access_at)}`);
  else if (by) lines.push(`Brought in by ${plain(by)} · ${VIA[p.notified_via ?? ''] ?? p.notified_via ?? ''} · ${when(p.notified_at)}`);
  else if (r.origin === 'self-discovered') lines.push('Nobody brought them in');
  if (p.first_access_at && r.origin !== 'flagged' && r.origin !== 'before-the-flag') lines.push(`First opened ${when(p.first_access_at)}${p.first_item ? ` on ${p.first_item}` : ''}`);
  if (!p.first_access_at) lines.push('Has not opened it');
  if (p.reason) lines.push(`“${p.reason}”`);
  lines.push(p.ack_at ? `Acknowledged ${when(p.ack_at)}` : p.first_access_at ? 'Not acknowledged yet' : '');
  if (p.checkins.length) lines.push(`Agent check-in${p.checkins.length > 1 ? 's' : ''} ${p.checkins.map(when).join(', ')} (not counted as access)`);
  if (p.lost_at) lines.push(`Lost access: detected ${when(p.lost_at)}`);
  if (p.question) lines.push('Worth asking why they needed it');
  tip.replaceChildren(h('div', 'tip-name', p.you ? 'You' : plain(p.display_name)));
  const role = [p.role, p.external, p.simulated ? 'simulated' : null].filter(Boolean).join(' · ');
  if (role) tip.append(h('div', 'tip-role', role));
  for (const l of lines.filter(Boolean)) tip.append(h('div', 'tip-line', l));
  tip.append(h('div', 'tip-hint', 'Click to ask the record'));
  tip.hidden = false;
  const box = app.getBoundingClientRect();
  const x = ev.clientX - box.left + 14;
  tip.style.left = `${Math.min(x, box.width - 290)}px`;
  tip.style.top = `${ev.clientY - box.top + 14}px`;
}

function stop() {
  if (playing) cancelAnimationFrame(playing);
  playing = 0;
  play.textContent = '▶ Play the spread';
}

play.addEventListener('click', () => {
  if (!L) return;
  if (playing) return stop();
  const lay = L;
  const from = cursorT === Infinity || cursorT >= lay.t1 - 1 ? lay.t0 : cursorT;
  const start = performance.now();
  const duration = 9000 * ((lay.t1 - from) / (lay.t1 - lay.t0));
  play.textContent = '❚❚ Pause';
  const tick = (now: number) => {
    const k = Math.min(1, (now - start) / Math.max(duration, 1));
    setCursor(from + (lay.t1 - from) * k);
    if (k < 1) playing = requestAnimationFrame(tick);
    else stop();
  };
  playing = requestAnimationFrame(tick);
});

scrub.addEventListener('input', () => {
  if (!L) return;
  stop();
  setCursor(L.t0 + (Number(scrub.value) / 1000) * (L.t1 - L.t0));
});

function setFoot(_d: MapData) {
  // The same words on every matter: a sample incident uses the same map, and its people are marked on their rows.
  foot.textContent = 'Hover for details; click a person, or Tab to them and press Enter, to trace how it reached them. It shows who opened the work, not what they read.';
}

events.on('IL_MAP_DATA', (d: MapData) => {
  const first = !data;
  data = d;
  if (first) legendItems();
  setFoot(d);
  render();
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(render, 120);
});

readout.textContent = 'Loading the spread…';
void events.emit('IL_MAP_READY', {});
