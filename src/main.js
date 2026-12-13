// VOX House - app shell: state, share link, picker UI, hotspots, feature hooks.
import { createEngine } from './engine.js';
import products from './products/index.js';
import textureManifest from './texture-manifest.js';
import { finishHex } from './lib/finish.js';
import { MOODS, CONTACT, DEFAULT_SPACE, SPACE_IDS, BASE } from './config.js';

// Spaces and features are separate files loaded on their own, so a missing or broken one is skipped
// instead of taking the app down.
async function tryImport(path) {
  try { return await import(path); } catch (err) { console.info(`[skip] ${path}: ${err.message}`); return null; }
}
const spaceDefs = (await Promise.all(SPACE_IDS.map((id) => tryImport(`./spaces/${id}.js`))))
  .map((m) => m?.default)
  .filter((d) => d && d.id && typeof d.create === 'function')
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
const featureCache = new Map();
function loadFeature(name) {
  if (!featureCache.has(name)) featureCache.set(name, tryImport(`./features/${name}.js`));
  return featureCache.get(name);
}

// ---- tiny DOM helper ---------------------------------------------------------------------------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
}
const $ = (sel) => document.querySelector(sel);

// ---- state -------------------------------------------------------------------------------------
const state = {
  space: DEFAULT_SPACE,
  mood: 'day',
  sel: {},        // 'space.surface' -> { product, selection }
  sizes: {},      // 'space.surface' -> { w, h } edited by the visitor
  tab: null,      // surface id shown in the panel, or 'quote'
};
const surfaceIndex = {};   // 'space.surface' -> { spaceId, spaceLabel, surface }

function parseHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const out = { space: p.get('s'), mood: p.get('m'), sel: {}, sizes: {} };
  for (const part of (p.get('d') ?? '').split(';')) {
    const [key, product, kv] = part.split(':');
    if (!key || !product) continue;
    const selection = {};
    for (const pair of (kv ?? '').split(',')) {
      const [a, b] = pair.split('=');
      if (a && b) selection[a] = b;
    }
    out.sel[key] = { product, selection };
  }
  for (const part of (p.get('z') ?? '').split(';')) {
    const [key, dims] = part.split(':');
    const [w, hh] = (dims ?? '').split('x').map(Number);
    if (key && w > 0 && hh > 0) out.sizes[key] = { w, h: hh };
  }
  return out;
}

function encodeHash() {
  const d = Object.entries(state.sel)
    .map(([key, v]) => `${key}:${v.product}:${Object.entries(v.selection).map(([a, b]) => `${a}=${b}`).join(',')}`)
    .join(';');
  const z = Object.entries(state.sizes).map(([key, s]) => `${key}:${s.w}x${s.h}`).join(';');
  const p = new URLSearchParams({ s: state.space, m: state.mood, d });
  if (z) p.set('z', z);
  return `#${p.toString()}`;
}
const shareUrl = () => `${location.origin}${location.pathname}${encodeHash()}`;
function saveHash() {
  history.replaceState(null, '', encodeHash());
}

/** Keep only option values the descriptor actually offers; fill the rest from its defaults. */
function sanitize(product, selection) {
  const out = { ...product.defaults };
  for (const opt of product.options) {
    const items = opt.items ?? opt.groups.flatMap((g) => g.items);
    const want = selection?.[opt.key];
    if (items.some((i) => i.id === want)) out[opt.key] = want;
  }
  return out;
}

// ---- boot --------------------------------------------------------------------------------------
const engine = createEngine($('#view'), spaceDefs);
const wanted = parseHash();
if (engine.spaceIds.includes(wanted.space)) state.space = wanted.space;
else if (!engine.spaceIds.includes(state.space)) state.space = engine.spaceIds[0];
if (MOODS.some((m) => m.id === wanted.mood)) state.mood = wanted.mood;
Object.assign(state.sizes, wanted.sizes);
const brokenSpaces = new Set();

