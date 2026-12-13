// Procedural textures. Used where the catalogues give a colour name but no usable texture photo.
import * as THREE from 'three';
import manifest from './texture-manifest.js';
import { BASE } from './config.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export { mulberry32 };

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Paint long, slightly wavy grain lines running down the canvas. */
function paintGrain(ctx, w, h, rnd, strength = 1) {
  for (let i = 0; i < 700; i++) {
    const x = rnd() * w;
    const y = rnd() * h - h * 0.2;
    const len = h * (0.25 + rnd() * 0.9);
    const wob = (rnd() - 0.5) * 14;
    const alpha = (0.025 + rnd() * 0.07) * strength;
    ctx.strokeStyle = rnd() < 0.62 ? `rgba(30,18,8,${alpha})` : `rgba(255,244,225,${alpha * 0.7})`;
    ctx.lineWidth = 0.6 + rnd() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + wob, y + len / 3, x - wob, y + (2 * len) / 3, x + wob * 0.5, y + len);
    ctx.stroke();
  }
  // broad tonal bands, so adjacent slats do not look identical
  for (let i = 0; i < 9; i++) {
    const x = rnd() * w, bw = 20 + rnd() * 90;
    ctx.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${0.03 * strength})` : `rgba(255,255,255,${0.035 * strength})`;
    ctx.fillRect(x, 0, bw, h);
  }
}

const cache = new Map();
const loader = new THREE.TextureLoader();

/**
 * Texture for a product finish. Prefers a catalogue-derived tile from texture-manifest.js, then a
 * procedural wood grain if the item is marked wood, else null (use the finish colour flat).
 * `item` is a descriptor item: { id, hex, wood? }.
 *
 * uvTile = { w, h }: metres that one UV unit covers on the mesh. Slat geometry (lib/slats.js and the
 * Blender slat walls) uses 0.32 x 1.7, so pass that and the tile is shown at its true physical size.
 * Without uvTile the texture is returned with repeat (1, 1) and texture.userData.sizeM = { w, h } tells
 * the caller how many metres one tile covers. The texture is shared and cached; clones are safe (they
 * are refreshed when the image arrives).
 */
export function finishTexture(productId, item, anisotropy = 8, uvTile = null) {
  const entry = manifest[`${productId}/${item.id}`];
  let base;
  let sizeM;
  if (entry) {
    const key = `file:${entry.file}`;
    if (!cache.has(key)) {
      const clones = [];
      const t = loader.load(BASE + entry.file, () => { for (const c of clones) c.needsUpdate = true; });
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.userData.sizeM = { w: entry.w, h: entry.h };
      // a clone made before the image has loaded would otherwise never be uploaded
      t.clone = function cloneTracked() {
        const c = THREE.Texture.prototype.clone.call(this);
        c.clone = this.clone;
        clones.push(c);
        if (this.image) c.needsUpdate = true;
        return c;
      };
      cache.set(key, t);
    }
    base = cache.get(key);
    sizeM = { w: entry.w, h: entry.h };
  } else if (item.wood) {
    base = woodTexture(item.hex, anisotropy);
    sizeM = { w: 0.32, h: 1.7 };
    base.userData.sizeM = sizeM;
  } else {
    return null;
  }
  if (!uvTile) return base;
  const key = `tiled:${productId}/${item.id}:${uvTile.w}x${uvTile.h}`;
  if (!cache.has(key)) {
    const t = base.clone();
    t.repeat.set(uvTile.w / sizeM.w, uvTile.h / sizeM.h);   // the tracked clone uploads itself once the image is in
    cache.set(key, t);
  }
  return cache.get(key);
}

/**
 * A run of click-together panels (Infratop, Welo, Max-3 ...) as one tile: `cover` metres wide (one
 * panel) by one catalogue-tile length, showing the finish with the joint between panels and the finer
 * grooves between a panel's boards. Returned with repeat already set for a surface of surfW x surfL
 * metres (surfW across the panels). Uses the catalogue tile when there is one, else procedural grain.
 */
export function panelTexture(productId, item, hex, { cover = 0.3, boards = 3, surfW = 1, surfL = 1, anisotropy = 8 } = {}) {
  const entry = manifest[`${productId}/${item.id}`];
  const lengthM = entry?.h ?? 1.5;
  const key = `panel:${productId}/${item.id}:${hex}:${cover}:${boards}:${surfW}x${surfL}`;
  if (cache.has(key)) return cache.get(key);
  const w = 512, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const paint = (img) => {
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, w, h);
    if (img) {
      const tw = (entry.w / cover) * w;                  // the tile at true scale across the panel
      for (let x = 0; x < w; x += tw) ctx.drawImage(img, x, 0, tw, h);
    } else if (item.wood) {
      paintGrain(ctx, w, h, mulberry32(hashString(key)), 0.9);
    }
    for (let b = 0; b < boards; b++) {
      const x = (b * w) / boards;
      const joint = b === 0;                             // panel-to-panel joint is deeper than board grooves
      const gw = joint ? 9 : 6;
      const g = ctx.createLinearGradient(x, 0, x + gw, 0);
      g.addColorStop(0, `rgba(0,0,0,${joint ? 0.62 : 0.42})`);
      g.addColorStop(0.5, `rgba(0,0,0,${joint ? 0.45 : 0.25})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, gw, h);
      const x2 = x === 0 ? w : x;                        // soft shoulder on the other side of the groove
      const g2 = ctx.createLinearGradient(x2 - 4, 0, x2, 0);
      g2.addColorStop(0, 'rgba(0,0,0,0)');
      g2.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = g2;
      ctx.fillRect(x2 - 4, 0, 4, h);
    }
  };
  paint(null);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.repeat.set(surfW / cover, surfL / lengthM);
  t.userData.sizeM = { w: cover, h: lengthM };
  if (entry) {
    // ImageLoader reports to the default loading manager, so the engine redraws when the tile arrives
    new THREE.ImageLoader().load(BASE + entry.file, (img) => { paint(img); t.needsUpdate = true; });
  }
  cache.set(key, t);
  return t;
}

/** Vertical-grain wood, tileable enough for slats. Returns a shared, cached texture. */
export function woodTexture(hex, anisotropy = 8) {
  const key = `wood:${hex}`;
  if (cache.has(key)) return cache.get(key);
  const w = 512, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, w, h);
  paintGrain(ctx, w, h, mulberry32(hashString(key)));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  cache.set(key, t);
  return t;
}

/**
 * One ceiling panel wide (300 mm cover) by 1.5 m long, with the shadow joint between panels on the
 * left edge. Tiled across the ceiling by the caller.
 */
export function ceilingTexture(hex, wood, anisotropy = 8) {
  const key = `ceil:${hex}:${wood ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const w = 256, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, w, h);
  if (wood) paintGrain(ctx, w, h, mulberry32(hashString(key)), 0.9);
  // panel joint: a narrow dark groove with soft shoulders
  const g = ctx.createLinearGradient(0, 0, 9, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 9, h);
  const g2 = ctx.createLinearGradient(w - 5, 0, w, 0);
  g2.addColorStop(0, 'rgba(0,0,0,0)');
  g2.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = g2;
  ctx.fillRect(w - 5, 0, 5, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  cache.set(key, t);
  return t;
}
