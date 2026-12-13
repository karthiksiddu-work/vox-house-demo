// Exterior: the house in its compound. Max-3 / Fronto cladding on the upper volume, an Infratop soffit
// under the cantilever, a Fronto / Max-3 accent strip beside the entrance door.
// Model: blender/build_exterior.py -> public/models/exterior.glb. Blender (x, y, z) -> three (x, z, -y).
// The house front faces +z (the garden); the gate and the street are at z = 11.
//
// Lighting: when the scene has been baked (blender/bake_light.py), all light comes from Cycles lightmaps
// and the engine swaps them, the sky and the reflection probe per mood - this file then adds no lights.
// Without a bake it falls back to a simple real-time rig so the space is still usable ("preview lighting").
//
// Cladding: every product / direction combination is a mesh of its own in the model
// (SLATS_<surface>_<max3h|max3v|frontov|frontoh>), each with its own lightmap; choosing a product or a
// laying direction shows one of them and recolours it. Nothing is generated at run time.
import * as THREE from 'three';
import products from '../products/index.js';
import { finishHex } from '../lib/finish.js';
import { finishTexture, panelTexture } from '../textures.js';

// Mirrors of the numbers in blender/build_exterior.py
const SLAT_UV = { w: 0.32, h: 1.7 };            // metres per UV unit on the cladding meshes (clad() in the generator)
const FACADE = { w: 6.8 + 9.0 + 9.0, h: 3.05 }; // front + left + right face, gross (windows not deducted)
const ACCENT = { w: 1.25, h: 3.0 };
const SOFFIT = { w: 6.8, d: 1.97 };
const VARIANTS = ['max3h', 'max3v', 'frontov', 'frontoh'];
const SUN = [0.555, 0.742, 0.377];              // towards the sun of the day sky (three.js axes)

const variantOf = (productId, layout) => `${productId === 'fronto' ? 'fronto' : 'max3'}${layout === 'vertical' ? 'v' : 'h'}`;