/** Register a created space: resolve its surfaces' selections (share link, else defaults) and apply. */
async function initSpace(id) {
  const def = spaceDefs.find((d) => d.id === id);
  const space = await engine.ensureSpace(id);
  for (const surface of space.surfaces) {
    const key = `${id}.${surface.id}`;
    if (surfaceIndex[key]) continue;
    surface.products = surface.products.filter((pid) => products[pid]);
    if (!surface.products.length) continue;
    surfaceIndex[key] = { spaceId: id, spaceLabel: def.label, surface };
    const fromLink = wanted.sel[key];
    const productId = surface.products.includes(fromLink?.product) ? fromLink.product
      : surface.products.includes(surface.default?.product) ? surface.default.product : surface.products[0];
    const selection = sanitize(products[productId],
      fromLink?.product === productId ? fromLink.selection
        : surface.default?.product === productId ? surface.default.selection : null);
    state.sel[key] = { product: productId, selection };
    await engine.apply(id, surface.id, productId, selection);
  }
  return space;
}

// ---- loading screen: megabytes of the room being opened, then "setting up" until it is on screen ----
const loadingEl = $('#loading');
const loadUi = {
  title: loadingEl.querySelector('.load-title'), bar: loadingEl.querySelector('.load-bar'),
  fill: loadingEl.querySelector('.load-fill'), note: loadingEl.querySelector('.load-note'),
  pct: loadingEl.querySelector('.load-pct'),
};
const megabytes = (bytes) => (bytes / 1048576).toFixed(1);
let loadingFor = null;       // space id the screen is showing
let loadPaint = 0;
function paintLoading() {
  loadPaint = 0;
  const p = engine.progressOf(loadingFor);
  const known = !!p && p.total > 0;
  const fraction = known ? Math.min(1, p.loaded / p.total) : 0;
  const downloading = known && fraction < 1;
  loadingEl.classList.toggle('busy', !downloading);
  loadUi.fill.style.transform = downloading ? `scaleX(${fraction.toFixed(4)})` : '';
  loadUi.note.textContent = !p || (!known && !p.loaded) ? 'Connecting…'
    : downloading ? `${megabytes(p.loaded)} of ${megabytes(p.total)} MB`
      : known ? 'Setting up the lighting…' : `${megabytes(p.loaded)} MB`;
  loadUi.pct.textContent = downloading ? `${Math.floor(fraction * 100)}%` : '';
  if (downloading) loadUi.bar.setAttribute('aria-valuenow', Math.floor(fraction * 100));
  else loadUi.bar.removeAttribute('aria-valuenow');
}
engine.setProgressCallback((id) => {
  if (id === loadingFor && !loadPaint) loadPaint = requestAnimationFrame(paintLoading);
});
function showLoading(id) {
  loadingFor = id;
  loadUi.title.textContent = spaceDefs.find((d) => d.id === id)?.label ?? 'Opening the house';
  paintLoading();
  loadingEl.hidden = false;
}
function hideLoading(id) {
  if (loadingFor !== id) return;            // another space was asked for meanwhile: its screen stays
  loadingFor = null;
  loadingEl.hidden = true;
}

async function goToSpace(id) {
  // a room that is already built opens at once: no screen in between
  if (!engine.progressOf(id)?.done || !loadingEl.hidden) showLoading(id);
  try {
    await initSpace(id);
    await engine.showSpace(id);
    state.space = id;
    const surfaces = visibleSurfaces();
    if (state.tab !== 'quote' || !surfaces.length) state.tab = surfaces[0]?.id ?? 'quote';
  } catch (err) {
    console.error(`[space ${id}]`, err);
    brokenSpaces.add(id);
    if (id !== state.space) toast(`Could not open ${id}`);
  }
  hideLoading(id);
  keepDownloads();
  engine.setMood(state.mood);
  saveHash();
  render();
}

const visibleSurfaces = () => (engine.activeSpace?.surfaces ?? []).filter((s) => surfaceIndex[`${state.space}.${s.id}`]);

// ---- actions -------------------------------------------------------------------------------------
function setSelection(key, productId, patch) {
  const cur = state.sel[key];
  const product = products[productId];
  const selection = sanitize(product, { ...(cur.product === productId ? cur.selection : {}), ...patch });
  state.sel[key] = { product: productId, selection };
  const { spaceId, surface } = surfaceIndex[key];
  const done = engine.apply(spaceId, surface.id, productId, selection);
  saveHash();
  render();
  return done;
}

