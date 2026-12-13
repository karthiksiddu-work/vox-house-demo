// Service worker for the VOX House demo: keeps the rooms on the device after the first download, so a repeat
// visit opens at once and the house also works offline (showroom touchscreens).
//
//   models, textures, three.js   cache first: these only change with a new build, which changes ASSETS
//   page, scripts, styles        network first, cached copy when offline
//
// tools/build_site.mjs fills in the names and lists below. index.html registers this file only on a real
// host (or with ?sw), so local development never sees a stale cached model.
const ASSETS = 'vox-assets-8380c70ba854';
const APP = 'vox-app-aa76a41741b2';
const SHELL = ["./","index.html","src/ao-manifest.js","src/asset-sizes.js","src/config.js","src/engine.js","src/features/install.css","src/features/install.js","src/features/quote.css","src/features/quote.js","src/features/specsheet.js","src/features/tryon.css","src/features/tryon.js","src/finish-colors.js","src/lib/finish.js","src/lib/herringbone.js","src/lib/look.js","src/lib/slats.js","src/main.js","src/products/fronto.js","src/products/index.js","src/products/infratop.js","src/products/linerio.js","src/products/max3.js","src/products/primerra-herringbone.js","src/products/primerra.js","src/products/welo.js","src/spaces/bedroom.js","src/spaces/exterior.js","src/spaces/living.js","src/style.css","src/texture-manifest.js","src/textures.js"];        // page, scripts and styles, relative to this file: saved when the worker installs
const HEAVY_FILES = ["public/models/baked/bedroom.glb","public/models/baked/bedroom_SLATS_ceiling_welo_day.jpg","public/models/baked/bedroom_SLATS_ceiling_welo_evening.jpg","public/models/baked/bedroom_SLATS_ceiling_welo_led.jpg","public/models/baked/bedroom_SLATS_headboard_l_day.jpg","public/models/baked/bedroom_SLATS_headboard_l_evening.jpg","public/models/baked/bedroom_SLATS_headboard_l_led.jpg","public/models/baked/bedroom_SLATS_headboard_m_day.jpg","public/models/baked/bedroom_SLATS_headboard_m_evening.jpg","public/models/baked/bedroom_SLATS_headboard_m_led.jpg","public/models/baked/bedroom_SLATS_headboard_s_day.jpg","public/models/baked/bedroom_SLATS_headboard_s_evening.jpg","public/models/baked/bedroom_SLATS_headboard_s_led.jpg","public/models/baked/bedroom_light_day.jpg","public/models/baked/bedroom_light_evening.jpg","public/models/baked/bedroom_light_led.jpg","public/models/baked/bedroom_probe_day.jpg","public/models/baked/bedroom_probe_evening.jpg","public/models/baked/bedroom_probe_led.jpg","public/models/baked/bedroom_sky_day.jpg","public/models/baked/bedroom_sky_evening.jpg","public/models/baked/bedroom_sky_led.jpg","public/models/baked/exterior.glb","public/models/baked/exterior_SLATS_accent_frontoh_day.jpg","public/models/baked/exterior_SLATS_accent_frontoh_evening.jpg","public/models/baked/exterior_SLATS_accent_frontoh_led.jpg","public/models/baked/exterior_SLATS_accent_frontov_day.jpg","public/models/baked/exterior_SLATS_accent_frontov_evening.jpg","public/models/baked/exterior_SLATS_accent_frontov_led.jpg","public/models/baked/exterior_SLATS_accent_max3h_day.jpg","public/models/baked/exterior_SLATS_accent_max3h_evening.jpg","public/models/baked/exterior_SLATS_accent_max3h_led.jpg","public/models/baked/exterior_SLATS_accent_max3v_day.jpg","public/models/baked/exterior_SLATS_accent_max3v_evening.jpg","public/models/baked/exterior_SLATS_accent_max3v_led.jpg","public/models/baked/exterior_SLATS_facade_frontoh_day.jpg","public/models/baked/exterior_SLATS_facade_frontoh_evening.jpg","public/models/baked/exterior_SLATS_facade_frontoh_led.jpg","public/models/baked/exterior_SLATS_facade_frontov_day.jpg","public/models/baked/exterior_SLATS_facade_frontov_evening.jpg","public/models/baked/exterior_SLATS_facade_frontov_led.jpg","public/models/baked/exterior_SLATS_facade_max3h_day.jpg","public/models/baked/exterior_SLATS_facade_max3h_evening.jpg","public/models/baked/exterior_SLATS_facade_max3h_led.jpg","public/models/baked/exterior_SLATS_facade_max3v_day.jpg","public/models/baked/exterior_SLATS_facade_max3v_evening.jpg","public/models/baked/exterior_SLATS_facade_max3v_led.jpg","public/models/baked/exterior_light_day.jpg","public/models/baked/exterior_light_evening.jpg","public/models/baked/exterior_light_led.jpg","public/models/baked/exterior_probe_day.jpg","public/models/baked/exterior_probe_evening.jpg","public/models/baked/exterior_probe_led.jpg","public/models/baked/exterior_sky_day.jpg","public/models/baked/exterior_sky_evening.jpg","public/models/baked/exterior_sky_led.jpg","public/models/baked/living_room.glb","public/models/baked/living_room_SLATS_wall_l_day.jpg","public/models/baked/living_room_SLATS_wall_l_evening.jpg","public/models/baked/living_room_SLATS_wall_l_led.jpg","public/models/baked/living_room_SLATS_wall_m_day.jpg","public/models/baked/living_room_SLATS_wall_m_evening.jpg","public/models/baked/living_room_SLATS_wall_m_led.jpg","public/models/baked/living_room_SLATS_wall_s_day.jpg","public/models/baked/living_room_SLATS_wall_s_evening.jpg","public/models/baked/living_room_SLATS_wall_s_led.jpg","public/models/baked/living_room_ao.jpg","public/models/baked/living_room_light_day.jpg","public/models/baked/living_room_light_evening.jpg","public/models/baked/living_room_light_led.jpg","public/models/baked/living_room_probe_day.jpg","public/models/baked/living_room_probe_evening.jpg","public/models/baked/living_room_probe_led.jpg","public/models/baked/living_room_sky_day.jpg","public/models/baked/living_room_sky_evening.jpg","public/models/baked/living_room_sky_led.jpg","public/textures/fronto/golden-oak.jpg","public/textures/fronto/honey-oak.jpg","public/textures/fronto/oak.jpg","public/textures/fronto/polar-oak.jpg","public/textures/fronto/winchester-oak.jpg","public/textures/infratop/balance-oak.jpg","public/textures/infratop/basalt-oak.jpg","public/textures/infratop/classic-chestnut.jpg","public/textures/infratop/dark-mahogany.jpg","public/textures/infratop/golden-oak.jpg","public/textures/infratop/oak.jpg","public/textures/infratop/polar-oak.jpg","public/textures/infratop/rosewood.jpg","public/textures/infratop/walnut.jpg","public/textures/infratop/winchester-oak.jpg","public/textures/linerio/chocolate.jpg","public/textures/linerio/mocca.jpg","public/textures/linerio/natural.jpg","public/textures/max3/ash.jpg","public/textures/max3/beech.jpg","public/textures/max3/golden-oak.jpg","public/textures/max3/honey-oak.jpg","public/textures/max3/oak.jpg","public/textures/max3/winchester-oak.jpg","public/textures/primerra/caramel-oak.jpg","public/textures/primerra/cherry-oak.jpg","public/textures/primerra/concrete-oak.jpg","public/textures/primerra/golden-oak.jpg","public/textures/primerra/imperial-oak.jpg","public/textures/primerra/malt-oak.jpg","public/textures/primerra/nature-oak.jpg","public/textures/primerra/nordic-oak.jpg","public/textures/primerra/oak-ebony.jpg","public/textures/primerra/oak-mist.jpg","public/textures/primerra/walnut-oak.jpg","public/textures/primerra/western-oak.jpg","public/textures/welo/balance-oak.jpg","public/textures/welo/dark-mahogany.jpg","public/textures/welo/golden-oak.jpg","public/textures/welo/polar-oak.jpg","public/textures/welo/winchester-oak.jpg","vendor/three/LICENSE","vendor/three/build/three.core.js","vendor/three/build/three.module.js","vendor/three/examples/jsm/controls/OrbitControls.js","vendor/three/examples/jsm/environments/RoomEnvironment.js","vendor/three/examples/jsm/lights/RectAreaLightTexturesLib.js","vendor/three/examples/jsm/lights/RectAreaLightUniformsLib.js","vendor/three/examples/jsm/loaders/GLTFLoader.js","vendor/three/examples/jsm/utils/BufferGeometryUtils.js","vendor/three/examples/jsm/utils/SkeletonUtils.js"];  // every model, lightmap, texture and library file
const SCOPE = new URL('./', self.location).pathname;
const HEAVY = /^(public|vendor|node_modules)\//;

