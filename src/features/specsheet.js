// Printable A4 spec sheet for a VOX House design. No PDF library, no external resources:
// the sheet opens in a new window and the browser's own print dialog does "Save as PDF".
//
// Safety: all content is built with DOM APIs (createElement + text nodes). The only string that
// is ever parsed as HTML is SKELETON below, a constant with no data in it. It is written with
// document.write for two reasons: it puts the new window in standards mode (a bare about:blank
// is quirks mode), and document.open() cancels the asynchronous about:blank load that would
// otherwise wipe DOM-built content in some Firefox versions.

const SKELETON = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title></head><body></body></html>';

/**
 * Tiny element builder. Strings become text nodes, so nothing passed in is parsed as markup.
 * attrs: class, text (textContent), value (property), on<event> (listener), anything else -> attribute.
 */
export function h(doc, tag, attrs, ...kids) {
  const el = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'value') el.value = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid);
  }
  return el;
}

const SHEET_CSS = `
@page { size: A4; margin: 14mm 14mm 16mm; }
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; -webkit-text-size-adjust: 100%; }
body { margin: 0; background: #e6e3de; color: #141414;
  font: 10.5pt/1.45 system-ui, "Segoe UI", Roboto, Arial, sans-serif; }
h1, h2, h3, h4, .brand, th {
  font-family: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif;
  text-transform: uppercase; letter-spacing: .06em; margin: 0; }
p { margin: 0; }

.bar { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
  padding: 10px 16px; background: #141414; color: #f3f1ed; }
.bar-text { margin-right: auto; font-size: 10pt; }
.bar button { min-height: 44px; padding: 0 18px; border-radius: 8px; border: 1px solid #555; background: #242424;
  color: #f3f1ed; font: inherit; font-weight: 600; cursor: pointer; }
.bar button.primary { background: #e80808; border-color: #e80808; color: #fff; }
.bar button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

.sheet { width: 210mm; max-width: 100%; min-height: 297mm; margin: 16px auto 32px; padding: 14mm;
  background: #fff; box-shadow: 0 2px 18px rgba(0, 0, 0, .18); }

.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12mm;
  padding-bottom: 4mm; border-bottom: 2.5pt solid #141414; }
.brand { font-size: 22pt; font-weight: 700; line-height: 1; }
.brand-rule { display: block; width: 14mm; height: 2.5pt; margin-top: 2.5mm; background: #e80808; }
.top-right { text-align: right; }
h1 { font-size: 15pt; font-weight: 600; line-height: 1.1; }
.meta { margin-top: 1mm; color: #555; font-size: 9.5pt; }

.demo-note { margin-top: 4mm; padding: 2.5mm 3.5mm; border: 0.75pt solid #141414; border-left-width: 3pt;
  font-size: 9.5pt; }
.demo-note strong { font-weight: 700; }
.link { margin-top: 3mm; font-size: 9pt; color: #555; overflow-wrap: anywhere; }
.link a { color: #141414; }

.space { margin-top: 7mm; }
h2 { font-size: 12.5pt; font-weight: 600; padding-bottom: 1.2mm; border-bottom: 0.75pt solid #141414; }
.surface { margin-top: 4mm; padding-bottom: 4mm; border-bottom: 0.5pt solid #c9c5be; break-inside: avoid; page-break-inside: avoid; }
.surface:last-child { border-bottom: 0; padding-bottom: 0; }
.surface-head { display: flex; justify-content: space-between; align-items: baseline; gap: 6mm; }
h3 { font-size: 11.5pt; font-weight: 600; }
.prod { color: #555; font-size: 9.5pt; text-align: right; }

.kv { display: grid; grid-template-columns: 30mm 1fr; gap: 1mm 4mm; margin: 2.5mm 0 0; }
.kv dt { color: #555; font-size: 9.5pt; }
.kv dd { margin: 0; }
.chip { display: inline-block; width: 3.4mm; height: 3.4mm; margin-right: 1.8mm; vertical-align: -0.4mm;
  border: 0.5pt solid #777; border-radius: 50%; }

.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; margin-top: 3mm; }
h4 { font-size: 9.5pt; font-weight: 600; color: #555; margin-bottom: 1mm; }
ul { margin: 0; padding-left: 4.2mm; }
li { margin: 0 0 0.6mm; }
.none { color: #555; font-style: italic; }

table { width: 100%; border-collapse: collapse; font-size: 10pt; }
th { font-size: 9pt; font-weight: 600; color: #555; text-align: left; padding: 0 0 1mm; border-bottom: 0.5pt solid #777; }
td { padding: 1mm 0; border-bottom: 0.5pt solid #dedad3; vertical-align: top; }
tr:last-child td { border-bottom: 0; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; padding-left: 4mm; }
th.num { text-align: right; }
.unit { white-space: nowrap; padding-left: 2mm; color: #555; width: 1%; }

.totals { margin-top: 8mm; break-inside: avoid; page-break-inside: avoid; }
.totals table { margin-top: 2mm; }
.foot { margin-top: 8mm; padding-top: 3mm; border-top: 0.75pt solid #141414; color: #555; font-size: 8.5pt; }
.foot p + p { margin-top: 1mm; }

@media (max-width: 640px) {
  .sheet { padding: 6mm; margin: 0 auto; }
  .cols { grid-template-columns: 1fr; gap: 3mm; }
  .top { flex-direction: column; align-items: flex-start; gap: 3mm; }
  .top-right, .prod { text-align: left; }
  .surface-head { flex-direction: column; gap: 0; }
}
@media print {
  body { background: #fff; }
  .bar { display: none; }
  .sheet { width: auto; max-width: none; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  .cols { grid-template-columns: 1fr 1fr; gap: 8mm; }
  .top { flex-direction: row; align-items: flex-end; }
  .top-right, .prod { text-align: right; }
  .surface-head { flex-direction: row; }
  a { text-decoration: none; }
}
`;

