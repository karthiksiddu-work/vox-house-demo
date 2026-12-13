// Infratop ceiling / soffit panels, SV(P) 08.
// Source: "VOX ALL PRODUCT BROCHURE.pdf" pages 8-12 (the Infratop catalogue's text layer is unreadable).
// Colours offered for SV(P) 08 per the brochure's page 8 table (Light Oak, Honey Oak and Anthracite Grey
// are listed for other panels, not Infratop). hex values are fallbacks; src/finish-colors.js has measured ones.

const COVER = 0.3;                    // 340 mm panel, 300 mm cover width
const LENGTHS = [3.05, 3.85];         // 3050 / 3850 mm
const TRIM_LEN = 3.05;

const GROUPS = [
  { label: 'Nature collection', items: [
    { id: 'golden-oak', label: 'Golden Oak', hex: '#b27c42', wood: true },
    { id: 'tyrol-pine', label: 'Tyrol Pine', hex: '#d3b687', wood: true },
    { id: 'polar-oak', label: 'Polar Oak', hex: '#cfc9ba', wood: true },
    { id: 'balance-oak', label: 'Balance Oak', hex: '#a68f71', wood: true },
    { id: 'oak', label: 'Oak', hex: '#b08a5a', wood: true },
    { id: 'winchester-oak', label: 'Winchester Oak', hex: '#8b643a', wood: true },
    { id: 'burma-teak', label: 'Burma Teak', hex: '#9a6b3e', wood: true },
    { id: 'classic-chestnut', label: 'Classic Chestnut', hex: '#7b4c2e', wood: true },
    { id: 'walnut', label: 'Walnut', hex: '#5d4232', wood: true },
    { id: 'rosewood', label: 'Rosewood', hex: '#6b3c2c', wood: true },
    { id: 'dark-mahogany', label: 'Dark Mahogany', hex: '#4a2b21', wood: true },
    { id: 'basalt-oak', label: 'Basalt Oak', hex: '#6c6961', wood: true },
  ] },
  { label: 'Unicolour collection', items: [
    { id: 'white', label: 'White', hex: '#f1f0ec' },
    { id: 'buttercream', label: 'Buttercream', hex: '#e9d9b1' },
    { id: 'light-olive', label: 'Light Olive', hex: '#a9a88b' },
    { id: 'brown', label: 'Brown', hex: '#4c3b31' },
    { id: 'graphite', label: 'Graphite', hex: '#4b4e51' },
    { id: 'black', label: 'Black', hex: '#1c1c1d' },
  ] },
];
const ALL = GROUPS.flatMap((g) => g.items);
const color = (id) => ALL.find((c) => c.id === id) ?? ALL[0];

export default {
  id: 'infratop',
  name: 'Infratop ceiling',
  category: 'Ceilings',
  cover: COVER,
  options: [{ key: 'color', label: 'Colour', type: 'swatch', groups: GROUPS }],
  defaults: { color: 'golden-oak' },

  item(_key, id) {
    return color(id);
  },
  describe(sel) {
    return `Infratop SV(P) 08 · ${color(sel.color).label}`;
  },
  specs() {
    return [
      'Panel 340 mm wide, 300 mm cover, lengths 3050 / 3850 mm',
      'Concealed click fixing on a standard substructure',
      'For interior ceilings and exterior soffits',
      'Connex end-to-end joint and Fire Shield (B-s3,d0) versions on order',
    ];
  },
  /** size.w = across the panels, size.h = along the panels (metres). */
  estimate(sel, size) {
    const len = size.h <= LENGTHS[0] ? LENGTHS[0] : LENGTHS[1];
    const pieces = Math.ceil(size.h / len - 1e-9);
    const rows = Math.ceil(size.w / COVER - 1e-9);
    return [
      { label: `Infratop SV(P) 08 ${color(sel.color).label} ${Math.round(len * 1000)} mm`, qty: rows * pieces, unit: 'pcs' },
      { label: 'J-trim SV(P) 15, 3050 mm (perimeter)', qty: Math.ceil((2 * (size.w + size.h)) / TRIM_LEN - 1e-9), unit: 'pcs' },
    ];
  },
};
