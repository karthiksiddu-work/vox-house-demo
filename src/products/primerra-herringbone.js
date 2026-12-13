// Primerra Herringbone SPC flooring.
// Source: "PRIMERRA FLOORING.pdf" (pages 25-35) and "VOX ALL PRODUCT BROCHURE.pdf" (pages 19-20).

export const PLANK = { l: 0.65, w: 0.15 };              // 650 × 150 mm
const PLANK_AREA = PLANK.l * PLANK.w;                   // 0.0975 m²
// Cutting allowance: herringbone loses a triangle off every plank that meets a wall. 12 % is a
// common planning figure; it is an assumption, not a catalogue value.
const WASTAGE = 0.12;
const SKIRTING_LEN = 2.4;                               // Espumo skirting boards: 240 cm

// The six herringbone decors (catalogue pages 27-33). The catalogue has no flat, tileable photo of
// the herringbone planks, so the 3D floor is laid from the straight-plank photo of the same decor
// name (public/textures/primerra); hex values are the average colour of those photos.
const img = (id) => `textures/primerra/${id}.jpg`;
const DECORS = [
  { id: 'golden-oak', label: 'Golden Oak', hex: '#6e4a2f' },
  { id: 'imperial-oak', label: 'Imperial Oak', hex: '#7a6248' },
  { id: 'malt-oak', label: 'Malt Oak', hex: '#775c44' },
  { id: 'nature-oak', label: 'Nature Oak', hex: '#8f734b' },
  { id: 'nordic-oak', label: 'Nordic Oak', hex: '#7e7d71' },
  { id: 'walnut-oak', label: 'Walnut Oak', hex: '#7a6854' },
].map((d) => ({ ...d, wood: true, image: img(d.id) }));

const decor = (id) => DECORS.find((d) => d.id === id) ?? DECORS[0];

export default {
  id: 'primerra-herringbone',
  name: 'Primerra Herringbone SPC flooring',
  category: 'Flooring',
  plank: PLANK,
  wastage: WASTAGE,
  options: [
    { key: 'decor', label: 'Decor', type: 'swatch', groups: [{ label: '', items: DECORS }] },
  ],
  defaults: { decor: 'nature-oak' },

  /** Look up the full item object for an option value, e.g. item('decor', 'malt-oak'). */
  item(_key, id) {
    return decor(id);
  },
  /** One-line name of a selection. */
  describe(sel) {
    return `Primerra Herringbone · ${decor(sel.decor).label}`;
  },
  /** Short spec lines for the info panel and spec sheet. */
  specs() {
    return [
      'Plank 650 × 150 mm, laid as herringbone from A and B planks',
      'SPC core 4+1 mm with 1 mm IXPE backing, 0.3 mm wear layer',
      'Unilin herringbone click lock',
      'Water, stain and termite resistant, AC6 wear rating',
      '10-year residential warranty',
    ];
  },
  /**
   * Quantities for a floor of size {w, h} in metres: planks from the area plus a 12 % cutting
   * allowance, split evenly into A (left) and B (right) planks, and skirting for the perimeter.
   */
  estimate(sel, size) {
    const area = size.w * size.h;
    const pairs = Math.ceil((area * (1 + WASTAGE)) / (2 * PLANK_AREA) - 1e-9);
    const name = `Primerra Herringbone ${decor(sel.decor).label}`;
    const pct = Math.round(WASTAGE * 100);
    return [
      { label: `${name}, plank A 650 × 150 mm (incl. ${pct}% cutting allowance)`, qty: pairs, unit: 'pcs' },
      { label: `${name}, plank B 650 × 150 mm (incl. ${pct}% cutting allowance)`, qty: pairs, unit: 'pcs' },
      { label: 'Espumo skirting board 2.4 m', qty: Math.ceil((2 * (size.w + size.h)) / SKIRTING_LEN - 1e-9), unit: 'pcs' },
    ];
  },
};
