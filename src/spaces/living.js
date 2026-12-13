// Living room: Linerio feature wall, Primerra floor, Infratop ceiling raft.
// Model: blender/build_living_room.py. Blender (x, y, z) -> three (x, z, -y).
//
// Lighting: when the room has been baked (blender/bake_light.py), all light comes from Cycles lightmaps
// and the engine swaps them per mood - this file then adds no lights. Without a bake it falls back to a
// simple real-time rig so the room is still usable ("preview lighting").
import * as THREE from 'three';
import products from '../products/index.js';
import { finishHex } from '../lib/finish.js';
import { finishTexture, panelTexture } from '../textures.js';
import { BASE } from '../config.js';

const WALL = { w: 6.2, h: 2.9 };
const FLOOR = { w: 6.2, d: 5.0 };
const RAFT = { w: 5.0, d: 3.8, y: 2.72 };
const HALF_D = FLOOR.d / 2;

export default {
  id: 'living',
  label: 'Living room',
  order: 1,

  async create(ctx) {
    const group = new THREE.Group();
    group.name = 'space_living';
    const room = await ctx.loadModel('living_room.glb');
    group.add(room);
    room.updateMatrixWorld(true);
    const baked = !!room.userData.lighting;

    const named = {};
    const materials = {};
    room.traverse((o) => {
      if (o.name) named[o.name] = o;
      if (o.isMesh) materials[o.material.name] = o.material;
    });
    const at = (name) => named[name].getWorldPosition(new THREE.Vector3()).toArray();

    Object.assign(materials.glass, { transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
    Object.assign(materials.mirror, { metalness: 1, roughness: 0.03 });
    for (const [n, o] of Object.entries(named)) {
      if (n.startsWith('LED_') || n.startsWith('LAMP_') || n.includes('glass')) {
        o.traverse((m) => { m.castShadow = false; });
      }
    }

    // ---- floor and ceiling: the GLB placeholder materials are edited in place ---------------------
    const floorMat = named.SURF_floor.material;
    const ceilingMat = named.SURF_ceiling.material;
    floorMat.roughness = 0.42;
    ceilingMat.roughness = 0.58;
    const texLoader = new THREE.TextureLoader();
    const floorCache = new Map();
    function setFloor(sel) {
      const p = products.primerra;
      const item = p.item('decor', sel.decor);
      let tex = floorCache.get(item.id);
      if (!tex) {
        tex = texLoader.load(BASE + item.image);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;   // hides the seams of a photo not shot to tile
        tex.repeat.set(FLOOR.w / p.photoSize.w, FLOOR.d / p.photoSize.h);
        tex.anisotropy = ctx.maxAniso;
        floorCache.set(item.id, tex);
      }
      floorMat.map = tex;
      floorMat.color.set('#ffffff');
      floorMat.needsUpdate = true;
    }
    function setCeiling(sel) {
      const item = products.infratop.item('color', sel.color);
      // Infratop: 300 mm cover per panel, each panel reading as three 100 mm boards
      ceilingMat.map = panelTexture('infratop', item, finishHex('infratop', item),
        { cover: products.infratop.cover, boards: 3, surfW: RAFT.w, surfL: RAFT.d, anisotropy: ctx.maxAniso });
      ceilingMat.color.set('#ffffff');
      ceilingMat.needsUpdate = true;
    }

    // ---- Linerio wall: one pre-built mesh per profile, shown one at a time -------------------------
    const variants = {};
    for (const line of ['s', 'm', 'l']) {
      const obj = named[`SLATS_wall_${line}`];
      const mats = { face: [], base: [] };
      obj.traverse((m) => {
        if (!m.isMesh) return;
        (m.material.name.startsWith('slat_base') ? mats.base : mats.face).push(m.material);
      });
      variants[line] = { obj, mats };
    }
    function setWall(sel) {
      const item = products.linerio.item('color', sel.color);
      const tex = finishTexture('linerio', item, ctx.maxAniso, { w: 0.32, h: 1.7 });   // slat UV tile size
      const hex = finishHex('linerio', item);
      for (const [line, v] of Object.entries(variants)) {
        v.obj.visible = line === sel.line;
        if (!v.obj.visible) continue;
        for (const m of v.mats.face) {
          m.map = tex;
          m.color.set(tex ? '#ffffff' : hex);
          m.roughness = item.wood ? 0.6 : 0.5;
          m.needsUpdate = true;
        }
        // groove: the black felt of "Natural Black", otherwise the slat colour (the bake darkens it)
        for (const m of v.mats.base) { m.map = null; m.color.set(item.base ?? hex); m.needsUpdate = true; }
      }
    }

    // ---- preview lighting, only when the room has not been baked ------------------------------------
    let previewMood = () => {};
    if (!baked) {
      const hemi = new THREE.HemisphereLight('#e6eef8', '#8d7c68', 0.5);
      const sun = new THREE.DirectionalLight('#fff0d8', 4);
      sun.position.set(-7, 5.2, 1.2);
      sun.target.position.set(0.4, 0, -0.8);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 18 });
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.006;
      const lamp = new THREE.PointLight('#ffb878', 0, 10, 1.6);
      lamp.position.set(...at('ANCHOR_lamp'));
      const wash = [-2, -0.67, 0.67, 2].map((x) => {
        const s = new THREE.SpotLight('#ffcf9f', 0, 6, 0.6, 0.85, 1.4);
        s.position.set(x, 2.86, -HALF_D + 0.4);
        s.target.position.set(x, 0.2, -HALF_D + 0.05);
        group.add(s, s.target);
        return s;
      });
      group.add(hemi, sun, sun.target, lamp);
      previewMood = (id) => {
        const day = id === 'day';
        hemi.intensity = day ? 0.5 : 0.2;
        hemi.color.set(day ? '#e6eef8' : '#33415f');
        hemi.groundColor.set(day ? '#8d7c68' : '#8a5f3a');
        sun.visible = day;
        lamp.intensity = id === 'evening' ? 16 : 0;
        for (const s of wash) s.intensity = id === 'evening' ? 26 : id === 'led' ? 12 : 0;
      };
    }

    // Baked: the lightmaps hold real light levels, so the camera exposure is set per mood like a photographer
    // would (bright enough indoors, which lets the window run hot), and the sky image is dimmed to compensate.
    const MOODS = baked ? {
      day: { background: '#cfe1f2', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
      evening: { background: '#0d1422', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
      led: { background: '#090d17', toneMapping: 'agx', exposure: 4.0, envIntensity: 1, backgroundIntensity: 1 },
    } : {
      day: { background: '#cfe1f2', exposure: 1.0, envIntensity: 0.35 },
      evening: { background: '#0d1422', exposure: 1.05, envIntensity: 0.1 },
      led: { background: '#090d17', exposure: 1.15, envIntensity: 0.1 },
    };

    return {
      group,
      viewpoints: [
        { id: 'entry', label: 'the entrance', position: at('VIEW_entry'), look: [-0.9, 1.2, -HALF_D] },
        { id: 'sofa', label: 'the armchair side', position: at('VIEW_sofa'), look: [-0.6, 1.25, -HALF_D] },
        { id: 'balcony', label: 'the balcony door', position: at('VIEW_balcony'), look: [1.6, 1.2, -1.2] },
      ],
      surfaces: [
        { id: 'wall', label: 'Feature wall', products: ['linerio'],
          default: { product: 'linerio', selection: { line: 'm', color: 'natural-black' } },
          hotspot: [-1.7, 1.95, -HALF_D + 0.03], size: { w: WALL.w, h: WALL.h },
          pickNames: ['SLATS_wall_s', 'SLATS_wall_m', 'SLATS_wall_l'] },
        { id: 'floor', label: 'Floor', products: ['primerra'],
          default: { product: 'primerra', selection: { decor: 'nordic-oak', variant: '4' } },
          hotspot: [-1.9, 0.02, -0.6], size: { w: FLOOR.w, h: FLOOR.d },
          pickNames: ['SURF_floor', 'rug'] },
        { id: 'ceiling', label: 'Ceiling', products: ['infratop'],
          default: { product: 'infratop', selection: { color: 'golden-oak' } },
          hotspot: [0.9, RAFT.y - 0.01, -0.3], size: { w: RAFT.w, h: RAFT.d },
          pickNames: ['SURF_ceiling', 'ceiling_raft'] },
      ],
      apply(surfaceId, productId, selection) {
        if (surfaceId === 'wall') setWall(selection);
        else if (surfaceId === 'floor') setFloor(selection);
        else if (surfaceId === 'ceiling') setCeiling(selection);
      },
      setMood(id) {
        previewMood(id);
        return MOODS[id] ?? MOODS.day;
      },
    };
  },
};
