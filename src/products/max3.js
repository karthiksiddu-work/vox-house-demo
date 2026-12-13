// Max-3 facade system, flat panel SXP 05.
// Source: "FACADE SYSTEM  MAX-3.pdf" (panel size, colours, trims, features, warranty).
// approx = not stated in the catalogue, estimated for this concept demo.

const COVER = 0.25;                   // 288 mm panel, 250 mm cover width
const LENGTHS = [3.05, 3.85];         // 3050 / 3850 mm
const TRIM_LEN = 3.05;                // all finishing profiles are 3050 mm

// Geometry of the installed face (metres), mirrored by MAX3 in blender/build_exterior.py, which pre-builds
// the boards for the exterior (SLATS_*_max3h / max3v). The 250 mm module is exact; the width
// and depth of the shadow joint are approx (the catalogue drawing does not dimension them).
export const PROFILE = { pitch: COVER, slat: 0.242, depth: 0.014, base: 0.004 };

// The six SXP 05 colours shown on catalogue pages 16-19. Hex values approx (judged from the installation
// photos; src/finish-colors.js overrides them when a measured colour exists).
// The Max-3 catalogue prints the last one as "Oak Winchester"; the brochure and the Fronto catalogue call
// the same decor "Winchester Oak", which is the name and id used across this app.
const COLORS = [
  { id: 'golden-oak', label: 'Golden Oak', hex: '#b27c42', wood: true },
  { id: 'honey-oak', label: 'Honey Oak', hex: '#c08c4c', wood: true, note: 'Thermoprint 2' },
  { id: 'winchester-oak', label: 'Winchester Oak', hex: '#8b643a', wood: true, note: 'Thermoprint 2' },
  { id: 'oak', label: 'Oak', hex: '#b08a5a', wood: true },
  { id: 'beech', label: 'Beech', hex: '#c4925e', wood: true },
  { id: 'ash', label: 'Ash', hex: '#c6ad85', wood: true },
];

const LAYOUTS = [
  { id: 'horizontal', label: 'Horizontal', note: 'Across the facade' },
  { id: 'vertical', label: 'Vertical', note: 'Floor to roof' },
];

const color = (id) => COLORS.find((c) => c.id === id) ?? COLORS[0];
const layout = (id) => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
const ceil = (v) => Math.ceil(v - 1e-9);
/** Stock length that covers a run with the least material. */
function panelLength(run) {
  const need = (len) => ceil(run / len) * len;
  return need(LENGTHS[0]) <= need(LENGTHS[1]) ? LENGTHS[0] : LENGTHS[1];
}

export default {
  id: 'max3',
  name: 'Max-3 facade panels',
  category: 'Facades',
  cover: COVER,
  options: [
    { key: 'color', label: 'Colour', type: 'swatch', groups: [{ label: 'Wood decors', items: COLORS }] },
    { key: 'layout', label: 'Installation', type: 'segment', items: LAYOUTS },
  ],
  defaults: { color: 'golden-oak', layout: 'horizontal' },

  /** Look up the full item object for an option value, e.g. item('color', 'beech'). */
  item(key, id) {
    return key === 'layout' ? layout(id) : color(id);
  },
  /** One-line name of a selection. */
  describe(sel) {
    return `Max-3 SXP 05 · ${color(sel.color).label} · ${layout(sel.layout).label.toLowerCase()}`;
  },
  /** Short spec lines for the info panel and spec sheet. */
  specs(sel) {
    return [
      'Flat panel SXP 05: 288 mm wide, 250 mm cover, lengths 3050 / 3850 mm',
      `${layout(sel.layout).label} installation on a standard substructure, click system with factory nail slots`,
      'Max-3 triple-extrusion: impact resistant (3 J at -20 °C and +23 °C), does not corrode',
      'Low weight 2.33 kg/m², reaction to fire D-s3,d0',
      'Maintenance-free, no painting; UV-resistant wood decor',
      '10-year product warranty',
    ];
  },
  /** Quantities for a surface of size {w, h} in metres (gross area, openings not deducted). */
  estimate(sel, size) {
    const horizontal = layout(sel.layout).id === 'horizontal';
    const run = horizontal ? size.w : size.h;          // along the boards
    const across = horizontal ? size.h : size.w;       // across the boards
    const len = panelLength(run);
    const pieces = ceil(run / len);
    const rows = ceil(across / COVER);
    const out = [
      { label: `Max-3 SXP 05 ${color(sel.color).label} ${Math.round(len * 1000)} × 250 mm`, qty: rows * pieces, unit: 'pcs' },
      { label: 'Starter trim SV 11, 3050 mm', qty: ceil(run / TRIM_LEN), unit: 'pcs' },
      { label: 'Connector SVP 15, 3050 mm (remaining edges)', qty: ceil((run + 2 * across) / TRIM_LEN), unit: 'pcs' },
    ];
    if (pieces > 1) {
      out.push({ label: 'Joint trim SVP 18, 3050 mm', qty: ceil(((pieces - 1) * across) / TRIM_LEN), unit: 'pcs' });
    }
    return out;
  },
};
