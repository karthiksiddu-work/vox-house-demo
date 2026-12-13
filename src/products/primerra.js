// Primerra SPC flooring, straight planks ("Wood Line").
// Source: "PRIMERRA FLOORING.pdf" and the all-product brochure.

const PLANK = { l: 1.2192, w: 0.1778 };                 // 1219.2 × 177.8 mm
const PLANK_AREA = PLANK.l * PLANK.w;                   // 0.2168 m²
const WASTAGE = 0.08;                                   // allowance for cuts (assumption, not from the catalogue)
const SKIRTING_LEN = 2.4;                               // Espumo skirting boards: 240 cm

// Box contents inferred from the brochure figures (10 planks = 23.33 sq ft, 8 planks = 18.66 sq ft).
const VARIANTS = {
  '4': { label: '4+1 mm', wear: '0.3 mm wear layer', warranty: '10-year residential warranty', planksPerBox: 10,
         note: 'Residential' },
  '5': { label: '5+1 mm', wear: '0.5 mm wear layer', warranty: '5-year commercial warranty', planksPerBox: 8,
         note: 'Commercial' },
};

// Textures are the catalogue's own decor photos (public/textures/primerra). Name-to-photo matching is
// certain for 7 decors and inferred from page order for Golden, Imperial, Western, Malt and Caramel Oak.
const img = (id) => `textures/primerra/${id}.jpg`;
const DECORS = [
  { id: 'nordic-oak', label: 'Nordic Oak', hex: '#7e7d71' },
  { id: 'oak-mist', label: 'Oak Mist', hex: '#989384' },
  { id: 'nature-oak', label: 'Nature Oak', hex: '#8f734b' },
  { id: 'caramel-oak', label: 'Caramel Oak', hex: '#90734b' },
  { id: 'malt-oak', label: 'Malt Oak', hex: '#775c44' },
  { id: 'western-oak', label: 'Western Oak', hex: '#7a6144' },
  { id: 'imperial-oak', label: 'Imperial Oak', hex: '#7a6248' },
  { id: 'walnut-oak', label: 'Walnut Oak', hex: '#7a6854' },
  { id: 'golden-oak', label: 'Golden Oak', hex: '#6e4a2f' },
  { id: 'cherry-oak', label: 'Cherry Oak', hex: '#865e49' },
  { id: 'concrete-oak', label: 'Concrete Oak', hex: '#686b6d' },
  { id: 'oak-ebony', label: 'Oak Ebony', hex: '#596061' },
].map((d) => ({ ...d, wood: true, image: img(d.id) }));

const decor = (id) => DECORS.find((d) => d.id === id) ?? DECORS[0];

export default {
  id: 'primerra',
  name: 'Primerra SPC flooring',
  category: 'Flooring',
  // real-world size covered by one decor photo (five plank rows), used to scale the texture
  photoSize: { w: 1.3, h: 0.86 },
  options: [
    { key: 'decor', label: 'Decor', type: 'swatch', groups: [{ label: '', items: DECORS }] },
    { key: 'variant', label: 'Thickness', type: 'segment',
      items: Object.entries(VARIANTS).map(([id, v]) => ({ id, label: v.label, note: v.note })) },
  ],
  defaults: { decor: 'nordic-oak', variant: '4' },

  item(key, id) {
    return key === 'variant' ? { id, ...VARIANTS[id] } : decor(id);
  },
  describe(sel) {
    return `Primerra ${decor(sel.decor).label} · SPC ${VARIANTS[sel.variant].label}`;
  },
  specs(sel) {
    const v = VARIANTS[sel.variant];
    return [
      'Plank 1219.2 × 177.8 mm, click-lock',
      `SPC core ${v.label} with 1 mm IXPE backing, ${v.wear}`,
      'Water, stain and termite resistant, AC6 wear rating',
      v.warranty,
    ];
  },
  estimate(sel, size) {
    const v = VARIANTS[sel.variant];
    const area = size.w * size.h;
    const boxArea = v.planksPerBox * PLANK_AREA;
    return [
      { label: `Primerra ${decor(sel.decor).label} ${v.label}, box of ${v.planksPerBox} (${boxArea.toFixed(2)} m²)`,
        qty: Math.ceil((area * (1 + WASTAGE)) / boxArea - 1e-9), unit: 'boxes' },
      { label: 'Espumo skirting board 2.4 m', qty: Math.ceil((2 * (size.w + size.h)) / SKIRTING_LEN - 1e-9), unit: 'pcs' },
    ];
  },
};
