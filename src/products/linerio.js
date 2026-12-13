// Linerio slat panels. Reference implementation of the product descriptor contract.
// Source: "LINERIO SLAT PANELS.pdf" (dimensions, colour names, trims, warranty).
// approx = not stated in the catalogue, estimated for this concept demo.

const PANEL_W = 0.122;            // 122 mm, all lines
const LENGTHS = [2.65, 3.05];     // 2650 / 3050 mm

// slat / pitch are approx (profile drawings are not dimensioned in the catalogue); depth is exact.
export const LINES = {
  s: { label: 'S-Line', pitch: 0.0305, slat: 0.020, depth: 0.012, base: 0.003, thick: 12,
       note: 'Narrow slats, subtle accent', leftTrim: '28 × 12 mm', rightTrim: '35 × 12 mm' },
  m: { label: 'M-Line', pitch: 0.061, slat: 0.035, depth: 0.012, base: 0.003, thick: 12,
       note: 'Medium slats, fits any interior', leftTrim: '42 × 12 mm', rightTrim: '26 × 12 mm' },
  l: { label: 'L-Line', pitch: 0.122, slat: 0.055, depth: 0.021, base: 0.003, thick: 21,
       note: 'Deep slats, statement wall', leftTrim: '61 × 21 mm', rightTrim: '32 × 21 mm' },
};

// Colour names from the catalogue; hex values approx.
const COLORS = [
  { id: 'natural', label: 'Natural', hex: '#c8a57c', wood: true },
  { id: 'natural-black', label: 'Natural Black', hex: '#c8a57c', wood: true, base: '#17171a' },
  { id: 'mocca', label: 'Mocca', hex: '#8c6c50', wood: true },
  { id: 'chocolate', label: 'Chocolate', hex: '#4f382b', wood: true },
  { id: 'white', label: 'White', hex: '#eceae5' },
  { id: 'grey', label: 'Grey', hex: '#9b9c9c' },
  { id: 'anthracite', label: 'Anthracite', hex: '#3d4043' },
  { id: 'black', label: 'Black', hex: '#18181a' },
];

const color = (id) => COLORS.find((c) => c.id === id) ?? COLORS[0];
const panelLength = (h) => (h <= LENGTHS[0] ? LENGTHS[0] : LENGTHS[1]);

export default {
  id: 'linerio',
  name: 'Linerio slat panels',
  category: 'Wall panels',
  // Each option is rendered by the generic picker UI. type: 'segment' (few choices) or 'swatch'.
  options: [
    { key: 'line', label: 'Profile', type: 'segment',
      items: Object.entries(LINES).map(([id, l]) => ({ id, label: l.label, note: l.note })) },
    { key: 'color', label: 'Colour', type: 'swatch', groups: [{ label: '', items: COLORS }] },
  ],
  defaults: { line: 'm', color: 'natural-black' },

  /** Look up the full item object for an option value, e.g. item('color', 'mocca'). */
  item(key, id) {
    return key === 'line' ? { id, ...LINES[id] } : color(id);
  },
  /** One-line name of a selection. */
  describe(sel) {
    return `Linerio ${LINES[sel.line].label} · ${color(sel.color).label}`;
  },
  /** Short spec lines for the info panel and spec sheet. */
  specs(sel) {
    const l = LINES[sel.line];
    return [
      `Panel 2650 / 3050 × 122 × ${l.thick} mm`,
      `Trims: left ${l.leftTrim}, right ${l.rightTrim}`,
      'Glue-up installation, vertical, horizontal or diagonal',
      'Waterproof, lightweight, improves soundproofing',
      '2-year product warranty',
    ];
  },
  /** Quantities for a surface of size {w, h} in metres. */
  estimate(sel, size) {
    const l = LINES[sel.line];
    const len = panelLength(size.h);
    const rows = Math.ceil(size.h / len - 1e-9);
    const cols = Math.ceil(size.w / PANEL_W - 1e-9);
    const mm = Math.round(len * 1000);
    return [
      { label: `Linerio ${l.label} panel ${mm} × 122 mm`, qty: cols * rows, unit: 'pcs' },
      { label: `Left trim ${mm} mm`, qty: rows, unit: 'pcs' },
      { label: `Right trim ${mm} mm`, qty: rows, unit: 'pcs' },
    ];
  },
};