/** Download and save the listed files that are not saved yet. One at a time: this runs behind the visitor. */
async function saveAll(cacheName, paths) {
  for (const path of paths) {
    const url = new URL(path, self.location).href;
    if (await caches.match(url, { cacheName })) continue;
    try { await keep(cacheName, url, await fetch(url)); } catch { /* offline or blocked: next visit */ }
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // enough to start the app without a connection; rooms follow as they are visited (or on 'keep' with all)
  event.waitUntil(saveAll(APP, SHELL).then(() => saveAll(ASSETS, HEAVY_FILES.filter((f) => f.startsWith('vendor/')))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('vox-') && name !== ASSETS && name !== APP) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function keep(cacheName, request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
  } catch { /* storage full or blocked: the site still works, just without the saved copy */ }
}

async function cacheFirst(event) {
  const hit = await caches.match(event.request, { cacheName: ASSETS });
  if (hit) return hit;
  const response = await fetch(event.request);
  event.waitUntil(keep(ASSETS, event.request, response.clone()));
  return response;
}

async function networkFirst(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(keep(APP, event.request, response.clone()));
    return response;
  } catch (err) {
    const hit = await caches.match(event.request, { cacheName: APP, ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

// The page lists what it downloaded before this worker took control (first visit): save those too.
// The browser's own cache normally still holds them, so this costs no second download.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'keep') return;
  event.waitUntil((async () => {
    for (const href of event.data.urls ?? []) {
      const url = new URL(href, self.location);
      if (url.origin !== self.location.origin || !HEAVY.test(url.pathname.slice(SCOPE.length))) continue;
      if (await caches.match(url.href, { cacheName: ASSETS })) continue;
      try { await keep(ASSETS, url.href, await fetch(url.href)); } catch { /* offline: next visit */ }
    }
    // desktops and touchscreens ask for the whole house, every mood and finish, so it then runs offline
    if (event.data.all) await saveAll(ASSETS, HEAVY_FILES);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  const path = url.pathname.slice(SCOPE.length);
  if (path.startsWith('media/') || path === 'film.html') return;     // the demo film: straight from the network
  event.respondWith(HEAVY.test(path) ? cacheFirst(event) : networkFirst(event));
});
