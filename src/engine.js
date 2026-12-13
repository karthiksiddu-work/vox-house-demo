// Rendering engine for the VOX House: one renderer, one camera, one active "space" at a time.
//
// Resource rules (phones and integrated GPUs are the target):
//  - render on demand: nothing is drawn while the view is still and nothing changed
//  - shadow maps are re-rendered only when the scene changes, not while orbiting
//  - pixel ratio steps down automatically if frames stay slow
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import aoManifest from './ao-manifest.js';
import assetSizes from './asset-sizes.js';
import { BASE } from './config.js';
import { createLook } from './lib/look.js';

const rad = THREE.MathUtils.degToRad;

// Baked rooms take all diffuse light from Cycles lightmaps. Their materials carry the VOX_BAKED define,
// which switches off the environment map's diffuse contribution (it would light everything twice) while
// keeping its reflections.
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
  'iblIrradiance += getIBLIrradiance( geometryNormal );',
  '#ifndef VOX_BAKED\n\t\tiblIrradiance += getIBLIrradiance( geometryNormal );\n\t#endif',
).replace(
  '#ifdef USE_LIGHTMAP',
  '#ifdef VOX_VLIGHT\n\t\tirradiance += vVoxLight;\n\t#endif\n\t#ifdef USE_LIGHTMAP',
);
// Small objects without a lightmap (plants, decor) carry the same baked light per vertex instead: the
// `voxLight` attribute, switched per mood. The VOX_VLIGHT define holds the scale factor (K, normally PI).
THREE.ShaderChunk.color_pars_vertex += '\n#ifdef VOX_VLIGHT\n\tattribute vec3 voxLight;\n\tvarying vec3 vVoxLight;\n#endif\n';
THREE.ShaderChunk.color_vertex += '\n#ifdef VOX_VLIGHT\n\tvVoxLight = voxLight * float( VOX_VLIGHT );\n#endif\n';
THREE.ShaderChunk.color_pars_fragment += '\n#ifdef VOX_VLIGHT\n\tvarying vec3 vVoxLight;\n#endif\n';

