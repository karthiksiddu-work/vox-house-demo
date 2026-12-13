// "Act on it" panel for the VOX House demo: estimator, WhatsApp quote, callback lead form,
// spec sheet (print to PDF) and share link.
//
//   import { mountQuote } from './features/quote.js';
//   const quote = mountQuote(containerElement, api);
//   quote.refresh();            // call whenever the design changes
//
// Uses only the product descriptor contract (name, category, options, item, describe, specs,
// estimate); it imports no product file. Every call into a descriptor is guarded, so a product
// that is still being written degrades to "estimate not available" instead of breaking the panel.
// No prices exist in the catalogues, so none are shown: "Pricing on request".

import { h, openSpecSheet } from './specsheet.js';

/* ====================================================================================
 * Lead delivery - THE one place to plug in a real backend.
 *
 * This is a local demo with no backend: deliverLead() stores the lead in localStorage and
 * makes no network request. To go live, set LEAD_ENDPOINT to a URL that accepts a JSON POST
 * (or replace the body of deliverLead). Nothing else in this file needs to change: the
 * confirmation text switches from "demo, nothing was sent" to "sent" based on result.sent.
 * ==================================================================================== */
export const LEADS_KEY = 'vox.leads';
const LEAD_ENDPOINT = ''; // e.g. 'https://example.com/api/leads'

export async function deliverLead(lead, { endpoint = LEAD_ENDPOINT, storage } = {}) {
  const stored = saveLead(lead, storage);
  if (!endpoint) return { sent: false, stored };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(lead),
  });
  if (!res.ok) throw new Error(`Lead endpoint responded ${res.status}`);
  return { sent: true, stored };
}

const getStorage = (storage) => {
  if (storage) return storage;
  try { return globalThis.localStorage ?? null; } catch { return null; } // access can throw when blocked
};

