// Welo ceiling & wall panels, SV(P) 22 (interior lamella panel, click system).
// Source: "WELO CEILING & WALL PANELS .pdf" (pages 5-8) and "VOX ALL PRODUCT BROCHURE.pdf" (pages 8, 13-14).
// approx = not stated in the catalogue, estimated for this concept demo.

const PANEL_W = 0.276;            // 276 mm (+/-2) total width
const COVER = 0.247;              // 247 mm (+/-1) cover width
const LENGTH = 3.05;              // 3050 mm
const TRIM_LEN = 3.05;            // all trims 3050 mm

// Lamella profile for the 3D view. The catalogue photo shows five lamellas per panel, so the pitch
// (cover / 5) is exact; lamella width and groove depth are approx (the section drawing is not
// dimensioned beyond the +/-12 mm panel thickness).
export const PROFILE = { pitch: COVER / 5, slat: 0.030, depth: 0.012, base: 0.003, lamellas: 5 };

// Colour names from the Welo catalogue (pages 6-7), confirmed by brochure page 8, column SV(P) 22,
// and page 14. Hex values are approx (judged from the catalogue, not measured); src/finish-colors.js
// overrides them when a measured colour exists.
const GROUPS = [
  { label: 'Wood-like decors', items: [
    { id: 'polar-oak', label: 'Polar Oak', hex: '#cdc6b6', wood: true },
    { id: 'balance-oak', label: 'Balance Oak', hex: '#a8957b', wood: true },
    { id: 'golden-oak', label: 'Golden Oak', hex: '#b27c42', wood: true },
    { id: 'oak-winchester', label: 'Oak Winchester', hex: '#8b643a', wood: true },
    { id: 'walnut', label: 'Walnut', hex: '#5d4232', wood: true },
    { id: 'dark-mahogany', label: 'Dark Mahogany', hex: '#4a2b21', wood: true },
  ] },
  { label: 'Monocolours', items: [
    { id: 'buttercream', label: 'Buttercream', hex: '#e9d9b1' },
    { id: 'light-olive', label: 'Light Olive', hex: '#a9a88b' },
    { id: 'graphite', label: 'Graphite', hex: '#4b4e51' },
  ] },
];
const ALL = GROUPS.flatMap((g) => g.items);
const color = (id) => ALL.find((c) => c.id === id) ?? ALL[0];

export default {
  id: 'welo',
  name: 'Welo ceiling & wall panels',
  category: 'Ceilings & wall panels',
  cover: COVER,
  profile: PROFILE,
  options: [{ key: 'color', label: 'Colour', type: 'swatch', groups: GROUPS }],
  defaults: { color: 'balance-oak' },

  /** Look up the full item object for an option value, e.g. item('color', 'walnut'). */
  item(_key, id) {
    return color(id);
  },
  /** One-line name of a selection. */
  describe(sel) {
    return `Welo SV(P) 22 · ${color(sel.color).label}`;
  },
  /** Short spec lines for the info panel and spec sheet. */
  specs() {
    return [
      'Panel SV(P) 22: 3050 × 276 mm, 247 mm cover width',
      'Lamella profile with a matt digital-print finish',
      'Click system, horizontal or vertical installation, colour-matched trims',
      'Interior ceilings and walls only; moisture and termite proof',
      '10-year product warranty',
    ];
  },
  /**
   * Quantities for a surface of size {w, h} in metres. Assumption: the panels run along h (the
   * lamella direction), so w is covered at 247 mm per panel and every run longer than 3050 mm is
   * made of several panels joined with the SV(P) 18 joint trim. J-trim goes around the perimeter.
   */
  estimate(_sel, size) {
    const cols = Math.ceil(size.w / COVER - 1e-9);
    const perRun = Math.ceil(size.h / LENGTH - 1e-9);
    const out = [
      { label: 'Welo SV(P) 22 panel 3050 × 276 mm (247 mm cover)', qty: cols * perRun, unit: 'pcs' },
      { label: 'J-trim SV(P) 15, 3050 mm', qty: Math.ceil((2 * (size.w + size.h)) / TRIM_LEN - 1e-9), unit: 'pcs' },
    ];
    if (perRun > 1) {
      out.push({ label: 'Joint trim SV(P) 18, 3050 mm',
        qty: (perRun - 1) * Math.ceil(size.w / TRIM_LEN - 1e-9), unit: 'pcs' });
    }
    return out;
  },
};

export { PANEL_W, COVER, LENGTH };