export function createEngine(container, spaceDefs) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const backgroundColor = new THREE.Color('#101114');
  scene.background = backgroundColor;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const defaultEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = defaultEnv;
  RectAreaLightUniformsLib.init();

  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 200);
  const look = createLook(camera, renderer.domElement, { onChange: () => invalidate(1) });

  // ---- on-demand rendering ------------------------------------------------------------------
  let dirty = 4;
  let paused = false;
  function invalidate(frames = 2, shadows = false) {
    dirty = Math.max(dirty, frames);
    if (shadows) renderer.shadowMap.needsUpdate = true;
  }
  // textures arrive asynchronously: draw again (and refresh shadows once) when loading settles
  THREE.DefaultLoadingManager.onLoad = () => invalidate(3, true);

  // ---- model loading (with baked ambient occlusion when available) -------------------------
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const visibleInTree = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

  /**
   * Lighting controller for a baked model: swaps the lightmaps (room atlas plus one image per slat-wall
   * variant), the emissive strengths and the reflection probe when the mood changes.
   * Manifest entry: { glb, range, k, flipY, moods: { day: { atlas, probe, slats: { SLATS_x: file } } } }
   */
  function makeLighting(root, entry) {
    const targets = [];                       // { mesh, key } - key is 'atlas' or a SLATS_ object name
    const slatNames = new Set([
      ...Object.keys(entry.slats ?? {}),
      ...Object.values(entry.moods ?? {}).flatMap((m) => Object.keys(m.slats ?? {})),
    ]);
    const cloned = new Map();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.uv1) return;
      let key = 'atlas';
      // a wall with two materials loads as a group "SLATS_x" holding "SLATS_x_1", "SLATS_x_2": the lightmap
      // belongs to the object named in the manifest, so prefer that over the first SLATS_ name on the way up
      let fallback = null;
      for (let p = o; p; p = p.parent) {
        if (!p.name?.startsWith('SLATS_')) continue;
        if (slatNames.has(p.name)) { key = p.name; fallback = null; break; }
        fallback = p.name;
      }
      if (fallback) key = fallback;
      if (key !== 'atlas') {                  // slat variants share materials in the file but not lightmaps
        const id = `${key}|${o.material.uuid}`;
        if (!cloned.has(id)) cloned.set(id, o.material.clone());
        o.material = cloned.get(id);
      }
      targets.push({ mesh: o, key });
    });
    // objects lit per vertex: geometry attributes written by the bake, one per mood (see blender/bake_light.py)
    const vAttrs = entry.vertexLight?.attrs ?? {};
    const vertexLit = [];
    root.traverse((o) => {
      if (!o.isMesh || o.geometry.attributes.uv1) return;
      if (!Object.values(vAttrs).some((name) => o.geometry.attributes[name])) return;
      const id = `vl|${o.material.uuid}`;
      if (!cloned.has(id)) {
        const m = o.material.clone();
        m.defines = { ...m.defines, VOX_BAKED: '', VOX_VLIGHT: (entry.vertexLight.k ?? Math.PI).toFixed(5) };
        cloned.set(id, m);
      }
      o.material = cloned.get(id);
      vertexLit.push(o);
    });
    const emitters = new Set();
    root.traverse((o) => { if (o.isMesh && o.material.userData?.emit_color) emitters.add(o.material); });

    let current = null;                       // mood id
    const loaded = new Map();                 // file -> texture (current mood only)
    let probe = null;
    let sky = null;
    async function lightmap(file, isSlat) {
      if (!loaded.has(file)) {
        const t = await texLoader.loadAsync(BASE + file);
        t.flipY = entry.flipY ?? false;
        t.channel = entry.channel ?? 1;
        t.colorSpace = THREE.SRGBColorSpace;
        if (isSlat) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }   // no bleed between strips
        loaded.set(file, t);
      }
      return loaded.get(file);
    }
    async function assign() {
      const m = entry.moods?.[current];
      if (!m) return;
      const used = new Set();
      for (const { mesh, key } of targets) {
        if (key !== 'atlas' && !visibleInTree(mesh)) continue;      // hidden slat variants load nothing
        const file = key === 'atlas' ? m.atlas : m.slats?.[key];
        if (!file) continue;
        used.add(file);
        const tex = await lightmap(file, key !== 'atlas');
        const mat = mesh.material;
        mat.lightMapIntensity = (m.range ?? entry.range ?? 1) * (entry.k ?? Math.PI);   // range differs per mood
        if (mat.lightMap !== tex || !('VOX_BAKED' in (mat.defines ?? {}))) {
          mat.lightMap = tex;
          mat.defines = { ...mat.defines, VOX_BAKED: '' };
          mat.needsUpdate = true;
        }
      }
      for (const [file, tex] of loaded) if (!used.has(file)) { tex.dispose(); loaded.delete(file); }
    }
    return {
      async setMood(mood) {
        const changed = mood !== current;
        current = mood;
        await assign();
        for (const o of vertexLit) {
          const a = o.geometry.attributes[vAttrs[mood]] ?? o.geometry.attributes[Object.values(vAttrs)[0]];
          if (a) o.geometry.setAttribute('voxLight', a);
        }
        for (const mat of emitters) {
          mat.emissive.setRGB(...mat.userData.emit_color, THREE.SRGBColorSpace);
          mat.emissiveIntensity = Math.min(mat.userData[`emit_${mood}`] ?? 0, 4);
        }
        const file = entry.moods?.[mood]?.probe;
        if (changed && file) {
          const eq = await texLoader.loadAsync(BASE + file);
          eq.mapping = THREE.EquirectangularReflectionMapping;
          eq.colorSpace = THREE.SRGBColorSpace;
          probe?.dispose();
          probe = pmrem.fromEquirectangular(eq).texture;
          eq.dispose();
        }
        const skyFile = entry.moods?.[mood]?.sky;          // what is outside the windows in this mood
        if (changed) {
          sky?.dispose();
          sky = null;
          if (skyFile) {
            sky = await texLoader.loadAsync(BASE + skyFile);
            sky.mapping = THREE.EquirectangularReflectionMapping;
            sky.colorSpace = THREE.SRGBColorSpace;
          }
        }
        return probe;
      },
      get sky() { return sky; },
      refresh: assign,
    };
  }

  // ---- download progress, per space (the loading screen reads it) ---------------------------
  const progress = new Map();               // space id -> { loaded, total, done } in bytes; total 0 = unknown
  let onProgress = null;
  function report(id, patch) {
    if (id == null) return;
    const p = { loaded: 0, total: 0, done: false, ...progress.get(id), ...patch };
    progress.set(id, p);
    onProgress?.(id, p);
  }

  async function loadModel(file, owner = null) {
    const name = file.replace(/\.glb$/i, '');
    const baked = aoManifest[name];
    const url = baked ? baked.glb : `models/${file}`;
    // the size comes from the manifest: a host that compresses the file sends no usable Content-Length
    const known = assetSizes[url] ?? 0;
    report(owner, { loaded: 0, total: known });
    const gltf = await gltfLoader.loadAsync(BASE + url, (e) => {
      const total = known || (e.lengthComputable ? e.total : 0);
      report(owner, { loaded: total ? Math.min(e.loaded, total) : e.loaded, total });
    });
    const got = progress.get(owner);
    if (got) report(owner, { loaded: got.total || got.loaded, total: got.total || got.loaded });
    const lit = !!baked?.moods;
    let ao = null;
    if (baked?.ao) {
      ao = await texLoader.loadAsync(BASE + baked.ao);
      ao.flipY = baked.flipY ?? false;
      ao.channel = 1;
      ao.colorSpace = THREE.NoColorSpace;
    }
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !lit;                    // baked rooms need no shadow maps at all
      o.receiveShadow = !lit;
      // Physically transmissive glass makes three.js draw the whole scene a second time. Plain alpha
      // blending is indistinguishable for flat panes and costs nothing.
      const m = o.material;
      if (m.transmission > 0) {
        m.transmission = 0;
        m.transparent = true;
        m.opacity = Math.min(m.opacity, 0.12);
        m.depthWrite = false;
        m.roughness = Math.min(m.roughness, 0.05);
      }
      if (ao && !lit && o.geometry.attributes.uv1) {
        o.material.aoMap = ao;
        o.material.aoMapIntensity = baked.intensity ?? 1;
      }
    });
    if (lit) gltf.scene.userData.lighting = makeLighting(gltf.scene, baked);
    return gltf.scene;
  }
  const ctx = { THREE, renderer, maxAniso, loadModel };

  // ---- spaces --------------------------------------------------------------------------------
  const defs = new Map(spaceDefs.map((d) => [d.id, d]));
  const created = new Map();          // id -> Promise<space>
  let active = null;                  // { id, space }
  let mood = 'day';

  function ensureSpace(id) {
    if (!created.has(id)) {
      const def = defs.get(id);
      if (!def) return Promise.reject(new Error(`Unknown space "${id}"`));
      created.set(id, def.create({ ...ctx, loadModel: (file) => loadModel(file, id) }).then((space) => {
        space.group.updateMatrixWorld(true);
        report(id, { done: true });
        return space;
      }));
    }
    return created.get(id);
  }

  // A space lists the spots a visitor can stand on. Older spaces give a single orbit-style `view`.
  const viewpointsOf = (space) => space.viewpoints?.length ? space.viewpoints
    : [{ id: 'main', label: 'View', position: space.view.position, look: space.view.target }];
  let viewpoint = null;
  function goToViewpoint(id, animate = true) {
    if (!active) return;
    const vp = viewpointsOf(active.space).find((v) => v.id === id) ?? viewpointsOf(active.space)[0];
    if (animate && viewpoint) look.moveTo(vp.position, vp.look);
    else look.setView(vp.position, vp.look);
    viewpoint = vp.id;
    invalidate(2);
  }

  const lightingOf = (space) => {
    const list = [];
    space.group.traverse((o) => { if (o.userData.lighting) list.push(o.userData.lighting); });
    return list;
  };
  let moodToken = 0;
  async function applyMood() {
    if (!active) return;
    const token = ++moodToken;
    const space = active.space;
    const r = space.setMood(mood) ?? {};
    let env = null;
    for (const l of lightingOf(space)) env = (await l.setMood(mood)) ?? env;
    if (token !== moodToken) return;                    // a newer mood / space change won
    scene.environment = env ?? defaultEnv;
    const sky = lightingOf(space).map((l) => l.sky).find(Boolean);
    scene.background = sky ?? backgroundColor.set(r.background ?? '#101114');
    // baked rooms use AgX (as the Blender previews do): it keeps warm interiors from going orange the way ACES does
    renderer.toneMapping = r.toneMapping === 'agx' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = r.exposure ?? 1;
    scene.backgroundIntensity = r.backgroundIntensity ?? 1;   // interiors are exposed up; keep the sky from burning out
    scene.environmentIntensity = r.envIntensity ?? (env ? 1 : 0.3);
    invalidate(3, true);
  }

  async function showSpace(id) {
    const space = await ensureSpace(id);
    if (active) scene.remove(active.space.group);
    active = { id, space };
    scene.add(space.group);
    viewpoint = null;
    goToViewpoint(null, false);
    await applyMood();
    return space;
  }

  function setMood(id) {
    mood = id;
    return applyMood();                     // resolves once the lightmaps of the mood are in place
  }

  /** Apply a finish to a surface of any created space (the space need not be visible). */
  async function apply(spaceId, surfaceId, productId, selection) {
    const space = await ensureSpace(spaceId);
    space.apply(surfaceId, productId, selection);
    await Promise.all(lightingOf(space).map((l) => l.refresh()));   // e.g. another slat variant became visible
    if (active?.id === spaceId) invalidate(3, true);
  }

  // ---- picking and hotspots -------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    if (!active) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(active.space.group, true).find((h) => visibleInTree(h.object));
    if (!hit) return null;
    for (let o = hit.object; o; o = o.parent) {
      const s = active.space.surfaces.find((sf) => sf.pickNames?.includes(o.name));
      if (s) return s.id;
    }
    return null;
  }

  const v = new THREE.Vector3();
  function projectHotspots() {
    if (!active) return [];
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    camera.updateMatrixWorld();
    const place = (type, id, label, p) => {
      v.set(...p).project(camera);
      return {
        type, id, label,
        x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h,
        visible: v.z < 1 && Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.94,
      };
    };
    return [
      ...active.space.surfaces.filter((s) => s.hotspot).map((s) => place('surface', s.id, s.label, s.hotspot)),
      // "walk here" markers on the floor under every other viewpoint
      ...viewpointsOf(active.space).filter((vp) => vp.id !== viewpoint)
        .map((vp) => place('move', vp.id, vp.label, vp.marker ?? [vp.position[0], 0.03, vp.position[2]])),
    ];
  }

  // ---- sizing ------------------------------------------------------------------------------------
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    look.setBaseFov(w / h < 0.8 ? 84 : w / h < 1.3 ? 74 : 66);   // wider lens on portrait phones
    invalidate(2);
  }
  new ResizeObserver(resize).observe(container);
  resize();

  // ---- frame loop ----------------------------------------------------------------------------------
  const perf = { frameMs: 16, rendered: 0, skipped: 0 };
  let last = performance.now();
  let slow = 0;
  let onFrame = null;
  renderer.setAnimationLoop((t) => {
    if (paused) return;
    const dt = t - last;
    last = t;
    const moved = look.update(Math.min(dt, 100) / 1000);
    if (!moved && dirty <= 0) { perf.skipped++; return; }
    if (dirty > 0) dirty--;
    renderer.render(scene, camera);
    perf.rendered++;
    if (dt < 250) {
      perf.frameMs = perf.frameMs * 0.9 + dt * 0.1;
      // adaptive resolution: below ~25 fps for a while -> lower the pixel ratio one step
      slow = perf.frameMs > 40 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 40 && pixelRatio > 1) {
        pixelRatio = Math.max(1, pixelRatio - 0.5);
        renderer.setPixelRatio(pixelRatio);
        resize();
        slow = 0;
      }
    }
    onFrame?.();
  });

  function stats() {
    const i = renderer.info;
    return {
      fps: Math.round(1000 / perf.frameMs),
      frameMs: perf.frameMs,
      calls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
      pixelRatio,
      heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      rendered: perf.rendered,
      skipped: perf.skipped,
    };
  }

  return {
    canvas: renderer.domElement,
    spaceIds: [...defs.keys()],
    ensureSpace, showSpace, setMood, apply, pick, projectHotspots, invalidate, stats, goToViewpoint,
    get viewpointId() { return viewpoint; },
    get activeId() { return active?.id ?? null; },
    get activeSpace() { return active?.space ?? null; },
    setFrameCallback(fn) { onFrame = fn; },
    /** fn(spaceId, { loaded, total, done }) while a space downloads; total is 0 when the size is unknown. */
    setProgressCallback(fn) { onProgress = fn; },
    progressOf: (id) => progress.get(id) ?? null,
    pause() { paused = true; },
    // direct access for the scripted demo film (src/film.js): it pauses the loop and draws frame by frame
    film: { THREE, renderer, scene, camera, render: () => renderer.render(scene, camera) },
    resume() { paused = false; last = performance.now(); invalidate(3, true); },
  };
}