export function readLeads(storage) {
  try {
    const list = JSON.parse(getStorage(storage)?.getItem(LEADS_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeLeads(list, storage) {
  try {
    const s = getStorage(storage);
    if (!s) return false;
    s.setItem(LEADS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false; // private mode, quota, disabled storage
  }
}

export function saveLead(lead, storage) {
  return writeLeads([...readLeads(storage), lead], storage);
}

export function removeLead(id, storage) {
  return writeLeads(readLeads(storage).filter((l) => l?.id !== id), storage);
}

/* ====================================================================================
 * Pure helpers (no DOM) - unit-tested with plain node.
 * ==================================================================================== */
const SQFT_PER_M2 = 10.7639;
const SIZE_STEP = 0.05;
export const WHATSAPP_MAX = 1500;

const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const positive = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : NaN);
const round = (v, places = 3) => { const f = 10 ** places; return Math.round(v * f) / f; };
const safe = (fn) => {
  try { return fn(); } catch (err) { console.warn('[quote] product descriptor call failed:', err); return undefined; }
};
const validHex = (v) => (typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : '');

/** Quantity for display: whole numbers as-is, otherwise up to 2 decimals. */
export function fmtQty(n) {
  if (!Number.isFinite(n)) return '-';
  return round(n, 2).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
/** Metres for an input value: always 2 decimals. */
export const fmtDim = (m) => (Number.isFinite(m) ? m.toFixed(2) : '');
/** Metres for running text: up to 2 decimals, no trailing zeros. */
export const fmtM = (m) => (Number.isFinite(m) ? String(round(m, 2)) : '?');

const KIND_RULES = [
  ['plan', /floor|ceiling|soffit/],
  ['facade', /fa[cç]ade|exterior|elevation|cladding/],
  ['wall', /wall|partition|panel/],
];
const matchKind = (s) => KIND_RULES.find(([, re]) => re.test(s.toLowerCase()))?.[0] ?? null;

/** 'wall' | 'facade' | 'plan' (floor or ceiling), guessed from the surface first, then the product category. */
export function surfaceKind(item) {
  return matchKind(`${item?.key ?? ''} ${item?.surfaceLabel ?? ''}`)
    ?? matchKind(`${item?.product?.category ?? ''}`)
    ?? 'wall';
}

const DIM_LABELS = {
  wall: { w: 'Width', h: 'Height' },
  facade: { w: 'Width', h: 'Height' },
  plan: { w: 'Length', h: 'Width' },   // floors and ceilings: the two plan dimensions
};
const LIMITS = {
  wall: { w: [0.3, 30], h: [0.3, 6] },
  facade: { w: [0.3, 60], h: [0.3, 20] },
  plan: { w: [0.3, 30], h: [0.3, 30] },
};
export const sizeLimits = (kind) => LIMITS[kind] ?? LIMITS.wall;

/** Clamp to [min, max] and snap to the 0.05 m step. */
export function snapSize(value, [min, max]) {
  const snapped = Math.round(value / SIZE_STEP) * SIZE_STEP;
  return round(Math.min(max, Math.max(min, snapped)), 2);
}

function finishParts(product, selection) {
  const parts = [];
  for (const opt of Array.isArray(product.options) ? product.options : []) {
    const id = selection?.[opt?.key];
    if (id == null) continue;
    const it = safe(() => product.item(opt.key, id)) ?? {};
    parts.push({ label: str(opt.label) || String(opt.key), value: str(it.label) || String(id), hex: validHex(it.hex) });
  }
  return parts;
}

function summarizeItem(item, index) {
  const product = item?.product ?? {};
  const selection = item?.selection ?? product.defaults ?? {};
  const w = positive(item?.size?.w);
  const hgt = positive(item?.size?.h);
  const hasSize = Number.isFinite(w) && Number.isFinite(hgt);
  const kind = surfaceKind(item);
  const productName = str(product.name) || 'Product';
  const finish = str(safe(() => product.describe(selection))) || productName;
  const specsRaw = safe(() => product.specs(selection));
  const specs = (Array.isArray(specsRaw) ? specsRaw : []).map(str).filter(Boolean);

  let quantities = [];
  let error = '';
  if (!hasSize) {
    error = 'Enter both dimensions to estimate quantities.';
  } else {
    const est = safe(() => product.estimate(selection, { w, h: hgt }));
    if (Array.isArray(est)) {
      quantities = est
        .filter((q) => q && str(q.label) && Number.isFinite(q.qty) && q.qty > 0)
        .map((q) => ({ label: str(q.label), qty: q.qty, unit: str(q.unit), qtyText: fmtQty(q.qty) }));
    } else {
      error = 'Estimate not available for this product yet.';
    }
  }

  const area = hasSize ? w * hgt : NaN;
  const labels = {
    w: str(item?.sizeLabels?.w) || DIM_LABELS[kind].w,
    h: str(item?.sizeLabels?.h) || DIM_LABELS[kind].h,
  };
  return {
    key: String(item?.key ?? `item-${index}`),
    space: str(item?.spaceLabel) || 'VOX House',
    surface: str(item?.surfaceLabel) || 'Surface',
    productId: str(product.id),
    productName,
    category: str(product.category),
    selection,
    finish,
    finishParts: finishParts(product, selection),
    specs,
    kind,
    dimLabels: labels,
    limits: sizeLimits(kind),
    size: { w, h: hgt },
    hasSize,
    wText: fmtM(w),
    hText: fmtM(hgt),
    dimText: hasSize ? `${fmtM(w)} × ${fmtM(hgt)} m` : 'size not set',
    area,
    areaText: hasSize ? `${fmtQty(area)} m² (${Math.round(area * SQFT_PER_M2).toLocaleString('en-IN')} sq ft)` : '',
    quantities,
    error,
  };
}

/** Sum quantity rows that share the same label and unit. Keeps first-seen order. */
export function sumMaterials(rows) {
  const map = new Map();
  for (const q of rows) {
    const k = `${q.label}\u0000${q.unit}`;
    const cur = map.get(k);
    if (cur) cur.qty += q.qty;
    else map.set(k, { label: q.label, unit: q.unit, qty: q.qty });
  }
  return [...map.values()].map((t) => {
    const qty = round(t.qty, 3);
    return { ...t, qty, qtyText: fmtQty(qty) };
  });
}

/** Turn api.getDesign() into plain data for the UI, the WhatsApp message, the lead and the spec sheet. */
export function summarizeDesign(design) {
  const items = (Array.isArray(design?.items) ? design.items : []).map(summarizeItem);
  const spaces = [];
  for (const it of items) {
    let space = spaces.find((s) => s.label === it.space);
    if (!space) spaces.push(space = { label: it.space, items: [] });
    space.items.push(it);
  }
  return {
    shareUrl: typeof design?.shareUrl === 'string' ? design.shareUrl.trim() : '',
    items: spaces.flatMap((s) => s.items),   // same order as the grouped view
    spaces,
    totals: sumMaterials(items.flatMap((it) => it.quantities)),
  };
}

/** Prefilled WhatsApp text. Trims the materials list, then the surfaces, to stay within maxLength. */
export function buildWhatsAppMessage(summary, { maxLength = WHATSAPP_MAX } = {}) {
  const items = summary.items;
  const head = items.length
    ? 'Hello VOX India, I put this design together in the VOX House experience centre and would like a quote.'
    : 'Hello VOX India, I have been exploring the VOX House experience centre and would like to know more.';
  const link = summary.shareUrl ? `My design: ${summary.shareUrl}` : '';

  const compose = (nItems, nMaterials) => {
    const ask = !items.length ? ''
      : `${nMaterials > 0 ? 'Quantities are rough estimates from the demo. ' : ''}Please share pricing and availability.`;
    const tail = [ask, link].filter(Boolean).join('\n');
    const blocks = [head];
    if (nItems > 0) {
      const lines = [];
      let space = null;
      for (const it of items.slice(0, nItems)) {
        if (it.space !== space) lines.push(`*${space = it.space}*`);
        lines.push(`- ${it.surface}: ${it.finish} (${it.dimText})`);
      }
      if (nItems < items.length) lines.push(`- plus ${items.length - nItems} more (see the link)`);
      blocks.push(lines.join('\n'));
    } else if (items.length) {
      blocks.push(`${items.length} surfaces in this design (see the link).`);
    }
    if (nMaterials > 0) {
      const lines = ['*Estimated materials*'];
      for (const t of summary.totals.slice(0, nMaterials)) lines.push(`- ${t.qtyText} ${t.unit} ${t.label}`.replace(/\s+/g, ' '));
      if (nMaterials < summary.totals.length) lines.push(`- plus ${summary.totals.length - nMaterials} more (see the link)`);
      blocks.push(lines.join('\n'));
    }
    if (tail) blocks.push(tail);
    return blocks.join('\n\n');
  };

  for (let m = summary.totals.length; m >= 0; m--) {
    const text = compose(items.length, m);
    if (text.length <= maxLength) return text;
  }
  for (let n = items.length - 1; n >= 0; n--) {
    const text = compose(n, 0);
    if (text.length <= maxLength) return text;
  }
  return compose(0, 0); // only possible with an extremely long share link
}

/** https://wa.me/<digits>?text=... or null when no usable number is configured. */
export function buildWhatsAppUrl(number, message) {
  const digits = String(number ?? '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** Indian mobile: 10 digits starting 6-9, optional +91 / 91 / 0 prefix, spaces and dashes allowed. Returns '+91XXXXXXXXXX' or null. */
export function normalizeIndianMobile(input) {
  const raw = String(input ?? '').trim();
  if (!/^\+?[\d\s\-().]+$/.test(raw)) return null;
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) {
    if (!d.startsWith('91')) return null;
    d = d.slice(2);
  } else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

export const ROLES = [
  { id: 'homeowner', label: 'Homeowner' },
  { id: 'architect', label: 'Architect or designer' },
  { id: 'dealer', label: 'Dealer' },
  { id: 'other', label: 'Other' },
];
const LEAD_FIELDS = ['name', 'phone', 'city', 'role', 'consent']; // in form order; note is optional

/** Validate raw form values. Returns { ok, errors: { field: message }, values: normalised }. */
export function validateLead(input) {
  const errors = {};
  const name = str(input?.name);
  const city = str(input?.city);
  const note = typeof input?.note === 'string' ? input.note.trim().slice(0, 500) : '';
  const phone = normalizeIndianMobile(input?.phone);
  const role = ROLES.find((r) => r.id === input?.role);

  if (name.length < 2) errors.name = 'Enter your name.';
  else if (name.length > 80) errors.name = 'Use 80 characters or fewer for your name.';
  if (!str(String(input?.phone ?? ''))) errors.phone = 'Enter your mobile number.';
  else if (!phone) errors.phone = 'Enter a 10-digit Indian mobile number, for example 98765 43210.';
  if (city.length < 2) errors.city = 'Enter your city.';
  else if (city.length > 60) errors.city = 'Use 60 characters or fewer for your city.';
  if (!role) errors.role = 'Choose the option that describes you.';
  if (input?.consent !== true) errors.consent = 'Tick the box so VOX India may contact you about this enquiry.';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: { name, phone, city, role: role?.id ?? '', roleLabel: role?.label ?? '', note, consent: input?.consent === true },
  };
}

const plain = (v) => { try { return JSON.parse(JSON.stringify(v ?? null)); } catch { return null; } };

/** The record that is stored / sent: contact details plus a summary of the design. */
export function buildLead(values, summary, now = new Date()) {
  return {
    id: `lead-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now.toISOString(),
    source: 'vox-house-demo',
    name: values.name,
    phone: values.phone,
    city: values.city,
    role: values.role,
    roleLabel: values.roleLabel,
    note: values.note,
    consent: values.consent,
    design: {
      shareUrl: summary.shareUrl,
      surfaces: summary.items.map((it) => ({
        key: it.key, space: it.space, surface: it.surface,
        productId: it.productId, product: it.productName, finish: it.finish,
        selection: plain(it.selection),
        size: it.hasSize ? { w: it.size.w, h: it.size.h } : null,
        quantities: it.quantities.map(({ label, qty, unit }) => ({ label, qty, unit })),
      })),
      materials: summary.totals.map(({ label, qty, unit }) => ({ label, qty, unit })),
    },
  };
}

/* ====================================================================================
 * UI
 * ==================================================================================== */
let instances = 0;

/**
 * Add quote.css once per document (native ES modules: no CSS imports from JS).
 * Returns a promise that settles when the stylesheet has loaded (or failed, or 1.5 s passed),
 * so the panel can stay invisible for that moment instead of flashing unstyled.
 */
const stylesReady = new WeakMap();
function ensureStyles(doc) {
  if (stylesReady.has(doc)) return stylesReady.get(doc);
  const href = new URL('./quote.css', import.meta.url).href;
  let ready = null;
  for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
    if (link.dataset.voxQuote === '1' || link.href === href) ready = Promise.resolve(); // already on the page
  }
  if (!ready) {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.voxQuote = '1';
    ready = new Promise((resolve) => {
      link.addEventListener('load', resolve);
      link.addEventListener('error', resolve);
      doc.defaultView.setTimeout(resolve, 1500);
    });
    doc.head.append(link);
  }
  stylesReady.set(doc, ready);
  return ready;
}

async function copyText(doc, text, field) {
  const win = doc.defaultView;
  try {
    if (win.navigator.clipboard?.writeText && win.isSecureContext !== false) {
      await win.navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the legacy path */ }
  try {
    field.focus();
    field.select();
    field.setSelectionRange?.(0, text.length);
    return doc.execCommand('copy') === true;
  } catch {
    return false;
  }
}

function renderQty(doc, list, rows) {
  list.replaceChildren(...rows.map((q) => h(doc, 'li', { class: 'q-qty-row' },
    h(doc, 'span', { class: 'q-qty-n' }, q.qtyText, q.unit && h(doc, 'span', { class: 'q-qty-u' }, ` ${q.unit}`)),
    h(doc, 'span', { class: 'q-qty-l' }, q.label))));
}

export function mountQuote(container, api = {}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const e = (...a) => h(doc, ...a);
  const uid = `q${++instances}`;
  const stylesLoaded = ensureStyles(doc);

  let summary = summarizeDesign(null);
  let signature = null;
  let refreshCount = 0;
  let rows = [];
  let destroyed = false;
  const pending = new Map();   // surface key -> { size, timer }
  const timers = new Set();
  const later = (fn, ms) => {
    const t = win.setTimeout(() => { timers.delete(t); if (!destroyed) fn(); }, ms);
    timers.add(t);
    return t;
  };
  const cancel = (t) => { win.clearTimeout(t); timers.delete(t); };

  /* ---- status + screen-reader announcements ---- */
  const statusEl = e('p', { class: 'q-status', role: 'status' });
  const srEl = e('div', { class: 'q-vh', 'aria-live': 'polite' });
  let statusTimer = 0;
  let srTimer = 0;
  const say = (msg) => {
    statusEl.textContent = msg;
    cancel(statusTimer);
    if (msg) statusTimer = later(() => { statusEl.textContent = ''; }, 6000);
  };
  const announce = (msg) => {
    cancel(srTimer);
    srEl.textContent = '';
    if (msg) srTimer = later(() => { srEl.textContent = msg; }, 500); // after the next field has been read out
  };

  /* ---- estimator ---- */
  const countEl = e('p', { class: 'q-sub' });
  const spacesEl = e('div', { class: 'q-spaces' });
  const emptyEl = e('p', { class: 'q-empty', hidden: true }, 'Choose a finish for any surface in the house and its quantities will appear here.');
  const totalsList = e('ul', { class: 'q-qty q-qty-totals' });
  const totalsEl = e('section', { class: 'q-totals', 'aria-labelledby': `${uid}-totals` },
    e('h3', { class: 'q-h3', id: `${uid}-totals` }, 'Materials list'),
    totalsList);
  const priceEl = e('p', { class: 'q-price' },
    e('strong', null, 'Pricing on request.'),
    ' Quantities are estimates for this concept demo; VOX India or your dealer confirms the final numbers.');

  function buildRow(index) {
    const headId = `${uid}-s${index}`;
    const row = {
      surface: e('h4', { class: 'q-item-surface', id: headId }),
      area: e('span', { class: 'q-item-area' }),
      chip: e('span', { class: 'q-chip', 'aria-hidden': 'true', hidden: true }),
      finish: e('span', { class: 'q-item-finish-text' }),
      dims: e('div', { class: 'q-dims', role: 'group' }),
      qty: e('ul', { class: 'q-qty' }),
      note: e('p', { class: 'q-item-note', hidden: true }),
      labels: {},
      inputs: {},
    };
    for (const dim of ['w', 'h']) {
      const id = `${headId}-${dim}`;
      row.labels[dim] = e('label', { class: 'q-label', for: id });
      row.inputs[dim] = e('input', {
        class: 'q-input q-input-num', id, type: 'number', inputmode: 'decimal', step: SIZE_STEP,
        autocomplete: 'off', enterkeyhint: 'done',
        oninput: () => onSize(index, dim, false),
        onchange: () => onSize(index, dim, true),
      });
      row.dims.append(e('div', { class: 'q-dim' }, row.labels[dim], row.inputs[dim]));
      if (dim === 'w') row.dims.append(e('span', { class: 'q-times', 'aria-hidden': 'true' }, '×'));
    }
    row.el = e('article', { class: 'q-item', 'aria-labelledby': headId },
      e('div', { class: 'q-item-head' }, row.surface, row.area),
      e('p', { class: 'q-item-finish' }, row.chip, row.finish),
      row.dims, row.qty, row.note);
    return row;
  }

  function buildSpaces() {
    // keep focus on the same size field if the list is rebuilt while it is being edited
    const active = doc.activeElement;
    let focused = null;
    rows.forEach((row) => {
      for (const dim of ['w', 'h']) if (row.inputs[dim] === active) focused = { key: row.key, dim };
    });

    rows = summary.items.map((it, i) => Object.assign(buildRow(i), { key: it.key }));
    let i = 0;
    spacesEl.replaceChildren(...summary.spaces.map((space, s) => {
      const id = `${uid}-sp${s}`;
      return e('section', { class: 'q-space', 'aria-labelledby': id },
        e('h3', { class: 'q-h3 q-space-title', id }, space.label),
        space.items.map(() => rows[i++].el));
    }));

    if (focused) rows.find((r) => r.key === focused.key)?.inputs[focused.dim].focus();
  }

  function patchRow(row, it) {
    row.surface.textContent = it.surface;
    row.area.textContent = it.areaText;
    row.finish.textContent = it.finish;
    const hex = it.finishParts.find((p) => p.hex)?.hex;
    row.chip.hidden = !hex;
    if (hex) row.chip.style.backgroundColor = hex;
    row.dims.setAttribute('aria-label', `Size of ${it.surface}, ${it.space}, in metres`);
    for (const dim of ['w', 'h']) {
      const input = row.inputs[dim];
      row.labels[dim].textContent = `${it.dimLabels[dim]} (m)`;
      input.min = String(it.limits[dim][0]);
      input.max = String(it.limits[dim][1]);
      if (doc.activeElement !== input) input.value = fmtDim(it.size[dim]); // never fight the visitor's typing
    }
    renderQty(doc, row.qty, it.quantities);
    row.note.textContent = it.error;
    row.note.hidden = !it.error;
  }

  function onSize(index, dim, commit) {
    const it = summary.items[index];
    const row = rows[index];
    if (!it || !row) return;
    const input = row.inputs[dim];
    const [min, max] = it.limits[dim];
    const raw = input.value.trim() === '' ? NaN : Number(input.value);

    if (!Number.isFinite(raw)) {                       // empty or not a number
      if (commit) input.value = fmtDim(it.size[dim]);  // put the last good value back
      return;
    }
    if (!commit && (raw < min || raw > max)) return;   // still typing; wait for a usable value
    const value = commit ? snapSize(raw, [min, max]) : round(raw, 2);
    if (commit) {
      input.value = fmtDim(value);
      if (value !== round(raw, 2)) say(`${it.dimLabels[dim]} adjusted to ${fmtDim(value)} m (allowed ${min} to ${max} m, in 0.05 m steps).`);
    }

    let p = pending.get(it.key);
    if (!p) {
      const other = dim === 'w' ? 'h' : 'w';
      const base = Number.isFinite(it.size[other]) ? it.size[other] : positive(Number(row.inputs[other].value));
      p = { size: { [other]: base }, timer: 0 };
      pending.set(it.key, p);
    }
    p.size[dim] = value;
    cancel(p.timer);
    if (commit) flushSize(it.key);
    else p.timer = later(() => flushSize(it.key), 220); // debounce while typing / holding the spinner
  }

  function flushSize(key) {
    const p = pending.get(key);
    if (!p) return;
    cancel(p.timer);
    pending.delete(key);
    const { w, h: hgt } = p.size;
    if (!(w > 0 && hgt > 0)) return;
    const cur = summary.items.find((it) => it.key === key);
    if (cur && cur.size.w === w && cur.size.h === hgt) return;
    const before = refreshCount;
    try {
      api.setSize?.(key, { w, h: hgt });
    } catch (err) {
      console.warn('[quote] api.setSize failed:', err);
    }
    if (refreshCount === before) refresh(); // the shell normally calls refresh(); do it ourselves if it did not
  }

  /* ---- actions: WhatsApp, spec sheet, share ---- */
  const waLink = e('a', { class: 'q-btn q-btn-primary', target: '_blank', rel: 'noopener noreferrer', hidden: true },
    'Get a quote on WhatsApp', e('span', { class: 'q-vh' }, ' (opens WhatsApp in a new tab)'));
  const specBtn = e('button', { type: 'button', class: 'q-btn', onclick: onSpecSheet }, 'Spec sheet (PDF)');

  function onSpecSheet() {
    const how = openSpecSheet(summary, { title: 'VOX House design spec sheet', window: win });
    if (!how) say('The spec sheet could not be opened. Allow pop-ups for this page and try again.');
    else say('Spec sheet opened. Choose "Save as PDF" in the print dialog.');
  }

  const shareId = `${uid}-share`;
  const shareInput = e('input', {
    class: 'q-input q-share-url', id: shareId, type: 'text', readonly: true, spellcheck: 'false',
    onfocus: () => shareInput.select(),
  });
  const copyBtn = e('button', { type: 'button', class: 'q-btn', onclick: onCopy }, 'Copy link');
  const canShare = typeof win.navigator?.share === 'function';
  const shareBtn = canShare && e('button', { type: 'button', class: 'q-btn', onclick: onShare }, 'Share');
  const shareEl = e('div', { class: 'q-share' },
    e('label', { class: 'q-label', for: shareId }, 'Link that reopens this design'),
    shareInput,
    e('div', { class: 'q-share-btns' }, copyBtn, shareBtn));
  let copyTimer = 0;

  async function onCopy() {
    const url = summary.shareUrl;
    if (!url) return;
    const ok = await copyText(doc, url, shareInput);
    if (destroyed) return;
    if (ok) {
      copyBtn.textContent = 'Copied';
      cancel(copyTimer);
      copyTimer = later(() => { copyBtn.textContent = 'Copy link'; }, 2200);
      say('Link copied to the clipboard.');
    } else {
      shareInput.focus();
      shareInput.select();
      say('Could not copy automatically. The link is selected: copy it with Ctrl+C or the touch menu.');
    }
  }

  async function onShare() {
    if (!summary.shareUrl) return;
    try {
      await win.navigator.share({ title: 'My VOX House design', text: 'Take a look at the VOX House I designed.', url: summary.shareUrl });
    } catch (err) {
      if (err?.name !== 'AbortError') onCopy(); // sharing unavailable here: copy instead
    }
  }

  /* ---- callback lead form ---- */
  const fields = {};
  const dirty = new Set();
  let busy = false;
  let lastLead = null;

  function textField(name, label, tag, attrs, hint) {
    const id = `${uid}-${name}`;
    const hintId = hint ? `${id}-hint` : '';
    const input = e(tag, { class: 'q-input', id, name, 'aria-invalid': 'false', 'aria-describedby': hintId || null, ...attrs });
    const err = e('p', { class: 'q-err', id: `${id}-err`, hidden: true });
    fields[name] = { label, controls: [input], focusEl: input, err, hintId };
    return e('div', { class: 'q-field' },
      e('label', { class: 'q-label', for: id }, label, attrs.required ? null : e('span', { class: 'q-opt' }, ' (optional)')),
      hint && e('span', { class: 'q-hint', id: hintId }, hint),   // hint above the input so autofill popups do not cover it
      input, err);
  }

  const nameField = textField('name', 'Name', 'input',
    { type: 'text', autocomplete: 'name', required: true, maxlength: 80, enterkeyhint: 'next' });
  const phoneField = textField('phone', 'Mobile number', 'input',
    { type: 'tel', inputmode: 'tel', autocomplete: 'tel', required: true, maxlength: 20, enterkeyhint: 'next' },
    '10 digits, +91 optional');
  const cityField = textField('city', 'City', 'input',
    { type: 'text', autocomplete: 'address-level2', required: true, maxlength: 60, enterkeyhint: 'next' });
  const noteField = textField('note', 'Note', 'textarea', { rows: 3, maxlength: 500 });

  const roleInputs = ROLES.map((r, i) => e('input', {
    class: 'q-vh', type: 'radio', name: 'role', id: `${uid}-role-${r.id}`, value: r.id, checked: i === 0,
  }));
  const roleErr = e('p', { class: 'q-err', id: `${uid}-role-err`, hidden: true });
  fields.role = { label: 'I am a', controls: [], focusEl: roleInputs[0], err: roleErr, hintId: '' };
  const roleField = e('fieldset', { class: 'q-fieldset' },
    e('legend', { class: 'q-label' }, 'I am a'),
    e('div', { class: 'q-roles' }, ROLES.map((r, i) => e('label', { class: 'q-role', for: roleInputs[i].id },
      roleInputs[i], e('span', { class: 'q-role-chip' }, r.label)))),
    roleErr);

  const consentId = `${uid}-consent`;
  const consentInput = e('input', { class: 'q-check', type: 'checkbox', id: consentId, name: 'consent', required: true, 'aria-invalid': 'false' });
  const consentErr = e('p', { class: 'q-err', id: `${consentId}-err`, hidden: true });
  fields.consent = { label: 'Consent', controls: [consentInput], focusEl: consentInput, err: consentErr, hintId: '' };
  const consentField = e('div', { class: 'q-field' },
    e('div', { class: 'q-consent' }, consentInput,
      e('label', { for: consentId }, 'I agree that VOX India or its authorised dealer may contact me about this enquiry.')),
    consentErr);

  const submitBtn = e('button', { type: 'submit', class: 'q-btn q-btn-solid' }, 'Request a callback');
  const formStatus = e('p', { class: 'q-form-status', role: 'status' });
  const formTitleId = `${uid}-lead-title`;
  const form = e('form', { class: 'q-form', novalidate: true, 'aria-labelledby': formTitleId, onsubmit: onSubmit },
    e('p', { class: 'q-form-intro' }, 'Leave your details and a VOX India consultant can call you back about this design.'),
    nameField, phoneField, cityField, roleField, noteField, consentField, submitBtn, formStatus);

  const doneTitle = e('h4', { class: 'q-done-title' });
  const doneText = e('p', { class: 'q-done-text' });
  const doneHint = e('p', { class: 'q-done-text' });
  const forgetBtn = e('button', { type: 'button', class: 'q-btn', onclick: onForget }, 'Delete it from this browser');
  const againBtn = e('button', { type: 'button', class: 'q-btn', onclick: onAgain }, 'New request');
  const doneEl = e('div', { class: 'q-done', role: 'status', tabindex: '-1', hidden: true },
    doneTitle, doneText, doneHint, e('div', { class: 'q-done-btns' }, forgetBtn, againBtn));

  const leadEl = e('details', { class: 'q-lead' },
    e('summary', { class: 'q-lead-summary' },
      e('span', { class: 'q-h3', id: formTitleId }, 'Request a callback'),
      e('span', { class: 'q-chev', 'aria-hidden': 'true' })),
    e('div', { class: 'q-lead-body' }, form, doneEl));

  function setFieldError(name, msg) {
    const f = fields[name];
    f.err.textContent = msg ?? '';
    f.err.hidden = !msg;
    const describedBy = [f.hintId, msg ? f.err.id : ''].filter(Boolean).join(' ');
    for (const el of f.controls) {
      el.setAttribute('aria-invalid', msg ? 'true' : 'false');
      // the error is only referenced while it is shown, so it is not read out before it applies
      if (describedBy) el.setAttribute('aria-describedby', describedBy);
      else el.removeAttribute('aria-describedby');
    }
  }

  const readValues = () => ({
    name: fields.name.focusEl.value,
    phone: fields.phone.focusEl.value,
    city: fields.city.focusEl.value,
    role: roleInputs.find((r) => r.checked)?.value ?? '',
    note: fields.note.focusEl.value,
    consent: consentInput.checked,
  });

  // Validation timing: nothing while typing a fresh value; check when the visitor leaves an edited
  // field; once an error is showing, clear it as soon as the value is fixed; check everything on submit.
  function checkField(name, show) {
    if (!LEAD_FIELDS.includes(name)) return;
    const msg = validateLead(readValues()).errors[name];
    if (!msg) setFieldError(name, null);
    else if (show) {
      const wasShown = !fields[name].err.hidden;
      setFieldError(name, msg);
      if (!wasShown) announce(`${fields[name].label}: ${msg}`);
    }
  }
  form.addEventListener('input', (ev) => {
    const name = ev.target?.name;
    if (!name) return;
    dirty.add(name);
    formStatus.textContent = '';
    checkField(name, false);
  });
  // Pressing the submit button blurs the current field. Showing that field's error at that instant
  // would move the button from under the pointer and swallow the click, so skip the blur check
  // during the press; the submit handler validates everything anyway.
  let pressingSubmit = false;
  submitBtn.addEventListener('pointerdown', () => {
    pressingSubmit = true;
    later(() => { pressingSubmit = false; }, 0);
  });
  form.addEventListener('focusout', (ev) => {
    const name = ev.target?.name;
    if (name && dirty.has(name) && !pressingSubmit) checkField(name, true);
  });

  async function onSubmit(ev) {
    ev.preventDefault();
    if (busy) return;
    const { ok, errors, values } = validateLead(readValues());
    for (const name of LEAD_FIELDS) setFieldError(name, errors[name] ?? null);
    if (!ok) {
      const bad = LEAD_FIELDS.filter((n) => errors[n]);
      formStatus.textContent = bad.length === 1 ? 'Please fix the field marked above.' : `Please fix the ${bad.length} fields marked above.`;
      fields[bad[0]].focusEl.focus(); // focus reads the field together with its error
      return;
    }
    busy = true;
    submitBtn.disabled = true;
    formStatus.textContent = '';
    const lead = buildLead(values, summary);
    try {
      const result = await deliverLead(lead);
      try { api.onLead?.(lead); } catch (err) { console.warn('[quote] api.onLead failed:', err); }
      if (!destroyed) showDone(lead, result);
    } catch (err) {
      console.warn('[quote] lead delivery failed:', err);
      formStatus.textContent = 'Sorry, your request could not be sent. Please try again in a moment.';
    } finally {
      busy = false;
      submitBtn.disabled = false;
    }
  }

  function showDone(lead, result) {
    lastLead = lead;
    if (result.sent) {
      doneTitle.textContent = 'Request sent';
      doneText.textContent = `Thank you, ${lead.name}. Your details and design summary were sent to VOX India.`;
      doneHint.textContent = '';
    } else {
      doneTitle.textContent = 'Demo only: nothing was sent';
      doneText.textContent = result.stored
        ? `Thank you, ${lead.name}. This is a demo without a server, so VOX India has not received your request. Your details and design summary were saved only in this browser (local storage, "${LEADS_KEY}").`
        : `Thank you, ${lead.name}. This is a demo without a server, so VOX India has not received your request. This browser also blocked local storage, so nothing was saved.`;
      doneHint.textContent = waLink.hidden
        ? 'To reach VOX India for real, contact them directly.'
        : 'To reach VOX India for real, use the WhatsApp button above.';
    }
    doneHint.hidden = !doneHint.textContent;
    forgetBtn.hidden = !result.stored;
    form.hidden = true;
    doneEl.hidden = false;
    doneEl.focus();
  }

  function onForget() {
    if (lastLead && removeLead(lastLead.id)) {
      doneText.textContent = 'Deleted. Your details are no longer stored in this browser, and nothing was sent.';
      forgetBtn.hidden = true;
      doneEl.focus();
    } else {
      doneText.textContent = 'Could not delete automatically. Clear this site\'s data in your browser settings to remove it.';
    }
  }

  function onAgain() {
    form.reset();
    dirty.clear();
    for (const name of LEAD_FIELDS) setFieldError(name, null);
    formStatus.textContent = '';
    doneEl.hidden = true;
    form.hidden = false;
    fields.name.focusEl.focus();
  }

  /* ---- assemble ---- */
  const root = e('section', { class: 'q-root', 'aria-labelledby': `${uid}-title` },
    e('header', { class: 'q-head' },
      e('h2', { class: 'q-title', id: `${uid}-title` }, 'Estimate and quote'),
      countEl),
    emptyEl, spacesEl, totalsEl, priceEl,
    e('div', { class: 'q-actions' }, waLink, specBtn),
    shareEl, statusEl, leadEl, srEl);
  root.style.visibility = 'hidden';   // until quote.css has loaded: no flash of unstyled content
  stylesLoaded.then(() => { root.style.visibility = ''; });
  container.append(root);

  function refresh() {
    if (destroyed) return;
    refreshCount++;
    let design = null;
    try {
      design = api.getDesign?.();
    } catch (err) {
      console.warn('[quote] api.getDesign failed:', err);
    }
    summary = summarizeDesign(design);

    const sig = summary.items.map((it) => `${it.space}\u0001${it.key}`).join('\u0002');
    if (sig !== signature) {
      signature = sig;
      buildSpaces();
    }
    summary.items.forEach((it, i) => patchRow(rows[i], it));

    const n = summary.items.length;
    countEl.textContent = n
      ? `${n} ${n === 1 ? 'surface' : 'surfaces'} in ${summary.spaces.length} ${summary.spaces.length === 1 ? 'space' : 'spaces'}. Edit the sizes to match your home.`
      : 'No surfaces yet.';
    emptyEl.hidden = n > 0;
    renderQty(doc, totalsList, summary.totals);
    totalsEl.hidden = summary.totals.length === 0;
    specBtn.disabled = n === 0;

    const waUrl = buildWhatsAppUrl(api.contact?.whatsapp, buildWhatsAppMessage(summary));
    waLink.hidden = !waUrl;
    if (waUrl) waLink.href = waUrl;
    else waLink.removeAttribute('href');

    shareEl.hidden = !summary.shareUrl;
    if (shareInput.value !== summary.shareUrl) shareInput.value = summary.shareUrl;
  }

  function destroy() {
    destroyed = true;
    for (const t of timers) win.clearTimeout(t);
    timers.clear();
    pending.clear();
    root.remove();
  }

  refresh();
  return { refresh, destroy, getSummary: () => summary };
}