export default {
  id: 'exterior',
  label: 'Exterior',
  order: 0,

  async create(ctx) {
    const group = new THREE.Group();
    group.name = 'space_exterior';
    const model = await ctx.loadModel('exterior.glb');
    group.add(model);
    model.updateMatrixWorld(true);
    const baked = !!model.userData.lighting;

    const named = {};
    const materials = {};
    const allMaterials = new Set();
    model.traverse((o) => {
      if (o.name) named[o.name] = o;
      if (o.isMesh) { materials[o.material.name] = o.material; allMaterials.add(o.material); }
    });
    const at = (name) => named[name].getWorldPosition(new THREE.Vector3()).toArray();

    // window and railing glass: see-through, reflecting the sky
    for (const [name, opacity] of [['glass', 0.34], ['glass_railing', 0.16]]) {
      const m = materials[name];
      if (m) Object.assign(m, { transparent: true, opacity, transmission: 0, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
    }
    // leaf cards: cut out, not blended (blended leaves sort wrongly against each other)
    for (const m of allMaterials) {
      if (m.transparent && m.map && !m.name.startsWith('glass')) Object.assign(m, { transparent: false, alphaTest: 0.5, depthWrite: true });
    }
    materials.glass?.color.set('#8fa3ad');
    for (const [n, o] of Object.entries(named)) {
      if (n.startsWith('LED_') || n.startsWith('LAMP_') || n.includes('glass')) o.traverse((m) => { m.castShadow = false; });
    }

    // ---- cladding: one pre-built mesh per product and laying direction, shown one at a time ---------
    const cladding = {};
    for (const surface of ['facade', 'accent']) {
      cladding[surface] = {};
      for (const key of VARIANTS) {
        const obj = named[`SLATS_${surface}_${key}`];
        if (!obj) continue;
        const mats = { face: new Set(), base: new Set() };
        obj.traverse((m) => {
          if (m.isMesh) (m.material.name.startsWith('slat_base') ? mats.base : mats.face).add(m.material);
        });
        cladding[surface][key] = { obj, mats };
      }
    }
    const trim = materials.facade_trim;
    const groove = new THREE.Color();
    function setCladding(surface, productId, sel) {
      const p = products[productId];
      if (!p) return;
      const item = p.item('color', sel.color ?? p.defaults.color);
      const want = variantOf(productId, sel.layout ?? p.defaults.layout);
      const tex = finishTexture(productId, item, ctx.maxAniso, SLAT_UV);
      const hex = finishHex(productId, item);
      // groove: the dark back of the V-Black decors, otherwise the board colour (the bake darkens it)
      groove.set(item.base ?? hex);
      if (!baked && !item.base) groove.multiplyScalar(0.4);
      for (const [key, v] of Object.entries(cladding[surface])) {
        v.obj.visible = key === want;
        if (!v.obj.visible) continue;
        for (const m of v.mats.face) {
          m.map = tex;
          m.color.set(tex ? '#ffffff' : hex);
          m.roughness = item.wood ? 0.62 : 0.5;
          m.needsUpdate = true;
        }
        for (const m of v.mats.base) { m.map = null; m.color.copy(groove); m.needsUpdate = true; }
      }
      if (surface === 'facade' && trim) trim.color.set(hex);       // outside-corner trims come in the decor
    }

    // ---- soffit: the model's placeholder material, edited in place -----------------------------------
    const soffitMat = named.SURF_soffit.material;
    soffitMat.roughness = 0.58;
    function setSoffit(sel) {
      const p = products.infratop;
      if (!p) return;
      const item = p.item('color', sel.color ?? p.defaults.color);
      // 300 mm cover per panel, each panel reading as three boards; panels run front to back
      soffitMat.map = panelTexture('infratop', item, finishHex('infratop', item),
        { cover: p.cover, boards: 3, surfW: SOFFIT.w, surfL: SOFFIT.d, anisotropy: ctx.maxAniso });
      soffitMat.color.set('#ffffff');
      soffitMat.needsUpdate = true;
    }

    // ---- preview lighting, only when the scene has not been baked -------------------------------------
    let previewMood = () => {};
    if (!baked) {
      const hemi = new THREE.HemisphereLight('#dbe8ff', '#7d7566', 0.7);
      const sun = new THREE.DirectionalLight('#fff3e0', 3);
      sun.position.set(SUN[0] * 30, SUN[1] * 30, SUN[2] * 30);
      sun.target.position.set(0, 2, 0);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14, near: 5, far: 60 });
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.03;
      const porch = new THREE.SpotLight('#ffdfb5', 0, 9, 1.05, 0.7, 1.5);
      porch.position.set(...at('ANCHOR_spot_1'));
      porch.target.position.set(porch.position.x, 0, porch.position.z);
      const wash = new THREE.PointLight('#ffdfb5', 0, 9, 1.6);      // stands in for the facade LED lines
      wash.position.set(1.8, 4.9, 4.2);
      group.add(hemi, sun, sun.target, porch, porch.target, wash);
      const emitters = [...allMaterials].filter((m) => m.userData?.emit_color);
      previewMood = (id) => {
        const day = id === 'day';
        hemi.intensity = day ? 0.7 : id === 'evening' ? 0.3 : 0.12;
        hemi.color.set(day ? '#dbe8ff' : '#5a6a9a');
        hemi.groundColor.set(day ? '#7d7566' : '#3b3a44');
        sun.visible = day;
        porch.intensity = id === 'evening' ? 30 : id === 'led' ? 8 : 0;
        wash.intensity = id === 'led' ? 14 : 0;
        for (const m of emitters) {
          m.emissive.setRGB(...m.userData.emit_color, THREE.SRGBColorSpace);
          m.emissiveIntensity = Math.min(m.userData[`emit_${id}`] ?? 0, 4);
        }
      };
    }

    // Baked: exposure as in the Cycles previews of the generator (0, +2 and +2.6 stops). The sky image is
    // not tone-mapped and so ignores the exposure: it is lifted separately at night, by less than the
    // exposure so that the dusk and night skies stay darker than the lit house.
    const MOODS = {
      day: { background: '#bcd6f2', exposure: baked ? 1.3 : 1.0, envIntensity: baked ? 1 : 0.35 },
      evening: { background: '#27304f', exposure: baked ? 4.0 : 1.1, envIntensity: baked ? 1 : 0.12, backgroundIntensity: baked ? 2.2 : 1 },
      led: { background: '#0b1020', exposure: baked ? 6.0 : 1.2, envIntensity: baked ? 1 : 0.08, backgroundIntensity: baked ? 5 : 1 },
    };

    const surfaces = [
      { id: 'facade', label: 'Facade', products: ['max3', 'fronto'],
        default: { product: 'max3', selection: { color: 'winchester-oak', layout: 'horizontal' } },
        hotspot: [2.4, 5.2, 2.05], size: { w: FACADE.w, h: FACADE.h },
        pickNames: [...VARIANTS.map((k) => `SLATS_facade_${k}`), 'M_facade_trim'] },
      { id: 'soffit', label: 'Soffit', products: ['infratop'],
        default: { product: 'infratop', selection: { color: 'winchester-oak' } },
        hotspot: [3.6, 3.29, 1.0], size: { w: SOFFIT.w, h: SOFFIT.d },
        pickNames: ['SURF_soffit'] },
      { id: 'accent', label: 'Entrance accent', products: ['fronto', 'max3'],
        default: { product: 'fronto', selection: { color: 'walnut-v-black', layout: 'vertical' } },
        hotspot: [-0.475, 1.7, 0.03], size: { w: ACCENT.w, h: ACCENT.h },
        pickNames: VARIANTS.map((k) => `SLATS_accent_${k}`) },
    ];

    function apply(surfaceId, productId, selection) {
      if (surfaceId === 'soffit') setSoffit(selection);
      else if (surfaceId === 'facade' || surfaceId === 'accent') setCladding(surfaceId, productId, selection);
    }
    // the model ships with every variant visible: show the defaults before the first frame
    for (const s of surfaces) apply(s.id, s.default.product, s.default.selection);

    return {
      group,
      viewpoints: [
        { id: 'garden', label: 'the garden', position: at('VIEW_garden'), look: [0.8, 3.0, 0.0] },
        { id: 'porch', label: 'the entrance', position: at('VIEW_porch'), look: [0.1, 2.2, 0.0] },
        { id: 'gate', label: 'the gate', position: at('VIEW_gate'), look: [2.0, 2.9, 0.0] },
        { id: 'lawn', label: 'the side lawn', position: at('VIEW_lawn'), look: [-1.0, 3.2, 0.0] },
      ],
      surfaces,
      apply,
      setMood(id) {
        previewMood(id);
        return MOODS[id] ?? MOODS.day;
      },
    };
  },
};