function setMood(id) {
  state.mood = id;
  const done = engine.setMood(id);
  saveHash();
  render();
  return done;
}

function setTab(id) {
  state.tab = id;
  render();
}

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

async function withPausedScene(fn) {
  engine.pause();
  try { await fn(); } catch (err) { console.error(err); toast('That feature failed to open'); }
  engine.resume();
}

// ---- features (lazy) -----------------------------------------------------------------------------
let installSupported = [];
loadFeature('install').then((m) => { if (m?.supportedProducts) { installSupported = m.supportedProducts; render(); } });
let hasTryOn = false;
loadFeature('tryon').then((m) => { if (m?.openTryOn) { hasTryOn = true; render(); } });

const openInstall = (productId, selection) =>
  withPausedScene(async () => (await loadFeature('install')).openInstallView(productId, selection));
const openTryOn = (selection) =>
  withPausedScene(async () => (await loadFeature('tryon')).openTryOn({ selection }));

const quoteApi = {
  contact: CONTACT,
  getDesign() {
    return {
      shareUrl: shareUrl(),
      items: Object.entries(state.sel).map(([key, v]) => {
        const { spaceLabel, surface } = surfaceIndex[key];
        return { key, spaceLabel, surfaceLabel: surface.label, product: products[v.product],
          selection: v.selection, size: state.sizes[key] ?? surface.size };
      }),
    };
  },
  setSize(key, size) {
    state.sizes[key] = size;
    saveHash();
    quote?.refresh();
  },
  onLead(lead) { console.info('[lead captured locally]', lead); },
};
let quote = null;
let quoteEl = null;
async function mountQuotePanel(container) {
  if (!quoteEl) {
    quoteEl = h('div', { class: 'quote-host' });
    const mod = await loadFeature('quote');
    if (mod?.mountQuote) quote = mod.mountQuote(quoteEl, quoteApi);
    else quoteEl.append(fallbackQuote());
  }
  container.append(quoteEl);
  quote?.refresh();
}
function fallbackQuote() {
  const d = quoteApi.getDesign();
  return h('div', { class: 'info' },
    h('ul', {}, d.items.map((i) => h('li', { text: `${i.spaceLabel} - ${i.surfaceLabel}: ${i.product.describe(i.selection)}` }))),
    h('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(d.shareUrl).then(() => toast('Link copied')) }, 'Copy share link'));
}

// ---- rendering the UI ----------------------------------------------------------------------------
function swatchStyle(productId, item) {
  const file = item.image ?? textureManifest[`${productId}/${item.id}`]?.file;
  const hex = finishHex(productId, item);
  if (file) return { backgroundImage: `url("${BASE}${file}")`, backgroundColor: hex };
  if (item.base) return { background: `linear-gradient(90deg, ${hex} 0 34%, ${item.base} 34% 46%, ${hex} 46% 80%, ${item.base} 80%)` };
  return { backgroundColor: hex };
}

function renderOption(key, productId, opt, selection) {
  const product = products[productId];
  const current = product.item(opt.key, selection[opt.key]);
  const head = h('div', { class: 'opt-head' },
    h('span', { class: 'opt-label', text: opt.label }),
    h('span', { class: 'opt-value', text: current?.label ?? '' }));
  if (opt.type === 'segment') {
    return h('div', { class: 'opt' }, head,
      h('div', { class: 'segment', role: 'radiogroup', 'aria-label': opt.label }, opt.items.map((it) =>
        h('button', { class: it.id === selection[opt.key] ? 'on' : '', role: 'radio', 'aria-checked': String(it.id === selection[opt.key]),
          title: it.note, onclick: () => setSelection(key, productId, { [opt.key]: it.id }) },
        h('b', { text: it.label }), it.note && h('small', { text: it.note })))));
  }
  return h('div', { class: 'opt' }, head, opt.groups.map((g) => [
    g.label && h('div', { class: 'group-label', text: g.label }),
    h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': `${opt.label} ${g.label}`.trim() }, g.items.map((it) =>
      h('button', { class: `swatch${it.id === selection[opt.key] ? ' on' : ''}`, role: 'radio',
        'aria-checked': String(it.id === selection[opt.key]), 'aria-label': it.label, title: it.label,
        style: swatchStyle(productId, it), onclick: () => setSelection(key, productId, { [opt.key]: it.id }) }))),
  ]));
}

