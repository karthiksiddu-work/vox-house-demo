// Master bedroom: Linerio slat headboard wall, Welo lamella ceiling, Primerra floor laid as
// herringbone or as straight planks.
// Model: blender/build_bedroom.py -> public/models/bedroom.glb. Blender (x, y, z) -> three (x, z, -y).
// The headboard wall is at z = -HALF_D, the balcony door on the left wall (x = -HALF_W), the wardrobe
// on the right wall. The Welo ceiling stops 200 mm short of the headboard wall: that cove holds the
// LED strip that grazes the slats.
//
// Lighting: when the room has been baked (blender/bake_light.py), all light comes from Cycles lightmaps
// and the engine swaps them per mood - this file then adds no lights. Without a bake it falls back to a
// simple real-time rig so the room is still usable ("preview lighting").
import * as THREE from 'three';
import products from '../products/index.js';
import { PLANK as HB_PLANK } from '../products/primerra-herringbone.js';
import { herringboneTexture, seedFrom } from '../lib/herringbone.js';
import { finishHex } from '../lib/finish.js';
import { finishTexture } from '../textures.js';
import { BASE } from '../config.js';

const WALL = { w: 5.0, h: 2.9 };
const FLOOR = { w: 5.0, d: 4.6 };
const COVE = 0.20;
const CEIL = { w: 5.0, d: FLOOR.d - COVE, y: 2.728 };     // underside of the Welo lamellas
const HALF_W = FLOOR.w / 2, HALF_D = FLOOR.d / 2;
const PHOTO_FALLBACK = { w: 1.3, h: 0.86 };               // floor covered by one Primerra decor photo
const SLAT_UV = { w: 0.32, h: 1.7 };                      // metres per UV unit on the slat meshes (vox_common.slat_wall)
const LINES = ['s', 'm', 'l'];