const isHttpUrl = (s) => {
  try {
    const u = new URL(String(s));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

function qtyTable(doc, rows, headLabel) {
  const e = (...a) => h(doc, ...a);
  return e('table', null,
    e('thead', null, e('tr', null,
      e('th', { scope: 'col' }, headLabel),
      e('th', { scope: 'col', class: 'num' }, 'Qty'),
      e('th', { scope: 'col', class: 'unit' }, 'Unit'))),
    e('tbody', null, rows.map((q) => e('tr', null,
      e('td', null, q.label),
      e('td', { class: 'num' }, q.qtyText),
      e('td', { class: 'unit' }, q.unit)))));
}

/**
 * Build the spec sheet into `doc` (an empty document). `summary` is the object returned by
 * summarizeDesign() in quote.js. Exported separately from openSpecSheet so it can be tested.
 */
export function renderSpecSheet(doc, summary, opts = {}) {
  const e = (...a) => h(doc, ...a);
  const title = opts.title ?? 'VOX House design spec sheet';
  const date = opts.date instanceof Date ? opts.date : new Date();
  const dateText = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const items = summary?.items ?? [];
  const spaces = summary?.spaces ?? [];
  const totals = summary?.totals ?? [];

  doc.title = title;
  doc.head.append(
    e('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    e('style', { text: SHEET_CSS }),
  );

  const bar = e('div', { class: 'bar' },
    e('span', { class: 'bar-text' }, 'Choose "Save as PDF" in the print dialog to keep a copy.'),
    e('button', { type: 'button', class: 'primary', onclick: () => opts.onPrint?.() }, 'Print / Save as PDF'),
    opts.onClose && e('button', { type: 'button', onclick: () => opts.onClose() }, 'Close'));

  const sheet = e('main', { class: 'sheet' });

  sheet.append(
    e('header', { class: 'top' },
      e('div', null, e('div', { class: 'brand' }, 'VOX House'), e('span', { class: 'brand-rule' })),
      e('div', { class: 'top-right' },
        e('h1', null, 'Design spec sheet'),
        e('p', { class: 'meta' }, `${dateText} · ${items.length} ${items.length === 1 ? 'surface' : 'surfaces'}`))),
    e('p', { class: 'demo-note' },
      e('strong', null, 'Concept demo - quantities are estimates. '),
      'Confirm sizes on site and quantities with VOX India or an authorised dealer before ordering. Pricing on request.'),
  );

  if (summary?.shareUrl) {
    sheet.append(e('p', { class: 'link' }, 'Reopen this design: ',
      isHttpUrl(summary.shareUrl) ? e('a', { href: summary.shareUrl }, summary.shareUrl) : summary.shareUrl));
  }

  if (!items.length) sheet.append(e('p', { class: 'none', style: 'margin-top:8mm' }, 'No surfaces in this design yet.'));

  for (const space of spaces) {
    const section = e('section', { class: 'space' }, e('h2', null, space.label));
    for (const it of space.items) {
      const kv = e('dl', { class: 'kv' });
      const addRow = (k, ...v) => kv.append(e('dt', null, k), e('dd', null, ...v));
      addRow('Finish', it.finish);
      for (const part of it.finishParts) {
        let chip = null;
        if (part.hex) {
          chip = e('span', { class: 'chip' });
          chip.style.backgroundColor = part.hex; // CSSOM assignment of a validated #hex
        }
        addRow(part.label, chip, part.value);
      }
      addRow('Dimensions', it.hasSize
        ? `${it.dimLabels.w} ${it.wText} m × ${it.dimLabels.h} ${it.hText} m = ${it.areaText}`
        : 'Not specified');

      section.append(e('article', { class: 'surface' },
        e('div', { class: 'surface-head' },
          e('h3', null, it.surface),
          e('span', { class: 'prod' }, [it.productName, it.category].filter(Boolean).join(' · '))),
        kv,
        e('div', { class: 'cols' },
          e('div', null, e('h4', null, 'Specifications'),
            it.specs.length ? e('ul', null, it.specs.map((s) => e('li', null, s))) : e('p', { class: 'none' }, 'No specifications listed.')),
          e('div', null, e('h4', null, 'Estimated quantities'),
            it.quantities.length ? qtyTable(doc, it.quantities, 'Item') : e('p', { class: 'none' }, it.error || 'No estimate available.')))));
    }
    sheet.append(section);
  }

  if (totals.length) {
    sheet.append(e('section', { class: 'totals' },
      e('h2', null, 'Materials list - all surfaces'),
      qtyTable(doc, totals, 'Item')));
  }

  sheet.append(e('footer', { class: 'foot' },
    e('p', null, 'Concept demo. Quantities are computed estimates from the sizes shown above and are not an order, an offer or a quotation.'),
    e('p', null, 'No prices are included: pricing is on request from VOX India. Colours on screen and in print are approximate.')));

  doc.body.append(bar, sheet);
  return sheet;
}

function prepare(doc) {
  doc.open();
  doc.write(SKELETON); // constant, contains no data
  doc.close();
}

function printWindow(win) {
  try {
    win.focus();
    win.print();
  } catch (err) {
    console.warn('[specsheet] print failed', err);
  }
}

/**
 * Open the spec sheet in a new window and start the print dialog.
 * Must be called from a user gesture (click), otherwise pop-up blockers stop it.
 * If the pop-up is blocked anyway, falls back to printing from a hidden iframe.
 * Returns 'window', 'frame' or null (nothing could be opened).
 * opts: { title, date, print = true, window = globalThis.window }
 */
export function openSpecSheet(summary, opts = {}) {
  const host = opts.window ?? globalThis.window;
  const autoPrint = opts.print !== false;

  let win = null;
  try {
    win = host.open('', '_blank');
  } catch {
    win = null;
  }

  if (win && win.document) {
    try {
      prepare(win.document);
      renderSpecSheet(win.document, summary, {
        ...opts,
        onPrint: () => printWindow(win),
        onClose: () => win.close(),
      });
      if (autoPrint) host.setTimeout(() => { if (!win.closed) printWindow(win); }, 350);
      return 'window';
    } catch (err) {
      console.warn('[specsheet] could not build the sheet in a new window', err);
      try { win.close(); } catch { /* ignore */ }
    }
  }

  // Fallback: hidden iframe in the current page (no pop-up needed).
  try {
    const doc = host.document;
    const frame = h(doc, 'iframe', { title: 'Spec sheet (print)', 'aria-hidden': 'true', tabindex: '-1' });
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    doc.body.append(frame);
    const fwin = frame.contentWindow;
    prepare(fwin.document);
    renderSpecSheet(fwin.document, summary, { ...opts, onPrint: () => printWindow(fwin) });
    const cleanup = () => frame.remove();
    fwin.addEventListener('afterprint', () => host.setTimeout(cleanup, 500));
    host.setTimeout(cleanup, 10 * 60 * 1000); // safety net if afterprint never fires
    host.setTimeout(() => printWindow(fwin), 350);
    return 'frame';
  } catch (err) {
    console.warn('[specsheet] could not open the spec sheet', err);
    return null;
  }
}
