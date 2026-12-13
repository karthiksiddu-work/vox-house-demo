// Fronto slat panels, regular (classic lamella) shape: SXP 06 outdoors, SV(P) 06 indoors.
// Source: "FRONTO SLAT PANELS.pdf" (panel size, colour names per collection, trims, weights, warranty).
// approx = not stated in the catalogue, estimated for this concept demo.
// Not modelled: the asymmetric shape SV(P) 24 (277 mm / 249 mm cover), which the catalogue lists for indoor use.

const COVER = 0.25;                   // 283 mm panel, 250 mm cover width
const LENGTH = 3.05;                  // 3050 mm
const TRIM_LEN = 3.05;

// Lamella geometry (metres), mirrored by FRONTO in blender/build_exterior.py, which pre-builds the lamellas
// for the exterior (SLATS_*_frontov / frontoh). The product photo shows four lamellas per panel, so the
// 62.5 mm pitch follows from the 250 mm cover; lamella width, groove width and depth are approx.
export const PROFILE = { pitch: COVER / 4, slat: 0.043, depth: 0.022, base: 0.003 };

// Colour names per collection from catalogue pages 22-27. Hex values approx (src/finish-colors.js overrides
// them when a measured colour exists), except Anthracite Grey, which the catalogue gives as close to RAL 7016.
// `base` = colour of the groove for the V-Black collection (dark grouting). `code` = outdoor / indoor codes.
const WOOD = [
  { id: 'golden-oak', label: 'Golden Oak', hex: '#b27c42', wood: true },
  { id: 'honey-oak', label: 'Honey Oak', hex: '#c08c4c', wood: true },
  { id: 'oak', label: 'Oak', hex: '#b08a5a', wood: true },
  { id: 'winchester-oak', label: 'Winchester Oak', hex: '#8b643a', wood: true },
  { id: 'walnut', label: 'Walnut', hex: '#5d4232', wood: true },
  { id: 'polar-oak', label: 'Polar Oak', hex: '#cfc9ba', wood: true },
].map((c) => ({ ...c, code: 'SXP 06', indoorCode: 'SVP 06' }));

const V_BLACK = [
  { id: 'golden-oak-v-black', label: 'Golden Oak V-Black', hex: '#b27c42', wood: true },
  { id: 'oak-v-black', label: 'Oak V-Black', hex: '#b08a5a', wood: true },
  { id: 'light-oak-v-black', label: 'Light Oak V-Black', hex: '#c9aa7b', wood: true },
  { id: 'walnut-v-black', label: 'Walnut V-Black', hex: '#5d4232', wood: true },
].map((c) => ({ ...c, base: '#1b1b1d', code: 'SXP 06', indoorCode: 'SVP 06' }));

const UNIFORM = [
  { id: 'buttercream', label: 'Buttercream', hex: '#e9d9b1', code: 'SX 06', indoorCode: 'SV 06' },
  { id: 'light-olive', label: 'Light Olive', hex: '#a9a88b', code: 'SX 06', indoorCode: 'SV 06' },
  // SV 06 only: the catalogue says to use it indoors or outside in shaded places such as a soffit.
  { id: 'anthracite-grey', label: 'Anthracite Grey', hex: '#383e42', code: 'SV 06', indoorCode: 'SV 06',
    shadeOnly: true, note: 'Shaded locations only' },
];

const GROUPS = [
  { label: 'Wood decors', items: WOOD },
  { label: 'V-Black (dark groove)', items: V_BLACK },
  { label: 'Uniform decors', items: UNIFORM },
];
const ALL = GROUPS.flatMap((g) => g.items);

const LAYOUTS = [
  { id: 'vertical', label: 'Vertical', note: 'Modern, elegant' },
  { id: 'horizontal', label: 'Horizontal', note: 'Calm rhythm' },
];

const color = (id) => ALL.find((c) => c.id === id) ?? ALL[0];
const layout = (id) => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
const ceil = (v) => Math.ceil(v - 1e-9);

export default {
  id: 'fronto',
  name: 'Fronto slat panels',
  category: 'Facades',
  cover: COVER,
  options: [
    { key: 'color', label: 'Colour', type: 'swatch', groups: GROUPS },
    { key: 'layout', label: 'Installation', type: 'segment', items: LAYOUTS },
  ],
  defaults: { color: 'golden-oak', layout: 'vertical' },

  /** Look up the full item object for an option value, e.g. item('color', 'walnut-v-black'). */
  item(key, id) {
    return key === 'layout' ? layout(id) : color(id);
  },
  /** One-line name of a selection. */
  describe(sel) {
    const c = color(sel.color);
    return `Fronto ${c.code} · ${c.label} · ${layout(sel.layout).label.toLowerCase()}`;
  },
  /** Short spec lines for the info panel and spec sheet. */
  specs(sel) {
    const c = color(sel.color);
    const lines = [
      'Lamella panel 283 mm wide, 250 mm cover, length 3050 mm',
      c.shadeOnly
        ? 'Code SV 06: for interiors, or outside in shaded places such as a soffit (very dark dye, close to RAL 7016)'
        : `Code ${c.code} for outdoor use (Max-3 technology, 2.37 kg/m²); ${c.indoorCode} for interiors (2.23 kg/m²)`,
      `${layout(sel.layout).label} installation on wall or soffit, click system with pre-punched mounting holes`,
      'Deep shadow joints between the lamellas; hurricane-resistant lock',
      'Waterproof, maintenance-free, 100% recyclable; reaction to fire D-s3,d0',
      '10-year product warranty',
    ];
    if (c.base) lines.splice(1, 0, 'V-Black collection: dark grouting deepens the 3D effect');
    return lines;
  },
  /** Quantities for a surface of size {w, h} in metres (gross area, openings not deducted). */
  estimate(sel, size) {
    const c = color(sel.color);
    const vertical = layout(sel.layout).id === 'vertical';
    const run = vertical ? size.h : size.w;            // along the lamellas
    const across = vertical ? size.w : size.h;         // across the lamellas
    const pieces = ceil(run / LENGTH);
    const rows = ceil(across / COVER);
    const out = [
      { label: `Fronto ${c.code} ${c.label} 3050 × 250 mm`, qty: rows * pieces, unit: 'pcs' },
      { label: 'Starter trim SV 11, 3050 mm', qty: ceil(run / TRIM_LEN), unit: 'pcs' },
      { label: 'J-trim SV(P) 15, 3050 mm (remaining edges)', qty: ceil((run + 2 * across) / TRIM_LEN), unit: 'pcs' },
    ];
    if (pieces > 1) {
      out.push({ label: 'Joint trim SV(P) 18, 3050 mm', qty: ceil(((pieces - 1) * across) / TRIM_LEN), unit: 'pcs' });
    }
    return out;
  },
};