/** Rewrites uv (channel 0) of a flat horizontal mesh so (0,0)-(1,1) spans the given world rectangle. */
function planUV(mesh, x0, z0, w, d) {
  const pos = mesh.geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    uv[i * 2] = (p.x - x0) / w;
    uv[i * 2 + 1] = (p.z - z0) / d;
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export default {
  id: 'bedroom',
  label: 'Bedroom',
  order: 2,

  async create(ctx) {
    const group = new THREE.Group();
    group.name = 'space_bedroom';
    const room = await ctx.loadModel('bedroom.glb');
    group.add(room);
    room.updateMatrixWorld(true);
    const baked = !!room.userData.lighting;

    const named = {};
    const allMaterials = new Set();
    room.traverse((o) => {
      if (o.name) named[o.name] = o;
      if (o.isMesh) allMaterials.add(o.material);
    });
    const need = (name) => {
      if (!named[name]) throw new Error(`bedroom.glb: object "${name}" is missing`);
      return named[name];
    };
    const at = (name) => need(name).getWorldPosition(new THREE.Vector3()).toArray();
    /** Materials under an object (a two-material mesh arrives as a group of two meshes), split by name prefix. */
    const materialsOf = (obj, basePrefix) => {
      const out = { face: [], base: [] };
      obj.traverse((m) => {
        if (!m.isMesh) return;
        const list = m.material.name.startsWith(basePrefix) ? out.base : out.face;
        if (!list.includes(m.material)) list.push(m.material);
      });
      return out;
    };

    for (const m of allMaterials) {
      if (m.name === 'glass') Object.assign(m, { transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
    }
    for (const [n, o] of Object.entries(named)) {
      if (n.startsWith('LED_') || n.startsWith('LAMP_') || n.includes('glass')) {
        o.traverse((m) => { m.castShadow = false; });
      }
    }

    // ---- floor: the GLB placeholder material is edited in place (the engine's lightmap stays on it) ----
    const floorMesh = need('SURF_floor');
    planUV(floorMesh, -HALF_W, -HALF_D, FLOOR.w, FLOOR.d);
    const floorMat = floorMesh.material;
    Object.assign(floorMat, { roughness: 0.5, metalness: 0 });
    floorMesh.castShadow = false;

    const texLoader = new THREE.TextureLoader();
    const imgLoader = new THREE.ImageLoader();
    const plankCache = new Map();        // decor id -> straight-plank texture
    const herringCache = new Map();      // decor id -> herringbone texture (small LRU, 5.6 MB each on the GPU)
    let floorWanted = '';

    function showFloor(texture, item) {
      floorMat.map = texture;
      floorMat.color.set(texture ? '#ffffff' : item.hex ?? '#8a6f52');
      floorMat.needsUpdate = true;
    }
    function remember(cache, id, texture, max) {
      cache.delete(id);
      cache.set(id, texture);
      while (cache.size > max) {
        const [oldId, old] = cache.entries().next().value;
        cache.delete(oldId);
        if (floorMat.map !== old) old.dispose();
      }
    }

    /** Straight planks ("Wood Line"): the decor photo as it is, planks running along the room's width. */
    function setFloorPlanks(sel) {
      const p = products.primerra;
      const item = p?.item('decor', sel.decor) ?? { id: sel.decor };
      floorWanted = `planks:${item.id}`;
      let t = plankCache.get(item.id);
      if (!t) {
        const size = p?.photoSize ?? PHOTO_FALLBACK;
        t = texLoader.load(BASE + (item.image ?? `textures/primerra/${item.id}.jpg`));
        t.colorSpace = THREE.SRGBColorSpace;
        // mirrored repeat hides the seams of a photo that was not shot to tile
        t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
        t.repeat.set(FLOOR.w / size.w, FLOOR.d / size.h);
        t.anisotropy = ctx.maxAniso;
      }
      remember(plankCache, item.id, t, 3);
      showFloor(t, item);
    }

    /** Herringbone: a tile of individual 650 x 150 mm planks drawn from the decor photo (lib/herringbone.js). */
    function setFloorHerringbone(sel) {
      const p = products['primerra-herringbone'];
      const item = p?.item('decor', sel.decor) ?? { id: sel.decor };
      const want = `herringbone:${item.id}`;
      floorWanted = want;
      const ready = herringCache.get(item.id);
      if (ready) {
        remember(herringCache, item.id, ready, 2);
        showFloor(ready, item);
        return;
      }
      if (!floorMat.map) showFloor(null, item);       // flat colour until the photo arrives
      imgLoader.load(BASE + (item.image ?? `textures/primerra/${item.id}.jpg`), (image) => {
        // runs before the loading manager's onLoad, which makes the engine draw the new floor
        const t = herringboneTexture(image, { plank: p?.plank ?? HB_PLANK, seed: seedFrom(item.id), anisotropy: ctx.maxAniso });
        const { sizeM, peakU } = t.userData;
        t.repeat.set(FLOOR.w / sizeM.w, FLOOR.d / sizeM.h);
        t.offset.x = (peakU - HALF_W) / sizeM.w;       // a spine of the zigzag on the room's centre line
        remember(herringCache, item.id, t, 2);
        if (floorWanted === want) showFloor(t, item);
      }, undefined, () => {
        if (floorWanted === want) showFloor(null, item);
      });
    }

    // ---- Welo lamella ceiling: built in Blender as a slat mesh (lamella faces + groove back) --------
    // SURF_ceiling is the flat panel plane right behind the groove back; it only follows the colour.
    const welo = materialsOf(need('SLATS_ceiling_welo'), 'welo_base');
    const ceilingBackMat = need('SURF_ceiling').material;
    const trimMats = [...allMaterials].filter((m) => m.name === 'welo_trim');

    function setCeiling(sel) {
      const item = products.welo?.item('color', sel.color) ?? { id: sel.color, hex: '#a8957b' };
      const tex = finishTexture('welo', item, ctx.maxAniso, SLAT_UV);
      const hex = finishHex('welo', item);
      for (const m of welo.face) {
        m.map = tex;
        m.color.set(tex ? '#ffffff' : hex);
        m.roughness = item.wood ? 0.74 : 0.68;         // matt digital print
        m.needsUpdate = true;
      }
      // grooves: the same foil as the lamellas. The bake darkens them; without a bake they are shaded here.
      for (const m of welo.base) { m.map = null; m.color.set(hex).multiplyScalar(baked ? 1 : 0.55); m.needsUpdate = true; }
      ceilingBackMat.color.set(hex);
      for (const m of trimMats) m.color.set(hex).multiplyScalar(0.9);   // colour-matched edge trim along the cove
    }

    // ---- Linerio wall behind the bed: one pre-built mesh per profile, shown one at a time ---------------
    const variants = {};
    for (const line of LINES) variants[line] = { obj: need(`SLATS_headboard_${line}`), mats: null };
    for (const v of Object.values(variants)) v.mats = materialsOf(v.obj, 'slat_base');

    function setWall(sel) {
      const item = products.linerio.item('color', sel.color);
      const tex = finishTexture('linerio', item, ctx.maxAniso, SLAT_UV);
      const hex = finishHex('linerio', item);
      const shown = variants[sel.line] ? sel.line : 'l';
      for (const [line, v] of Object.entries(variants)) {
        v.obj.visible = line === shown;
        if (!v.obj.visible) continue;
        for (const m of v.mats.face) {
          m.map = tex;
          m.color.set(tex ? '#ffffff' : hex);
          m.roughness = item.wood ? 0.6 : 0.5;
          m.needsUpdate = true;
        }
        // groove: the black felt of "Natural Black", otherwise the slat colour (the bake darkens it)
        for (const m of v.mats.base) {
          m.map = null;
          m.color.set(item.base ?? hex).multiplyScalar(baked || item.base ? 1 : 0.5);
          m.needsUpdate = true;
        }
      }
    }

    // ---- preview lighting, only when the room has not been baked ------------------------------------
    let previewMood = () => {};
    const previewLights = [];
    if (!baked) {
      const hemi = new THREE.HemisphereLight('#e6eef8', '#8d7c68', 0.6);
      // sun through the balcony door, as in the Blender day rig (38 degrees high, swung towards the headboard)
      const sun = new THREE.DirectionalLight('#fff0d8', 3.4);
      const dir = new THREE.Vector3(0.74, -0.616, -0.27).normalize();
      sun.target.position.set(-0.6, 0.6, 0.1);
      sun.position.copy(sun.target.position).addScaledVector(dir, -9);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, near: 1, far: 16 });
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.006;
      const lamps = ['ANCHOR_lamp_L', 'ANCHOR_lamp_R'].map((name) => {
        const l = new THREE.PointLight('#ffb878', 0, 8, 1.6);
        l.position.set(...at(name));
        return l;
      });
      // the cove strip: two washers raking down the slats, plus a soft halo behind the headboard
      const cove = at('ANCHOR_cove');
      const washers = [-1.25, 1.25].map((x) => {
        const s = new THREE.SpotLight('#ffcf9f', 0, 6, 0.7, 0.9, 1.4);
        s.position.set(x, cove[1], -HALF_D + 0.12);
        s.target.position.set(x, 0.2, -HALF_D + 0.04);
        group.add(s, s.target);
        return s;
      });
      const halo = new THREE.PointLight('#ffcf94', 0, 2.5, 1.8);
      const hb = at('ANCHOR_headboard');
      halo.position.set(hb[0], hb[1] + 0.12, hb[2] + 0.02);
      group.add(hemi, sun, sun.target, ...lamps, halo);
      previewLights.push(sun);
      const emitters = [...allMaterials].filter((m) => m.userData?.emit_color);
      for (const m of emitters) m.emissive.setRGB(...m.userData.emit_color, THREE.SRGBColorSpace);
      previewMood = (id) => {
        const day = id === 'day';
        hemi.intensity = day ? 0.6 : id === 'evening' ? 0.14 : 0.07;
        hemi.color.set(day ? '#e6eef8' : '#33415f');
        hemi.groundColor.set(day ? '#8d7c68' : '#8a5f3a');
        sun.visible = day;
        for (const l of lamps) l.intensity = id === 'evening' ? 9 : id === 'led' ? 1.5 : 0;
        for (const s of washers) s.intensity = id === 'led' ? 18 : id === 'evening' ? 5 : 0;
        halo.intensity = id === 'led' ? 2.5 : 0;
        for (const m of emitters) m.emissiveIntensity = Math.min(m.userData[`emit_${id}`] ?? 0, 4);
      };
    }

    // Baked: the lightmaps hold real light levels, so the camera exposure is set per mood like a photographer
    // would, and the sky image is dimmed to compensate (same values as the living room).
    const MOODS = baked ? {
      day: { background: '#cfe1f2', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
      evening: { background: '#0d1422', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
      led: { background: '#090d17', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
    } : {
      day: { background: '#cfe1f2', exposure: 1.0, envIntensity: 0.4 },
      evening: { background: '#0d1422', exposure: 1.05, envIntensity: 0.1 },
      led: { background: '#090d17', exposure: 1.1, envIntensity: 0.06 },
    };
    function setMood(id) {
      const mood = MOODS[id] ? id : 'day';
      previewMood(mood);
      return MOODS[mood];
    }

    // ---- surfaces -----------------------------------------------------------------------------------------
    const surfaces = [
      { id: 'headboard', label: 'Headboard wall', products: ['linerio'],
        default: { product: 'linerio', selection: { line: 'l', color: 'mocca' } },
        hotspot: [0.72, 1.8, -HALF_D + 0.03], size: { w: WALL.w, h: WALL.h },
        pickNames: LINES.map((line) => `SLATS_headboard_${line}`) },
      { id: 'ceiling', label: 'Ceiling', products: ['welo'],
        default: { product: 'welo', selection: { color: 'balance-oak' } },
        hotspot: [0.9, CEIL.y - 0.01, 1.1], size: { w: CEIL.w, h: CEIL.d },
        pickNames: ['SLATS_ceiling_welo', 'SURF_ceiling', 'ceiling_trim'] },
      { id: 'floor', label: 'Floor', products: ['primerra-herringbone', 'primerra'],
        default: { product: 'primerra-herringbone', selection: { decor: 'nature-oak' } },
        hotspot: [-1.6, 0.02, -0.15], size: { w: FLOOR.w, h: FLOOR.d },
        pickNames: ['SURF_floor', 'rug'] },
    ];

    function apply(surfaceId, productId, selection) {
      const sel = { ...(products[productId]?.defaults ?? {}), ...selection };
      if (surfaceId === 'headboard') setWall(sel);
      else if (surfaceId === 'ceiling') setCeiling(sel);
      else if (surfaceId === 'floor') {
        if (productId === 'primerra') setFloorPlanks(sel);
        else setFloorHerringbone(sel);
      }
    }
    for (const s of surfaces) apply(s.id, s.default.product, s.default.selection);   // never show placeholders
    setMood('day');

    return {
      group,
      // standing spots for the first-person look-around (VIEW_* empties in the model, eye height 1.55 m)
      viewpoints: [
        { id: 'entry', label: 'the door', position: at('VIEW_entry'), look: [-0.9, 1.0, -1.6] },
        { id: 'foot', label: 'the foot of the bed', position: at('VIEW_foot'), look: [0.1, 1.1, -HALF_D] },
        { id: 'window', label: 'the balcony door', position: at('VIEW_window'), look: [1.8, 1.0, 1.2] },
      ],
      surfaces,
      apply,
      setMood,
      dispose() {
        for (const t of [...plankCache.values(), ...herringCache.values()]) t.dispose();
        for (const l of previewLights) l.shadow?.dispose?.();
      },
    };
  },
};