function renderSurfacePanel(surface) {
  const key = `${state.space}.${surface.id}`;
  const { product: productId, selection } = state.sel[key];
  const product = products[productId];
  return [
    surface.products.length > 1 && h('div', { class: 'opt' },
      h('div', { class: 'opt-head' }, h('span', { class: 'opt-label', text: 'Product' })),
      h('div', { class: 'segment' }, surface.products.map((pid) =>
        h('button', { class: pid === productId ? 'on' : '', onclick: () => setSelection(key, pid, {}) },
          h('b', { text: products[pid].name }))))),
    product.options.map((opt) => renderOption(key, productId, opt, selection)),
    h('div', { class: 'info' },
      h('div', { class: 'info-cat', text: product.category }),
      h('div', { class: 'info-title', text: product.describe(selection) }),
      h('ul', {}, product.specs(selection).map((s) => h('li', { text: s })))),
    h('div', { class: 'actions' },
      installSupported.includes(productId) && h('button', { class: 'btn', onclick: () => openInstall(productId, selection) }, 'How it installs'),
      hasTryOn && productId === 'linerio' && h('button', { class: 'btn', onclick: () => openTryOn(selection) }, 'Try on my wall'),
      h('button', { class: 'btn primary', onclick: () => setTab('quote') }, 'Get a quote')),
  ];
}

function render() {
  // top bar: spaces and moods
  const spaces = $('#spaces');
  spaces.replaceChildren(...spaceDefs.filter((d) => !brokenSpaces.has(d.id)).map((d) =>
    h('button', { class: d.id === state.space ? 'on' : '', 'aria-pressed': String(d.id === state.space),
      onclick: () => d.id !== state.space && goToSpace(d.id) }, d.label)));
  $('#moods').replaceChildren(...MOODS.map((m) =>
    h('button', { class: m.id === state.mood ? 'on' : '', 'aria-pressed': String(m.id === state.mood),
      onclick: () => setMood(m.id) }, m.label)));

  // panel
  const surfaces = visibleSurfaces();
  $('#tabs').replaceChildren(
    ...surfaces.map((s) => h('button', { class: s.id === state.tab ? 'on' : '', onclick: () => setTab(s.id) }, s.label)),
    h('button', { class: `quote-tab${state.tab === 'quote' ? ' on' : ''}`, onclick: () => setTab('quote') }, 'Quote'));
  const body = $('#panel-body');
  const scroll = body.scrollTop;
  body.replaceChildren();
  const surface = surfaces.find((s) => s.id === state.tab);
  if (state.tab === 'quote' || !surface) mountQuotePanel(body);
  else body.append(...renderSurfacePanel(surface).flat(2).filter(Boolean));
  body.scrollTop = scroll;
  renderHotspots();
}

// ---- hotspots and picking -------------------------------------------------------------------------
const hotspotLayer = $('#hotspots');
const hotspotEls = new Map();
function renderHotspots() {
  hotspotLayer.replaceChildren();
  hotspotEls.clear();
  for (const p of engine.projectHotspots()) {
    const el = p.type === 'move'
      ? h('button', { class: 'hotspot move', 'aria-label': `Walk to ${p.label}`, onclick: () => { engine.goToViewpoint(p.id); renderHotspots(); } },
          h('span', { class: 'dot' }), h('span', { class: 'tag', text: `Walk to ${p.label}` }))
      : h('button', { class: `hotspot${p.id === state.tab ? ' on' : ''}`, 'aria-label': `Change ${p.label}`, onclick: () => setTab(p.id) },
          h('span', { class: 'dot' }), h('span', { class: 'tag', text: p.label }));
    hotspotLayer.append(el);
    hotspotEls.set(`${p.type}:${p.id}`, el);
  }
  positionHotspots();
  engine.invalidate(1);
}
function positionHotspots() {
  for (const p of engine.projectHotspots()) {
    const el = hotspotEls.get(`${p.type}:${p.id}`);
    if (!el) continue;
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    el.style.display = p.visible ? '' : 'none';
  }
}
engine.setFrameCallback(positionHotspots);

let down = null;
engine.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
engine.canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const id = engine.pick(e.clientX, e.clientY);
  if (id) setTab(id);
});

// ---- performance HUD (press P, or add ?perf to the URL) -------------------------------------------
const hud = $('#perf');
let hudTimer = 0;
function toggleHud(on = hud.hidden) {
  hud.hidden = !on;
  clearInterval(hudTimer);
  if (!on) return;
  let lastRendered = engine.stats().rendered;
  const tick = () => {
    const s = engine.stats();
    const active = s.rendered !== lastRendered;
    lastRendered = s.rendered;
    hud.textContent = [
      active ? `${s.fps} fps  ${s.frameMs.toFixed(1)} ms` : 'idle (not rendering)',
      `draw calls ${s.calls}  tris ${(s.triangles / 1000).toFixed(1)}k`,
      `textures ${s.textures}  geometries ${s.geometries}`,
      `pixel ratio ${s.pixelRatio}${s.heapMB ? `  JS heap ${s.heapMB.toFixed(0)} MB` : ''}`,
    ].join('\n');
  };
  tick();
  hudTimer = setInterval(tick, 500);
}
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !/input|textarea|select/i.test(e.target.tagName)) toggleHud();
});
if (new URLSearchParams(location.search).has('perf')) toggleHud(true);
if (new URLSearchParams(location.search).has('debug')) window.vox = { engine, state };   // for automated checks

// ---- go ---------------------------------------------------------------------------------------------
render();
await goToSpace(state.space);
// ?tab=quote (or a surface id) opens that panel tab directly; handy for links and testing
const startTab = new URLSearchParams(location.search).get('tab');
if (startTab) setTab(startTab);
// ?open=install:linerio or ?open=tryon opens a feature straight away (links from other pages, testing)
const startOpen = new URLSearchParams(location.search).get('open');
if (startOpen) {
  const [feature, productId = 'linerio'] = startOpen.split(':');
  const sel = Object.values(state.sel).find((v) => v.product === productId)?.selection ?? products[productId]?.defaults;
  if (feature === 'install') openInstall(productId, sel);
  else if (feature === 'tryon') openTryOn(sel);
}
if (!engine.activeSpace) {
  const other = engine.spaceIds.find((id) => !brokenSpaces.has(id));
  if (other) await goToSpace(other);
}
// ?film runs the scripted demo film (captured frame by frame by tools/film.mjs)
if (new URLSearchParams(location.search).has('film')) {
  (await import('./film.js')).start({ engine, state, goToSpace, initSpace, setMood, setSelection, setTab, openInstall });
}
// Warm the other spaces in the background so the quote covers the whole house. Each room is tens of MB once
// decoded, so phones and low-memory devices skip this and load a room when the visitor walks into it.
const lowMemory = (navigator.deviceMemory ?? 8) <= 4 || navigator.connection?.saveData;
const idle = (fn) => setTimeout(() => (window.requestIdleCallback ?? ((f) => f()))(fn), 2500);
if (!lowMemory) idle(async () => {
  for (const id of engine.spaceIds) {
    if (id === state.space) continue;
    try { await initSpace(id); } catch (err) { console.error(`[space ${id}]`, err); brokenSpaces.add(id); }
  }
  render();
  keepDownloads(true);
});

// On a first visit the downloads start before the service worker (sw.js) is in control, so it never saw them:
// hand it the list. It saves what it does not have yet.
// With all = true it also saves every mood and finish that was not looked at, for use without a connection.
function keepDownloads(all = false) {
  navigator.serviceWorker?.ready.then((reg) => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin));
    reg.active?.postMessage({ type: 'keep', urls, all });
  }).catch(() => {});
}
