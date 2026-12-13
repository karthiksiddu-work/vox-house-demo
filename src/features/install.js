// VOX experience center - "Installation view".
// A full-screen modal with its own small three.js scene that builds a product up step by step:
// Linerio (glue-up slat panels), Primerra SPC planks and herringbone (layers + click-lock) and the
// click-on-batten panel systems (Infratop, Fronto, Max-3, Welo).
//
// Sources: the VOX India catalogues (Linerio p.29-31, Primerra p.18-23 and 34, Fronto p.18, Max-3 p.11-12,
// Welo p.8, all-product brochure p.8-12). Every number shown in a caption or a dimension label is
// printed in those catalogues. Profile shapes the catalogues do not dimension are marked "approx" and
// kept simple. Sections are drawn shortened: real panels are about 3 m long.
//
// Public API:
//   supportedProducts                          array of product ids
//   openInstallView(productId, selection)      Promise, resolves when the modal is closed
// The other exports are pure helpers, exported so they can be tested with plain node.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as linerioModule from '../products/linerio.js';

export const supportedProducts = ['linerio', 'primerra', 'primerra-herringbone', 'infratop', 'fronto', 'max3', 'welo'];

const VOX_RED = '#e80808';

// =====================================================================================================
// Pure helpers (no DOM, no WebGL)
// =====================================================================================================

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOutCubic = (t) => 1 - (1 - t) ** 3;
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const smoothstep = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };

/**
 * The whole sequence runs on one timeline value T. Step s animates in while T goes s -> s + 1 and is
 * "at rest" at T = s + 1. A part that belongs to step `step` is animated in the window
 * [step + delay, step + delay + dur] of T, and (optionally) leaves again at the start of step `out`.
 * Returns 0 (not there yet / gone) .. 1 (in place).
 */
export function partProgress(T, step, delay = 0, dur = 1, out = Infinity) {
  const pin = clamp01((T - step - delay) / dur);
  if (T <= out) return pin;
  return Math.min(pin, 1 - clamp01((T - out) / 0.3));
}

/** How strongly a part highlighted in the given steps is tinted red at timeline position T (0..1). */
export function highlightAmount(T, steps) {
  let amount = 0;
  for (const s of steps) {
    const up = clamp01((T - s) / 0.12);
    const down = 1 - clamp01((T - (s + 1)) / 0.3);
    amount = Math.max(amount, Math.min(up, down));
  }
  return smoothstep(amount);
}

/**
 * Step sequencer. `index` is the step the visitor is on; T chases index + 1.
 * tick(dt, durationOf) advances T and returns true while it is still moving.
 */
export function createSequencer(count) {
  let index = 0;
  let T = 0;
  const clampIndex = (i) => Math.max(0, Math.min(count - 1, Math.round(Number(i) || 0)));
  return {
    get count() { return count; },
    get index() { return index; },
    get T() { return T; },
    get target() { return index + 1; },
    get settled() { return T === index + 1; },
    get atFirst() { return index === 0; },
    get atLast() { return index === count - 1; },
    goTo(i) { index = clampIndex(i); return index; },
    next() { return this.goTo(index + 1); },
    prev() { return this.goTo(index - 1); },
    /** Put the timeline at the start of the current step so that it plays again. */
    rewind() { T = index; },
    /** Skip the animation (reduced motion). */
    jump() { T = index + 1; },
    /** Put the timeline part-way through the current step (0 = start, 1 = at rest). */
    seek(progress) { T = index + Math.max(0, Math.min(1, Number(progress) || 0)); },
    tick(dt, durationOf = () => 1.6) {
      const target = index + 1;
      if (T === target) return false;
      const dir = target > T ? 1 : -1;
      // the step whose window T is currently inside
      const seg = dir > 0 ? Math.min(count - 1, Math.floor(T + 1e-9)) : Math.max(0, Math.ceil(T - 1e-9) - 1);
      const dist = Math.abs(target - T);
      // long jumps (several steps at once) speed up; playing a step backwards is brisker
      const rate = (Math.max(1, dist) / Math.max(0.1, durationOf(seg))) * (dir < 0 ? 1.8 : 1);
      T += dir * rate * dt;
      if ((target - T) * dir <= 0) T = target;
      return T !== target;
    },
  };
}

/** Camera distance at which a sphere of `radius` fits both the vertical and the horizontal field of view. */
export function fitDistance(radius, fovDeg, aspect) {
  const halfV = (fovDeg * Math.PI) / 360;
  const halfH = Math.atan(Math.tan(halfV) * Math.max(aspect, 0.01));
  return radius / Math.sin(Math.min(halfV, halfH));
}

/**
 * Closest camera placement, looking along -dir with +Y up, from which every point lies inside the view
 * minus the given margins (fractions of the stage: { l, r, t, b }). Exact for a fixed direction: the four
 * (inset) frustum planes are pushed out until they touch the point cloud.
 * points: flat [x, y, z, ...]. Returns { position: [x,y,z], target: [x,y,z], distance }.
 */
export function fitPoints(points, dir, fovDeg, aspect, margins = {}, pad = 1) {
  const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const z = [dir[0] / dl, dir[1] / dl, dir[2] / dl];            // camera +Z (from the model towards the camera)
  let x = [z[2], 0, -z[0]];                                      // up (0,1,0) cross z
  const xl = Math.hypot(x[0], x[2]);
  x = xl > 1e-6 ? [x[0] / xl, 0, x[2] / xl] : [1, 0, 0];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  const tx = ty * Math.max(aspect, 0.01);
  const inset = (m) => 1 - 2 * Math.max(0, Math.min(0.4, m ?? 0));
  const ar = tx * inset(margins.r), al = tx * inset(margins.l), at = ty * inset(margins.t), ab = ty * inset(margins.b);
  let R = -Infinity, L = -Infinity, T = -Infinity, B = -Infinity, zMin = Infinity, zMax = -Infinity;
  const n = Math.floor(points.length / 3);
  for (let i = 0; i < n; i++) {
    const px = points[i * 3], py = points[i * 3 + 1], pz = points[i * 3 + 2];
    const xc = px * x[0] + py * x[1] + pz * x[2];
    const yc = px * y[0] + py * y[1] + pz * y[2];
    const zc = px * z[0] + py * z[1] + pz * z[2];
    R = Math.max(R, xc + zc * ar); L = Math.max(L, -xc + zc * al);
    T = Math.max(T, yc + zc * at); B = Math.max(B, -yc + zc * ab);
    zMin = Math.min(zMin, zc); zMax = Math.max(zMax, zc);
  }
  if (!n) return { position: [z[0] * 3, z[1] * 3, z[2] * 3], target: [0, 0, 0], distance: 3 };
  const zMid = (zMin + zMax) / 2;
  let Pz = Math.max((R + L) / (ar + al), (T + B) / (at + ab));
  Pz = zMid + Math.max(Pz - zMid, 0.05) * Math.max(1, pad);      // pad > 1 steps back for a looser frame
  const Px = ((R - Pz * ar) + (Pz * al - L)) / 2;                // centred inside what the margins leave
  const Py = ((T - Pz * at) + (Pz * ab - B)) / 2;
  const at3 = (d) => [x[0] * Px + y[0] * Py + z[0] * d, x[1] * Px + y[1] * Py + z[1] * d, x[2] * Px + y[2] * Py + z[2] * d];
  return { position: at3(Pz), target: at3(zMid), distance: Pz - zMid };
}

/**
 * Where a callout goes on a stage `stageW` px wide. A tag sits beside its anchor point (x) and flips to
 * the other side when it would run off the stage; a dimension label is centred and kept inside.
 * w = label width in px. Returns { side, x (anchor to use), left (left edge of the label box) }.
 */
export function labelBox(kind, side, x, w, stageW) {
  const pad = 4, gap = 12;
  if (kind === 'dim') {
    const cx = Math.max(pad + w / 2, Math.min(stageW - pad - w / 2, x));
    return { side, x: cx, left: cx - w / 2 };
  }
  const roomRight = stageW - pad - (x + gap + w);
  const roomLeft = x - gap - w - pad;
  let s = side === 'left' ? 'left' : 'right';
  if (s === 'right' && roomRight < 0 && roomLeft > roomRight) s = 'left';
  else if (s === 'left' && roomLeft < 0 && roomRight > roomLeft) s = 'right';
  return { side: s, x, left: s === 'right' ? x + gap : x - gap - w };
}

/**
 * Outline of a polyline drawn with a pen of width t (mitred joints): turns the centre line of a
 * thin-walled extrusion profile into a closed polygon. points: [[x, y], ...] -> [[x, y], ...].
 */
export function strokeOutline(points, t) {
  const n = points.length;
  const half = t / 2;
  const left = [];
  const right = [];
  const dirOf = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  };
  for (let i = 0; i < n; i++) {
    const d0 = i > 0 ? dirOf(points[i - 1], points[i]) : dirOf(points[0], points[1]);
    const d1 = i < n - 1 ? dirOf(points[i], points[i + 1]) : d0;
    const n0 = [-d0[1], d0[0]];
    const n1 = [-d1[1], d1[0]];
    let mx = n0[0] + n1[0], my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n0[0]; my = n0[1]; } else { mx /= ml; my /= ml; }
    const scale = Math.min(3, 1 / Math.max(0.2, mx * n0[0] + my * n0[1])) * half;
    left.push([points[i][0] + mx * scale, points[i][1] + my * scale]);
    right.push([points[i][0] - mx * scale, points[i][1] - my * scale]);
  }
  return left.concat(right.reverse());
}

/**
 * Centre line of a click-panel cross-section, in metres. u runs across the panel from the hook edge
 * (u = 0) to the edge of the nail hem (u = W); w is the distance from the battens.
 *   hook | board, groove, board, ... | lock shelf | nail hem
 * The next panel starts at u = c (cover width): its hook rests on the lock shelf and its first board
 * covers the nail hem. Only W and c are catalogue values; depth D, groove g / gw and the number of
 * boards are approx (read off the catalogue renders).
 */
export function claddingProfile({ W, c, boards, D, g, gw }, t = 0.002, w0 = 0.002) {
  const h = t / 2;
  const shelfExtra = 0.008;
  const face = w0 + D - h;
  const groove = face - g;
  const hem = w0 + h;
  const boardW = (c - boards * gw) / boards;
  const pts = [[0.006, groove + t], [h, groove + t], [h, face]];
  for (let k = 0; k < boards; k++) {
    const x0 = k * (boardW + gw);
    const x1 = x0 + boardW;
    if (k > 0) pts.push([x0, face]);
    pts.push([x1, face], [x1, groove]);
    if (k < boards - 1) pts.push([x1 + gw, groove]);
  }
  pts.push([c + shelfExtra, groove], [c + shelfExtra, hem], [W, hem]);
  return { points: pts, face, groove, hem, boardW, shelfExtra, hemCentre: (c + shelfExtra + W) / 2 };
}

/**
 * Herringbone (90 degree) layout in the pattern's own axes: A planks run along a, B planks along b.
 * K "V"s on the centre zigzag plus `side` planks of the neighbouring zigzag on either side.
 * Returns rectangles { kind, k, m, a0, b0, a1, b1 }; m = 0 centre row, +1 / -1 the two sides.
 */
export function herringboneLayout(L, W, K = 4, side = 3) {
  const out = [];
  const rect = (kind, k, m, a0, b0, la, lb) => out.push({ kind, k, m, a0, b0, a1: a0 + la, b1: b0 + lb });
  for (let k = 0; k < K; k++) {
    rect('A', k, 0, k * W, k * W, L, W);
    rect('B', k, 0, k * W + L, (k + 1) * W - L, W, L);
  }
  for (let k = 0; k < side; k++) rect('A', k, 1, k * W + L, k * W - L, L, W);        // zigzag shifted by (+L, -L)
  for (let k = 0; k < side; k++) rect('B', k, -1, k * W, (k + 1) * W, W, L);         // zigzag shifted by (-L, +L)
  return out;
}

// ---- finishes -------------------------------------------------------------------------------------
// Colour names are the catalogue names. Hex values are approx (the catalogues print photos, not values).

const LINERIO_COLOURS = {
  natural: { hex: '#c8a57c', wood: true },
  'natural-black': { hex: '#c8a57c', wood: true, base: '#17171a' },
  mocca: { hex: '#8c6c50', wood: true },
  chocolate: { hex: '#4f382b', wood: true },
  white: { hex: '#eceae5' },
  grey: { hex: '#9b9c9c' },
  anthracite: { hex: '#3d4043' },
  black: { hex: '#18181a' },
};
// Fallback copy of the slat profiles in products/linerio.js (used only if that export is missing).
const LINERIO_LINES_FALLBACK = {
  s: { label: 'S-Line', pitch: 0.0305, slat: 0.020, depth: 0.012, base: 0.003 },
  m: { label: 'M-Line', pitch: 0.061, slat: 0.035, depth: 0.012, base: 0.003 },
  l: { label: 'L-Line', pitch: 0.122, slat: 0.055, depth: 0.021, base: 0.003 },
};
// Linerio catalogue p.30: finishing trims, width x thickness in mm.
const LINERIO_TRIMS = {
  s: { left: [28, 12], right: [35, 12] },
  m: { left: [42, 12], right: [26, 12] },
  l: { left: [61, 21], right: [32, 21] },
};
const LINERIO_U_TRIM = [25, 12];

const PRIMERRA_DECORS = {
  'nordic-oak': '#7e7d71', 'oak-mist': '#989384', 'nature-oak': '#8f734b', 'caramel-oak': '#90734b',
  'malt-oak': '#775c44', 'western-oak': '#7a6144', 'imperial-oak': '#7a6248', 'walnut-oak': '#7a6854',
  'golden-oak': '#6e4a2f', 'cherry-oak': '#865e49', 'concrete-oak': '#686b6d', 'oak-ebony': '#596061',
  'ebony-oak': '#596061',
};
const PANEL_COLOURS = {
  'golden-oak': ['#b27c42', 1], 'honey-oak': ['#c08c4c', 1], 'light-oak': ['#c9aa7b', 1], 'tyrol-pine': ['#d3b687', 1],
  'polar-oak': ['#cfc9ba', 1], 'balance-oak': ['#a68f71', 1], oak: ['#b08a5a', 1], 'winchester-oak': ['#8b643a', 1],
  'oak-winchester': ['#8b643a', 1], 'burma-teak': ['#9a6b3e', 1], 'classic-chestnut': ['#7b4c2e', 1], walnut: ['#5d4232', 1],
  rosewood: ['#6b3c2c', 1], 'dark-mahogany': ['#4a2b21', 1], 'basalt-oak': ['#6c6961', 1], beech: ['#c59a6c', 1],
  ash: ['#cdb893', 1], white: ['#f1f0ec', 0], buttercream: ['#e9d9b1', 0], 'light-olive': ['#a9a88b', 0],
  brown: ['#4c3b31', 0], graphite: ['#4b4e51', 0], 'anthracite-grey': ['#3a3d40', 0], black: ['#1c1c1d', 0],
};
const NEUTRAL_FINISH = { id: '', label: 'Neutral finish', hex: '#bdb4a6', wood: false };
const DEFAULT_FINISH = {
  linerio: 'natural-black', primerra: 'nordic-oak', 'primerra-herringbone': 'nature-oak',
  infratop: 'golden-oak', fronto: 'golden-oak', max3: 'golden-oak', welo: 'golden-oak',
};

const isHex = (s) => typeof s === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s);
const titleCase = (id) => String(id).split(/[-_ ]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/**
 * Finish of the visitor's selection: { id, label, hex, wood, base? }. Accepts { color | colour | decor |
 * finish: 'id' } or the same keys holding a descriptor item { id, hex, wood, label }, or { hex }.
 * Unknown ids give a neutral finish.
 */
export function resolveFinish(productId, selection) {
  const sel = selection && typeof selection === 'object' ? selection : {};
  let id;
  let given = {};
  for (const key of ['color', 'colour', 'decor', 'finish']) {
    const v = sel[key];
    if (typeof v === 'string' && v) { id = v; break; }
    if (v && typeof v === 'object' && (v.id || v.hex)) { id = v.id; given = v; break; }
  }
  if (!id && !given.hex && !isHex(sel.hex)) id = DEFAULT_FINISH[productId];
  let known = null;
  if (id) {
    if (productId === 'linerio') {
      known = LINERIO_COLOURS[id] ?? null;
    } else if (productId === 'primerra' || productId === 'primerra-herringbone') {
      known = PRIMERRA_DECORS[id] ? { hex: PRIMERRA_DECORS[id], wood: true } : null;
    } else if (PANEL_COLOURS[id]) {
      known = { hex: PANEL_COLOURS[id][0], wood: !!PANEL_COLOURS[id][1] };
    }
  }
  const hex = [sel.hex, given.hex, known?.hex].find(isHex);
  if (!hex) return { ...NEUTRAL_FINISH };
  const base = [given.base, known?.base].find(isHex);
  return {
    id: id ?? '',
    label: typeof given.label === 'string' && given.label ? given.label : id ? titleCase(id) : 'Custom colour',
    hex,
    wood: given.wood ?? known?.wood ?? false,
    ...(base ? { base } : {}),
  };
}

// =====================================================================================================
// Model kit: geometry / material bookkeeping, parts, labels
// =====================================================================================================

/**
 * Colour used on screen for a finish: very dark finishes are lifted a little, otherwise their relief
 * (slats, grooves) disappears against the dark stage.
 */
export function displayHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lift = 56 - Math.max(...rgb);
  if (lift <= 0) return '#' + m[1].toLowerCase();
  return '#' + rgb.map((c) => Math.min(255, c + lift).toString(16).padStart(2, '0')).join('');
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Small greyscale grain texture (streaks along V); multiplied with the finish colour. 128 x 512 px. */
function makeGrainTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 512;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#ececec';
  g.fillRect(0, 0, c.width, c.height);
  const rnd = mulberry32(20250512);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.3)';
    g.fillRect(rnd() * c.width, 0, 8 + rnd() * 30, c.height);
  }
  for (let i = 0; i < 150; i++) {
    const x = rnd() * c.width;
    const y = rnd() * c.height;
    const len = 90 + rnd() * 380;
    const wob = (rnd() - 0.5) * 7;
    g.strokeStyle = rnd() < 0.72 ? `rgba(45,28,12,${0.05 + rnd() * 0.15})` : `rgba(255,255,255,${0.15 + rnd() * 0.3})`;
    g.lineWidth = 0.5 + rnd() * 1.8;
    for (const oy of [0, -c.height]) {       // drawn twice so the streaks wrap vertically
      g.beginPath();
      g.moveTo(x, y + oy);
      g.bezierCurveTo(x + wob, y + oy + len / 3, x - wob, y + oy + (2 * len) / 3, x + wob * 0.4, y + oy + len);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const GRAIN_TILE = 0.12;   // metres of material covered by the texture width

const axis = (x, y, z) => new THREE.Vector3(x, y, z);
// Proper rotations that stand an extruded 2D profile (shape x, shape y, extrusion) up in 3D.
const BASIS = {
  alongY: new THREE.Matrix4().makeBasis(axis(0, 0, 1), axis(1, 0, 0), axis(0, 1, 0)),    // shape (z, x), extruded along y
  alongX: new THREE.Matrix4().makeBasis(axis(0, 1, 0), axis(0, 0, 1), axis(1, 0, 0)),    // shape (y, z), extruded along x
  plank: new THREE.Matrix4().makeBasis(axis(0, 0, -1), axis(0, 1, 0), axis(1, 0, 0)),    // shape (-z, y), extruded along x
};

function createKit(finish) {
  const root = new THREE.Group();
  const geos = new Set();
  const mats = new Map();
  const boxCache = new Map();
  const parts = [];
  const labels = [];
  const grain = finish.wood ? makeGrainTexture() : null;
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf3f1ed, transparent: true, opacity: 0.9, depthTest: false });
  const vec = (a) => (a ? new THREE.Vector3(a[0], a[1], a[2]) : new THREE.Vector3());

  const kit = {
    root, parts, labels, mats, finish,
    geo(g) { geos.add(g); return g; },

    /** Named material. Parts are tinted through these, so anything highlighted needs its own name. */
    mat(name, o = {}) {
      const mat = new THREE.MeshStandardMaterial({
        color: o.color ?? '#999999',
        roughness: o.rough ?? 0.72,
        metalness: o.metal ?? 0,
        map: o.map ?? null,
        transparent: !!o.transparent,
        opacity: o.opacity ?? 1,
        side: o.double ? THREE.DoubleSide : THREE.FrontSide,
        vertexColors: !!o.vertexColors,
      });
      if (o.transparent) mat.depthWrite = false;
      mats.set(name, { mat, base: mat.color.clone(), steps: [] });
      return mat;
    },
    finishMat(name, hex = finish.hex, rough = 0.6, extra = {}) { return kit.mat(name, { color: displayHex(hex), map: grain, rough, ...extra }); },

    /**
     * Cached box. grain: { axis: 'x' | 'y', seed, su, sv } makes the grain run along that axis on the
     * large faces and shifts the UVs so that neighbouring pieces do not look identical.
     */
    box(w, h, d, grainOpt) {
      const key = [w, h, d].map((n) => n.toFixed(5)).join('|') + (grainOpt ? `|${grainOpt.axis}|${grainOpt.seed ?? 0}` : '');
      if (boxCache.has(key)) return boxCache.get(key);
      const g = new THREE.BoxGeometry(w, h, d);
      if (grainOpt) {
        const rnd = mulberry32(977 + (grainOpt.seed ?? 0) * 131);
        const du = rnd(), dv = rnd();
        const su = grainOpt.su ?? 1, sv = grainOpt.sv ?? 1;
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) {
          let u = uv.getX(i), v = uv.getY(i);
          if (grainOpt.axis === 'x') [u, v] = [v, u];
          uv.setXY(i, u * su + du, v * sv + dv);
        }
      }
      boxCache.set(key, g);
      return kit.geo(g);
    },

    /** Extrude a closed 2D outline. basis: 'alongY' | 'alongX' | 'plank' (see BASIS). */
    extrude(outline, length, basis, wood = false) {
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1, curveSegments: 1 });
      if (wood) {
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / GRAIN_TILE);
      }
      g.applyMatrix4(BASIS[basis]);
      return kit.geo(g);
    },

    mesh(geo, material, x = 0, y = 0, z = 0) {
      const mat = typeof material === 'string' ? mats.get(material).mat : material;
      const me = new THREE.Mesh(geo, mat);
      me.position.set(x, y, z);
      me.castShadow = !mat.transparent;
      me.receiveShadow = !mat.transparent;
      return me;
    },

    /**
     * Register an animated part. obj must already sit at its installed ("home") position.
     *   step, delay, dur   when it arrives (see partProgress); out = step at which it leaves again
     *   from, rot          offset / extra rotation it starts with (parent coordinates, radians)
     *   explode            offset at explode = 1
     *   grow               'x' | 'y' | 'z': scale up along that axis instead of flying in
     *   pose(part, p, e)   custom motion; p is the raw 0..1 progress, e the explode amount
     *   parent             another part: obj becomes its child and all offsets are local to it
     */
    part(obj, o = {}) {
      (o.parent ? o.parent.obj : root).add(obj);
      const p = {
        obj,
        step: o.step ?? 0,
        delay: o.delay ?? 0,
        dur: o.dur ?? 0.5,
        out: o.out ?? Infinity,
        from: vec(o.from),
        rot: vec(o.rot),
        explode: vec(o.explode),
        grow: o.grow ?? null,
        pose: o.pose ?? null,
        home: obj.position.clone(),
        homeR: new THREE.Vector3(obj.rotation.x, obj.rotation.y, obj.rotation.z),
      };
      parts.push(p);
      return p;
    },

    /** HTML callout projected from a 3D point. kind 'tag' (dot + text, side 'right' | 'left') or 'dim'. */
    label(o) {
      const l = {
        text: o.text, kind: o.kind ?? 'tag', parent: o.parent ?? root, at: vec(o.at), steps: o.steps ?? [],
        minE: o.minE ?? null, maxE: o.maxE ?? null, early: o.early ?? 0.7, side: o.side ?? 'right', line: null, el: null, on: false,
      };
      labels.push(l);
      return l;
    },

    /** Dimension: thin line from a to b, pushed out by `off`, with the text at its middle. */
    dim(o) {
      const a = vec(o.a), b = vec(o.b), off = vec(o.off);
      const a1 = a.clone().add(off), b1 = b.clone().add(off);
      const a2 = a.clone().addScaledVector(off, 1.18), b2 = b.clone().addScaledVector(off, 1.18);
      const g = kit.geo(new THREE.BufferGeometry().setFromPoints([a, a2, b, b2, a1, b1]));
      const line = new THREE.LineSegments(g, lineMat);
      line.renderOrder = 5;
      line.visible = false;
      (o.parent ?? root).add(line);
      const mid = a1.clone().add(b1).multiplyScalar(0.5);
      const l = kit.label({ ...o, kind: 'dim', at: [mid.x, mid.y, mid.z] });
      l.line = line;
      return l;
    },

    dispose() {
      for (const g of geos) g.dispose();
      for (const { mat } of mats.values()) mat.dispose();
      lineMat.dispose();
      grain?.dispose();
      geos.clear(); mats.clear(); boxCache.clear();
    },
  };
  return kit;
}

/** Put a part at home + offset (+ explode) with an extra rotation. */
function place(p, e, dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0) {
  p.obj.position.set(p.home.x + dx + p.explode.x * e, p.home.y + dy + p.explode.y * e, p.home.z + dz + p.explode.z * e);
  p.obj.rotation.set(p.homeR.x + rx, p.homeR.y + ry, p.homeR.z + rz);
}

/**
 * Two-phase "offer up, then click" motion: the part travels from `from` to its place while held at
 * the angle `rot`, then swings flat.
 */
function clickPose(split = 0.62) {
  return (p, raw, e) => {
    if (raw < split) {
      const k = 1 - easeOutCubic(raw / split);
      place(p, e, p.from.x * k, p.from.y * k, p.from.z * k, p.rot.x, p.rot.y, p.rot.z);
    } else {
      const k = 1 - easeInOutCubic((raw - split) / (1 - split));
      place(p, e, 0, 0, 0, p.rot.x * k, p.rot.y * k, p.rot.z * k);
    }
  };
}

/** Two-phase "approach, then slide home": from -> mid (a fraction of from along x / z) -> home. */
function slidePose(mid, split = 0.6) {
  return (p, raw, e) => {
    if (raw < split) {
      const k = easeOutCubic(raw / split);
      place(p, e, lerp(p.from.x, mid[0], k), lerp(p.from.y, mid[1], k), lerp(p.from.z, mid[2], k));
    } else {
      const k = 1 - easeInOutCubic((raw - split) / (1 - split));
      place(p, e, mid[0] * k, mid[1] * k, mid[2] * k);
    }
  };
}

/** Move every part to where it belongs at timeline position T with explode amount e. */
export function applyParts(parts, T, e) {
  for (const p of parts) {
    const raw = partProgress(T, p.step, p.delay, p.dur, p.out);
    const visible = raw > 0.0005;
    p.obj.visible = visible;
    if (!visible) continue;
    if (p.pose) { p.pose(p, raw, e); continue; }
    const k = 1 - easeOutCubic(raw);
    if (p.grow) {
      place(p, e);
      p.obj.scale[p.grow] = Math.max(1 - k, 0.001);
    } else {
      place(p, e, p.from.x * k, p.from.y * k, p.from.z * k, p.rot.x * k, p.rot.y * k, p.rot.z * k);
    }
  }
}

// =====================================================================================================
// Product: Linerio slat panels (glue-up)
// =====================================================================================================

function buildLinerio(kit, selection) {
  const LINES = linerioModule.LINES ?? LINERIO_LINES_FALLBACK;
  const lineId = LINES[selection?.line] ? selection.line : 'm';
  const line = { ...LINERIO_LINES_FALLBACK[lineId], ...LINES[lineId] };
  const fin = kit.finish;

  const PW = 0.122;                         // panel width, catalogue
  const H = 1.0;                            // drawn height of the section (real panels: 2650 / 3050 mm)
  const D = line.depth;                     // 12 / 21 mm, catalogue
  const B = line.base ?? 0.003;             // backing board, approx
  const SD = D - B;
  const nSlats = Math.max(1, Math.round(PW / line.pitch));
  const pitch = PW / nSlats;
  const trims = LINERIO_TRIMS[lineId] ?? LINERIO_TRIMS.m;
  const lw = trims.left[0] / 1000, lt = trims.left[1] / 1000;
  const rw = trims.right[0] / 1000, rt = trims.right[1] / 1000;
  const uw = LINERIO_U_TRIM[0] / 1000, ut = LINERIO_U_TRIM[1] / 1000;
  const NF = 6, NR = 2;                     // panels on the front wall and round the corner
  const y0 = uw;                            // panels start above the bottom U trim
  const xC = NF * PW;                       // the outer corner of the wall
  const zEnd = D - NR * PW;                 // far end of the return run
  const wallX0 = -(lw + 0.07);
  const wallTop = y0 + H + uw + 0.07;
  const wallDepth = 0.42;

  const baseHex = displayHex(fin.base ?? '#' + new THREE.Color(fin.hex).multiplyScalar(0.8).getHexString());
  kit.mat('wall', { color: '#b9b6b0', rough: 0.95 });
  kit.finishMat('finish');
  kit.mat('base', { color: baseHex, rough: 0.8 });
  kit.mat('tongue', { color: baseHex, rough: 0.8 });
  kit.mat('corner', { color: displayHex(fin.hex), rough: 0.6 });
  kit.mat('adhesive', { color: '#ebe6da', rough: 0.5 });
  kit.mat('arrow', { color: VOX_RED, rough: 0.6, double: true });
  kit.finishMat('trim');

  // wall: one block; its front face (z = 0) and right face (x = xC) carry the panels
  const wall = kit.mesh(kit.box(xC - wallX0, wallTop, wallDepth), 'wall', (xC + wallX0) / 2, wallTop / 2, -wallDepth / 2);
  kit.part(wall, { step: 0, dur: 0.02 });

  const slatGeos = [0, 1, 2].map((s) => kit.box(line.slat, H, SD, { axis: 'y', seed: s + 1, su: line.slat / GRAIN_TILE, sv: H }));
  const baseGeo = kit.box(PW, H, B);
  const tongueGeo = kit.box(0.006, H, B * 0.5);
  const beadLen = H - 0.14;
  const beadGeo = kit.geo(new THREE.CylinderGeometry(0.004, 0.004, beadLen, 8, 1).translate(0, beadLen / 2, 0));

  // origin: bottom-left corner of the panel's back face; slats face +z
  const makePanel = (idx) => {
    const g = new THREE.Group();
    g.add(kit.mesh(baseGeo, 'base', PW / 2, H / 2, B / 2));
    for (let i = 0; i < nSlats; i++) g.add(kit.mesh(slatGeos[(idx + i) % 3], 'finish', i * pitch + pitch / 2, H / 2, B + SD / 2));
    g.add(kit.mesh(tongueGeo, 'tongue', PW + 0.003, H / 2, B * 0.25 + 0.0003));   // approx: edge that slots into the next panel
    return g;
  };
  // two vertical stripes of adhesive on the back of a panel
  const addBeads = (panelPart, timing) => {
    for (const fx of [0.27, 0.73]) {
      const bead = kit.mesh(beadGeo, 'adhesive', PW * fx, 0.07, -0.0005);
      bead.scale.z = 0.6;
      kit.part(bead, { parent: panelPart, grow: 'y', explode: [0, 0, -0.09], ...timing });
    }
  };

  // -- step 0: first panel. Shown from the back while the adhesive goes on, then turned and pressed on.
  const a = PW / 2;
  const firstPose = (p, raw, e) => {
    let ox, oy, oz, th;
    const BACK = Math.PI * 1.13;            // back towards the viewer, turned a little so that the slat edge shows
    if (raw < 0.22) {
      const k = easeOutCubic(raw / 0.22);
      ox = lerp(0.04, 0.02, k); oy = lerp(0.1, 0.03, k); oz = lerp(0.46, 0.3, k); th = BACK;
    } else if (raw < 0.58) {
      ox = 0.02; oy = 0.03; oz = 0.3; th = BACK;
    } else if (raw < 0.84) {
      const k = easeInOutCubic((raw - 0.58) / 0.26);
      ox = lerp(0.02, 0, k); oy = lerp(0.03, 0, k); oz = lerp(0.3, 0.1, k); th = lerp(BACK, Math.PI * 2, k);
    } else {
      const k = easeOutCubic((raw - 0.84) / 0.16);
      ox = 0; oy = 0; oz = lerp(0.1, 0, k); th = 0;
    }
    // rotate about the panel's vertical centre line, not about its left edge
    place(p, e, ox + a * (1 - Math.cos(th)), oy, oz + a * Math.sin(th), 0, th, 0);
  };
  const frontParts = [];
  for (let i = 0; i < NF; i++) {
    const g = makePanel(i);
    g.position.set(i * PW, y0, 0);
    let part;
    if (i === 0) {
      part = kit.part(g, { step: 0, delay: 0, dur: 1, pose: firstPose, explode: [0, 0, 0.16] });
      addBeads(part, { step: 0, delay: 0.26, dur: 0.28 });
    } else {
      const delay = 0.05 + (i - 1) * 0.16;
      part = kit.part(g, { step: 1, delay, dur: 0.3, from: [0.1, 0, 0.18], pose: slidePose([0.035, 0, 0]), explode: [0, 0, 0.16] });
      addBeads(part, { step: 1, delay, dur: 0.01 });
    }
    frontParts.push(part);
  }

  // -- step 1: direction arrows (left to right, bottom up)
  const arrowGeo = (len) => {
    const sw = 0.007, hw = 0.022, hl = 0.05;
    const s = new THREE.Shape([
      new THREE.Vector2(0, -sw), new THREE.Vector2(len - hl, -sw), new THREE.Vector2(len - hl, -hw),
      new THREE.Vector2(len, 0), new THREE.Vector2(len - hl, hw), new THREE.Vector2(len - hl, sw), new THREE.Vector2(0, sw),
    ]);
    return kit.geo(new THREE.ShapeGeometry(s));
  };
  const arrowRight = kit.mesh(arrowGeo(0.5), 'arrow', 0.06, y0 + 0.14, D + 0.03);
  const arrowUp = kit.mesh(arrowGeo(0.5), 'arrow', wallX0 + 0.035, y0 + 0.06, 0.004);
  arrowUp.rotation.z = Math.PI / 2;
  for (const arrow of [arrowRight, arrowUp]) {
    arrow.castShadow = false;
    kit.part(arrow, { step: 1, delay: 0, dur: 0.12, out: 2, from: [0, 0, 0.04] });
  }

  // -- step 2: outer corner; the return run sits on the right face of the wall, turned 90 degrees
  const cornerGeo = kit.box(0.003, H, D);
  const returnParts = [];
  for (let j = 0; j < NR; j++) {
    const g = makePanel(j + 1);
    if (j === 0) g.add(kit.mesh(cornerGeo, 'corner', 0.0015, H / 2, D / 2));   // approx: closed end at the corner
    g.rotation.y = Math.PI / 2;
    g.position.set(xC, y0, D - j * PW);
    const delay = j * 0.42;
    const part = kit.part(g, { step: 2, delay, dur: 0.5, from: [0.2, 0, 0.05], pose: slidePose([0.04, 0, 0]), explode: [0.16, 0, 0] });
    addBeads(part, { step: 2, delay, dur: 0.01 });
    returnParts.push(part);
  }

  // -- step 3: finishing trims (drawn as plain bars of the catalogue width x thickness)
  const trim = (w, h, d, x, y, z, grainAxis, o) => {
    const sorted = [w, h, d].sort((p, q) => q - p);   // grain density from the bar's length and its wider side
    const geo = kit.box(w, h, d, { axis: grainAxis, seed: 5, su: sorted[1] / GRAIN_TILE, sv: sorted[0] });
    return kit.part(kit.mesh(geo, 'trim', x, y, z), { step: 3, dur: 0.36, ...o });
  };
  const trimL = trim(lw, H, lt, -lw / 2, y0 + H / 2, lt / 2, 'y', { delay: 0, from: [-0.12, 0, 0.1], explode: [-0.05, 0, 0.26] });
  const trimR = trim(rt, H, rw, xC + rt / 2, y0 + H / 2, zEnd - rw / 2, 'y', { delay: 0.18, from: [0.1, 0, -0.12], explode: [0.26, 0, -0.05] });
  const uFrontLen = xC + lw + ut;
  const uSideLen = -(zEnd - rw);
  trim(uFrontLen, uw, ut, (xC + ut - lw) / 2, uw / 2, ut / 2, 'x', { delay: 0.36, from: [0, 0, 0.16], explode: [0, -0.02, 0.26] });
  const trimU = trim(uFrontLen, uw, ut, (xC + ut - lw) / 2, y0 + H + uw / 2, ut / 2, 'x', { delay: 0.5, from: [0, 0.1, 0.12], explode: [0, 0.08, 0.26] });
  trim(ut, uw, uSideLen, xC + ut / 2, uw / 2, -uSideLen / 2, 'x', { delay: 0.42, from: [0.16, 0, 0], explode: [0.26, -0.02, 0] });
  trim(ut, uw, uSideLen, xC + ut / 2, y0 + H + uw / 2, -uSideLen / 2, 'x', { delay: 0.56, from: [0.12, 0.1, 0], explode: [0.26, 0.08, 0] });

  // -- callouts
  const mm = (v) => Math.round(v * 1000);
  kit.label({ text: 'VOX adhesive stripes', parent: frontParts[0].obj, at: [PW / 2, H * 0.74, 0], steps: [0], early: 0.3 });
  kit.label({ text: 'Start bottom left', at: [0, y0, D], steps: [1], early: 0.1 });
  kit.label({ text: '90°', at: [xC + D, y0 + H + 0.02, D], steps: [2], maxE: 0.2 });
  kit.label({ text: `L trim ${trims.left[0]} × ${trims.left[1]} mm`, parent: trimL.obj, at: [0, H * 0.18, lt / 2], steps: [3] });
  kit.label({ text: `R trim ${trims.right[0]} × ${trims.right[1]} mm`, parent: trimR.obj, at: [rt / 2, -H * 0.1, 0], steps: [3] });
  kit.label({ text: `U trim ${LINERIO_U_TRIM[0]} × ${LINERIO_U_TRIM[1]} mm`, parent: trimU.obj, at: [-uFrontLen * 0.1, uw / 2, ut / 2], steps: [3] });
  kit.dim({ text: '122 mm', a: [2 * PW, y0 + H + uw, D], b: [3 * PW, y0 + H + uw, D], off: [0, 0.07, 0], steps: [4], maxE: 0.1 });
  kit.dim({ text: '2650 / 3050 mm', a: [-lw, y0, lt], b: [-lw, y0 + H, lt], off: [-0.06, 0, 0], steps: [4], maxE: 0.1 });
  kit.dim({ text: `${mm(D)} mm`, a: [xC, y0 + H * 0.3, D], b: [xC + D, y0 + H * 0.3, D], off: [0, 0, 0.09], steps: [4], maxE: 0.1 });

  return {
    title: `Linerio ${line.label ?? titleCase(lineId)}`,
    finish: fin.label,
    source: 'Linerio catalogue, pages 29–31. Section shown shortened.',
    surface: 'wall',
    steps: [
      { title: 'Adhesive, then press',
        text: 'Apply VOX adhesive to the back of the panel in two vertical stripes, then press the panel onto the wall.',
        dur: 4.6, highlight: ['adhesive'], view: { dir: [-0.3, 0.22, 1] } },
      { title: 'Left to right, bottom up',
        text: 'Always start at the left and work to the right, and from the bottom upwards. Each panel slots into the one before it.',
        dur: 3.4, highlight: ['arrow', 'tongue'], view: { dir: [0.25, 0.22, 1] } },
      { title: 'Outer corner at 90°',
        text: 'At an outer corner, connect the panels carefully: slot one into the other at 90 degrees.',
        dur: 2.4, highlight: ['corner'], view: { dir: [1, 0.3, 0.95] } },
      { title: 'Finishing trims',
        text: 'Trims are glued on like the panels. Pick the left (L) and right (R) trim for your panel line; the universal trim (U) finishes the top and bottom of the wall.',
        dur: 2.8, highlight: ['trim'], view: { dir: [0.8, 0.3, 1] } },
      { title: 'Finished wall',
        text: `Linerio ${line.label ?? ''} panels are 122 mm wide, ${mm(D)} mm thick and 2650 or 3050 mm long. They can also run horizontally or diagonally, and are cut with a handsaw, jigsaw or table saw.`,
        dur: 1.1, highlight: [], view: { dir: [0.6, 0.2, 1] } },
    ],
    light: { key: [-0.55, 1, 0.9], fill: [0.9, 0.3, 0.5], ground: 0x8c8c8c },
    orbit: { maxPolar: Math.PI / 2 - 0.03 },
  };
}

// =====================================================================================================
// Product: Primerra SPC flooring (straight planks and herringbone)
// =====================================================================================================

function buildPrimerra(kit, selection, herringbone) {
  const fin = kit.finish;
  const thick5 = !herringbone && String(selection?.variant) === '5';   // herringbone is 4+1 mm only
  const body = thick5 ? 0.005 : 0.004;           // "4 + 1" / "5 + 1": everything above the backing
  const wear = thick5 ? 0.0005 : 0.0003;         // wear layer, catalogue
  const back = 0.001;                            // IXPE backing, catalogue
  const film = 0.00025, uvl = 0.00025;           // approx: the catalogue gives no thickness for these
  const coreH = body - film - wear - uvl;
  const topT = film + wear + uvl;
  const PL = herringbone ? 0.65 : 1.2192;        // catalogue
  const PWd = herringbone ? 0.15 : 0.1778;       // catalogue
  const lip = herringbone ? 0 : 0.003;           // approx: click-lock drawn as a simple rebated lip
  const SLAB = 0.05;
  kit.root.position.y = SLAB;

  kit.mat('slab', { color: '#a3a19c', rough: 0.95 });
  kit.mat('core', { color: '#d9d5cd', rough: 0.8 });
  kit.mat('backing', { color: '#35373c', rough: 0.9 });
  kit.finishMat('finish', fin.hex, 0.5);
  // approx: neighbouring planks get a slightly different tone so that the joints can be seen
  const tone = (f) => '#' + new THREE.Color(fin.hex).multiplyScalar(f).getHexString();
  kit.finishMat('finishB', tone(0.9), 0.5);
  kit.finishMat('finishC', tone(1.1), 0.5);
  const decorMats = ['finish', 'finishB', 'finishC'];
  kit.mat('wearL', { color: '#f4f6f8', rough: 0.2, transparent: true, opacity: 0.3 });
  kit.mat('uvL', { color: '#ffffff', rough: 0.1, transparent: true, opacity: 0.3 });
  kit.mat('lip', { color: '#d9d5cd', rough: 0.8 });
  kit.mat('line', { color: '#ece8df', rough: 0.9 });
  kit.mat('mark', { color: VOX_RED, rough: 0.7 });

  // SPC core cross-section across the plank (z, y): lower lip on one long edge, overhang on the other
  const coreOutline = [
    [lip, 0], [PWd + lip, 0], [PWd + lip, coreH * 0.4], [PWd, coreH * 0.4],
    [PWd, coreH], [0, coreH], [0, coreH * 0.45], [lip, coreH * 0.45],
  ].map(([z, y]) => [-z, y]);
  const coreGeos = new Map();
  const coreGeo = (len) => {
    const key = len.toFixed(4);
    if (!coreGeos.has(key)) coreGeos.set(key, lip ? kit.extrude(coreOutline, len, 'plank') : kit.box(len, coreH, PWd));
    return coreGeos.get(key);
  };
  const decorGeo = (len, thickness, seed) => kit.box(len, thickness, PWd, { axis: 'x', seed, su: PWd / GRAIN_TILE, sv: len });
  const addCore = (g, len) => {
    if (lip) {
      g.add(kit.mesh(coreGeo(len), 'core', 0, back, 0));
      g.add(kit.mesh(kit.box(len, 0.0006, lip), 'lip', len / 2, back + coreH * 0.4 + 0.0003, PWd + lip / 2));
    } else {
      g.add(kit.mesh(coreGeo(len), 'core', len / 2, back + coreH / 2, PWd / 2));
    }
  };
  // complete plank; origin: start end, tongue-side long edge, underside
  const makePlank = (len, seed) => {
    const g = new THREE.Group();
    g.add(kit.mesh(kit.box(len, back, PWd), 'backing', len / 2, back / 2, PWd / 2 + lip));
    addCore(g, len);
    g.add(kit.mesh(decorGeo(len, topT, seed), decorMats[seed % 3], len / 2, back + coreH + topT / 2, PWd / 2));
    return g;
  };

  // -- the "hero" plank is built from its five layers (catalogue p.18)
  const heroGroup = new THREE.Group();
  const hero = { part: null, layers: {} };
  const placeHero = (x, z, ry) => {
    heroGroup.position.set(x, 0, z);
    heroGroup.rotation.y = ry;
    hero.part = kit.part(heroGroup, { step: 0, dur: 0.01 });
    const gap = 0.09;
    const layer = (name, obj, i) => {
      hero.layers[name] = kit.part(obj, { parent: hero.part, step: 0, delay: i * 0.14, dur: 0.34, from: [0, 0.1, 0], explode: [0, gap * i, 0] });
    };
    layer('backing', kit.mesh(kit.box(PL, back, PWd), 'backing', PL / 2, back / 2, PWd / 2 + lip), 0);
    const coreGroup = new THREE.Group();
    addCore(coreGroup, PL);
    layer('core', coreGroup, 1);
    let y = back + coreH;
    layer('film', kit.mesh(decorGeo(PL, film, 0), 'finish', PL / 2, y + film / 2, PWd / 2), 2);
    y += film;
    layer('wear', kit.mesh(kit.box(PL, wear, PWd), 'wearL', PL / 2, y + wear / 2, PWd / 2), 3);
    y += wear;
    layer('uv', kit.mesh(kit.box(PL, uvl, PWd), 'uvL', PL / 2, y + uvl / 2, PWd / 2), 4);
  };
  const layerLabels = (labelRightAtFarEdge) => {
    const names = [
      ['uv', 'UV layer', back + body],
      ['wear', `Wear layer ${wear * 1000} mm`, back + body - uvl],
      ['film', 'Colour film', back + coreH + film],
      ['core', 'SPC core', back + coreH / 2],
      ['backing', 'IXPE backing 1 mm', back / 2],
    ];
    // labels sit on the layer objects (children of the hero), so they follow the explode slider
    names.forEach(([name, text, y], i) => {
      const obj = hero.layers[name].obj;
      // alternate between the two corners of the plank end, text to the right / to the left
      const right = i % 2 === 0;
      const zEdge = right === labelRightAtFarEdge ? 0 : PWd;
      const at = obj.isGroup ? [PL, y, zEdge] : [PL / 2, 0, zEdge - PWd / 2];
      kit.label({ text, parent: obj, at, steps: [0], minE: 0.45, early: 0.75, side: right ? 'right' : 'left' });
    });
  };
  const top = back + body;
  const variantLabel = thick5 ? '5 + 1 mm' : '4 + 1 mm';
  // while exploded the clear layers are more visible; assembled they almost disappear
  const onExplode = (e) => {
    kit.mats.get('wearL').mat.opacity = 0.08 + 0.26 * e;
    kit.mats.get('uvL').mat.opacity = 0.08 + 0.26 * e;
  };

  if (!herringbone) {
    const x0 = 0.06, z0 = 0.04;
    const runEnd = x0 + 1.72;
    const slabW = runEnd + 0.06, slabD = 0.78;
    kit.part(kit.mesh(kit.box(slabW, SLAB, slabD), 'slab', slabW / 2, -SLAB / 2, slabD / 2), { step: 2, dur: 0.3, grow: 'x' });
    placeHero(x0, z0, 0);
    layerLabels(true);

    const cutA = runEnd - (x0 + PL);          // offcut that finishes rows 1 and 3
    const cutB = 0.55;                        // approx: rows are drawn with staggered end joints
    const rowZ = (r) => z0 + r * PWd;
    const put = (len, seed, x, r, o) => {
      const g = makePlank(len, seed);
      g.position.set(x, 0, rowZ(r));
      return kit.part(g, o);
    };
    // step 2: finish the first row, end to end
    put(cutA, 2, x0 + PL, 0, { step: 2, delay: 0.1, dur: 0.7, from: [0.12, 0.1, 0], rot: [0, 0, 0.2], pose: clickPose(0.6), explode: [0.09, 0, 0] });
    // step 3: the following rows are angled into the long edge and lowered
    const click = (delay, r, second) => ({
      step: 3, delay, dur: 0.28, from: [0, 0.03, 0.13], rot: [-0.36, 0, 0], pose: clickPose(0.6),
      explode: [second ? 0.09 : 0, 0, 0.08 * r],
    });
    put(cutB, 3, x0, 1, click(0, 1, false));
    put(runEnd - x0 - cutB, 4, x0 + cutB, 1, click(0.22, 1, true));
    put(PL, 5, x0, 2, click(0.48, 2, false));
    put(cutA, 6, x0 + PL, 2, click(0.7, 2, true));

    const h = hero.part.obj;
    kit.dim({ text: '1219.2 mm', parent: h, a: [0, top, 0], b: [PL, top, 0], off: [0, 0, -0.12], steps: [1], maxE: 0.15 });
    kit.dim({ text: '177.8 mm', parent: h, a: [0, top, 0], b: [0, top, PWd], off: [-0.07, 0, 0], steps: [1], maxE: 0.15 });
    kit.label({ text: `${variantLabel} thick`, parent: h, at: [PL, top / 2, 0], steps: [1], maxE: 0.15 });
    kit.label({ text: 'Click-lock edge', parent: h, at: [PL * 0.3, back + coreH * 0.4, PWd + lip], steps: [3], maxE: 0.15, early: 0.2 });
    kit.label({ text: '1219.2 × 177.8 mm', at: [x0 + PL * 0.5, top, rowZ(2) + PWd / 2], steps: [4], maxE: 0.15 });

    return {
      title: 'Primerra SPC flooring',
      finish: `${fin.label} · ${variantLabel}`,
      source: 'Primerra catalogue, pages 16–23.',
      surface: 'floor',
      onExplode,
      steps: [
        { title: 'Five layers in one plank',
          text: `From the top: UV layer, ${wear * 1000} mm wear layer, colour film, SPC core and a 1 mm IXPE backing.`,
          dur: 2.6, explode: 1, highlight: [], view: { dir: [1, 0.42, 0.42] } },
        { title: 'Click-lock plank',
          text: `Each plank is 1219.2 × 177.8 mm and ${variantLabel} thick, with a click-lock profile along its edges.`,
          dur: 1.4, highlight: ['lip'], view: { dir: [0.25, 0.8, 1] } },
        { title: 'Lay the first row',
          text: 'Lay the first row and join the planks end to end with the click-lock.',
          dur: 2.0, highlight: [], view: { dir: [0.45, 0.6, 1] } },
        { title: 'Angle, lower, click',
          text: 'Offer the next plank up to the long edge at an angle and lower it. The click-lock closes the joint, so there are no unwanted gaps between floorboards.',
          dur: 4.2, highlight: ['lip'], view: { dir: [0.7, 0.8, 1] } },
        { title: 'Finished floor',
          text: `Primerra ${variantLabel}: ${wear * 1000} mm wear layer on an SPC core with a 1 mm IXPE backing. The same construction comes as herringbone planks of 650 × 150 mm.`,
          dur: 1.1, highlight: [], view: { dir: [0.35, 0.8, 1] } },
      ],
      light: { key: [-0.6, 1, 0.5], fill: [0.8, 0.5, 0.7], ground: 0x8c8c8c },
      orbit: { maxPolar: Math.PI / 2 - 0.03 },
    };
  }

  // ---- herringbone -----------------------------------------------------------------------------------
  const K = 4, SIDE = 3;
  const rects = herringboneLayout(PL, PWd, K, SIDE);
  const X0 = 0.06;
  const zHalf = (2 * PL + PWd / 2) / Math.SQRT2 + 0.05;
  const ZC = zHalf;                              // room centre line runs along x at z = ZC
  const toWorld = (pa, pb) => [X0 + (pa + pb) / Math.SQRT2, ZC + (pa - pb - (PL - PWd / 2)) / Math.SQRT2];
  let maxX = 0;
  for (const r of rects) maxX = Math.max(maxX, toWorld(r.a1, r.b1)[0]);
  const slabW = maxX + 0.06, slabD = zHalf * 2;
  kit.part(kit.mesh(kit.box(slabW, SLAB, slabD), 'slab', slabW / 2, -SLAB / 2, slabD / 2), { step: 2, dur: 0.3, grow: 'x' });

  // centred plank: decor on top, core colour on the sides, backing underneath
  const plankMats = decorMats.map((d) => ['core', 'core', d, 'backing', 'core', 'core'].map((n) => kit.mats.get(n).mat));
  const plankGeos = [1, 2, 3].map((s) => kit.box(PL, back + body, PWd, { axis: 'x', seed: s, su: PWd / GRAIN_TILE, sv: PL }));
  const placed = {};
  let nCentre = 0, nSide = 0;
  for (const r of rects) {
    const [cx, cz] = toWorld((r.a0 + r.a1) / 2, (r.b0 + r.b1) / 2);
    const ry = r.kind === 'A' ? -Math.PI / 4 : Math.PI / 4;
    const spread = [(cx - slabW / 2) * 0.22, 0, (cz - ZC) * 0.3];
    if (r.kind === 'A' && r.k === 0 && r.m === 0) {
      // hero = first A plank; its origin is a corner: (a, b) = (0, W)
      const [hx, hz] = toWorld(0, PWd);
      placeHero(hx, hz, ry);
      hero.part.explode.set(spread[0], 0, spread[2]);
      continue;
    }
    const variant = (r.k * 2 + (r.kind === 'A' ? 0 : 1) + (r.m + 1)) % 3;
    const me = kit.mesh(plankGeos[variant], plankMats[variant], cx, (back + body) / 2, cz);
    me.rotation.y = ry;
    const sideSign = Math.sign(cz - ZC) || 1;
    let o;
    if (r.m === 0 && r.k === 0) {
      o = { step: 1, delay: 0.1, dur: 0.7, from: [0.12, 0.05, sideSign * 0.16], rot: [0, 0, 0] };       // first B plank
    } else if (r.m === 0) {
      o = { step: 3, delay: nCentre++ * 0.14, dur: 0.26, from: [0.1, 0.1, sideSign * 0.12] };
    } else {
      o = { step: 4, delay: nSide++ * 0.14, dur: 0.26, from: [0.04, 0.1, sideSign * 0.16] };
    }
    const part = kit.part(me, { ...o, explode: spread });
    if (r.m === 0 && r.k === 0) placed.firstB = part;
  }
  layerLabels(true);

  // room centre line on the subfloor, plus a short red marker across the first V while it is aligned
  const lineLen = slabW - 0.04;
  const lineGeo = kit.geo(new THREE.BoxGeometry(lineLen, 0.0008, 0.012).translate(lineLen / 2, 0, 0));
  kit.part(kit.mesh(lineGeo, 'line', 0.02, 0.0005, ZC), { step: 2, delay: 0, dur: 0.6, grow: 'x' });
  const vEnd = toWorld(PL + PWd, PWd)[0];
  const markLen = vEnd - X0 + 0.04;
  const markGeo = kit.geo(new THREE.BoxGeometry(markLen, 0.0008, 0.01).translate(markLen / 2, 0, 0));
  const mark = kit.mesh(markGeo, 'mark', X0 - 0.02, top + 0.0006, ZC);
  mark.castShadow = false;
  kit.part(mark, { step: 2, delay: 0.45, dur: 0.4, out: 3, grow: 'x' });

  const h = hero.part.obj;
  kit.label({ text: 'A', parent: h, at: [PL * 0.4, top, PWd / 2], steps: [1, 2], maxE: 0.15 });
  kit.label({ text: 'B', parent: placed.firstB.obj, at: [-PL * 0.1, (back + body) / 2, 0], steps: [1, 2], maxE: 0.15 });
  kit.dim({ text: '650 mm', parent: h, a: [0, top, PWd], b: [PL, top, PWd], off: [0, 0, 0.06], steps: [1], maxE: 0.15 });
  kit.dim({ text: '150 mm', parent: h, a: [0, top, 0], b: [0, top, PWd], off: [-0.06, 0, 0], steps: [1], maxE: 0.15 });
  kit.label({ text: 'Room centre line', at: [slabW - 0.12, 0, ZC], steps: [2, 3] });

  const heroEnd = toWorld(PL, PWd / 2);
  const vCentre = toWorld(PL * 0.75, PWd * 0.5);
  return {
    title: 'Primerra Herringbone',
    finish: `${fin.label} · 4 + 1 mm`,
    source: 'Primerra catalogue, pages 18 and 32–35.',
    surface: 'floor',
    onExplode,
    steps: [
      { title: 'Five layers in one plank',
        text: 'From the top: UV layer, 0.3 mm wear layer, colour film, SPC core and a 1 mm IXPE backing.',
        dur: 2.6, explode: 1, highlight: [], view: { dir: [0.9, 0.5, 0.35] } },
      { title: 'A and B planks',
        text: 'Herringbone planks are 650 × 150 mm and come as A and B, left and right, planks. Make sure you have both before you start.',
        dur: 2.2, highlight: [], view: { dir: [0.1, 0.85, 1] } },
      { title: 'Work from the room centre line',
        text: 'Mark the centre line of the room and align the markings on the planks with it. That sets the correct angle and keeps the installation straight.',
        dur: 2.2, highlight: ['line'], view: { dir: [0, 0.85, 1] } },
      { title: 'Finish the first V row',
        text: 'Complete the first V row along the centre line before laying anything else.',
        dur: 3.4, highlight: [], view: { dir: [0, 0.9, 1] } },
      { title: 'Continue to the sides',
        text: 'Then continue from the V row out to the sides. Plan the floor along the longest wall or the direction of the light for the most pleasing result.',
        dur: 3.2, highlight: [], view: { dir: [0.05, 1, 1] } },
    ],
    light: { key: [-0.6, 1, 0.45], fill: [0.8, 0.5, 0.7], ground: 0x8c8c8c },
    orbit: { maxPolar: Math.PI / 2 - 0.03 },
  };
}

// =====================================================================================================
// Products: click panels on battens (Infratop, Fronto, Max-3, Welo)
// =====================================================================================================
// W / c (panel and cover width), lengths and trim codes are catalogue values. boards, D, g, gw
// (number of boards per panel, profile depth, groove depth and width) are approx.

const CLADDING = {
  infratop: {
    title: 'Infratop ceiling panel', code: 'SV(P) 08', surface: 'ceiling', orient: 'ceiling',
    W: 0.340, c: 0.300, boards: 3, D: 0.010, g: 0.005, gw: 0.010,
    source: 'All-product brochure, pages 8–12; Fronto catalogue, page 18 (shared trims and substructure).',
    edgeTrim: ['j', 'SV(P) 15 J-trim'], endTrim: 'SV(P) 15 J-trim', jointTrim: 'SV(P) 18 joint trim',
    trimsText: 'Finishing trims frame the panel field: the SV(P) 15 J-trim at the edges and the SV(P) 18 joint trim where two panel lengths meet.',
    doneTitle: 'Finished ceiling',
    doneText: 'Panel SV(P) 08: 340 mm wide, 300 mm cover, 3050 or 3850 mm long. Infratop Connex panels (3000 mm) join end to end without additional accessories.',
    lengthLabel: '3050 / 3850 mm long',
  },
  fronto: {
    title: 'Fronto slat panel', code: 'SV(P) 06', surface: 'wall', orient: 'wallV',
    W: 0.283, c: 0.250, boards: 4, D: 0.016, g: 0.011, gw: 0.014,
    source: 'Fronto catalogue, pages 18–19.',
    edgeTrim: ['j', 'SV(P) 15 J-trim'], endTrim: 'SV(P) 15 J-trim', jointTrim: 'SV(P) 18 joint trim',
    trimsText: 'Finishing trims frame the panel field: the SV(P) 15 J-trim at the edges and the SV(P) 18 joint trim where two panel lengths meet. Outside corners take the SV(P) 12 trim.',
    doneTitle: 'Finished wall',
    doneText: 'Panel SV(P) 06: 283 mm wide, 250 mm cover, 3050 mm long. Fronto can run vertically or horizontally, on a wall or a ceiling.',
    lengthLabel: '3050 mm long',
  },
  max3: {
    title: 'Max-3 facade panel', code: 'SXP 05', surface: 'facade', orient: 'wallH',
    W: 0.288, c: 0.250, boards: 2, D: 0.014, g: 0.005, gw: 0.008,
    source: 'Max-3 catalogue, pages 11–12.',
    edgeTrim: ['starter', 'SV 11 starter trim'], endTrim: 'SVP 15 connector', jointTrim: 'SVP 18 joint trim',
    trimsText: 'The SV 11 starter trim carries the first panel. SVP 15 connectors close the ends and the SVP 18 joint trim sits where two panel lengths meet.',
    doneTitle: 'Finished facade',
    doneText: 'Panel SXP 05: 288 mm wide, 250 mm cover, 3850 mm long, installed horizontally or vertically. Corners take the SVP 12 and SVP 13 trims; the SV 11.5 trim ventilates the bottom edge.',
    lengthLabel: '3850 mm long',
  },
  welo: {
    title: 'Welo ceiling and wall panel', code: 'SV(P) 22', surface: 'wall', orient: 'wallV',
    W: 0.276, c: 0.247, boards: 5, D: 0.014, g: 0.009, gw: 0.022,
    source: 'Welo catalogue, page 8. Batten substructure as for the Fronto and Infratop panels.',
    edgeTrim: ['j', 'SV(P) 15 J-trim'], endTrim: 'SV(P) 15 J-trim', jointTrim: 'SV(P) 18 joint trim',
    trimsText: 'Colour-matched trims finish the lamellas: the SV(P) 15 J-trim at the edges and the SV(P) 18 joint trim where two panel lengths meet.',
    doneTitle: 'Finished wall',
    doneText: 'Panel SV(P) 22: 276 mm wide, 247 mm cover, 3050 mm long. Welo is for interior use only, horizontal or vertical, on walls and ceilings.',
    lengthLabel: '3050 mm long',
  },
};

function buildCladding(kit, productId) {
  const P = CLADDING[productId];
  const fin = kit.finish;
  const { W, c, D } = P;
  // Everything is built "wall with vertical panels": u = x across the panels, v = y along them,
  // w = z away from the battens. The root is then turned for ceilings and horizontal cladding.
  const t = 0.002;                      // drawn wall thickness of the extrusions, approx
  const w0 = t;                         // panels sit on the trim flanges
  const N = 4;                          // panels shown
  const L1 = 0.9, GAP = 0.008, STUB = 0.24;
  const fieldU = N * c;
  const pocket = w0 + D + t + 0.002;    // depth of the trim pockets, sized to the drawn profile
  const BT = 0.025, BW = 0.04;          // batten section, approx
  const vEnd = L1 + GAP + STUB;
  const prof = claddingProfile(P, t, w0);

  kit.mat('wall', { color: '#b9b6b0', rough: 0.95 });
  kit.mat('batten', { color: '#8d8982', rough: 0.85 });
  kit.finishMat('finish', fin.hex, 0.6, { vertexColors: true });
  kit.finishMat('trim');
  kit.mat('lock', { color: displayHex(fin.hex), rough: 0.6 });
  kit.mat('slot', { color: '#161616', rough: 0.9 });
  kit.mat('screw', { color: '#c9c9c9', rough: 0.4, metal: 0.5 });

  // -- substrate and battens (step 0)
  const subU0 = -0.07, subU1 = fieldU + 0.18, subV0 = -0.07, subV1 = vEnd + 0.11;
  const substrate = kit.mesh(kit.box(subU1 - subU0, subV1 - subV0, 0.06), 'wall', (subU0 + subU1) / 2, (subV0 + subV1) / 2, -BT - 0.03);
  kit.part(substrate, { step: 0, dur: 0.02, explode: [0, 0, -0.1] });
  const battenV = [0.05, 0.45, L1 + GAP / 2, vEnd - 0.04];
  const batU0 = -0.03, batU1 = fieldU + 0.14;
  const battenGeo = kit.box(batU1 - batU0, BW, BT);
  battenV.forEach((v, i) => {
    kit.part(kit.mesh(battenGeo, 'batten', (batU0 + batU1) / 2, v, -BT / 2), { step: 0, delay: 0.1 + i * 0.17, dur: 0.36, from: [0.2, 0, 0.22] });
  });

  // -- trims (step 1)
  const h = t / 2;
  const jLine = [[0.04, h], [-h, h], [-h, pocket], [0.02, pocket]];                 // J-trim: flange, pocket, front lip
  const starterLip = prof.groove;
  const starterLine = [[0.046, h], [-h, h], [-h, starterLip], [0.006, starterLip]]; // starter: flange and a lip for the hook
  const edgeLen = vEnd + 0.03 + t;
  const edgeLine = P.edgeTrim[0] === 'starter' ? starterLine : jLine;
  const edgeGeo = kit.extrude(strokeOutline(edgeLine, t).map(([u, w]) => [w, u]), edgeLen, 'alongY', true);
  const edge = kit.part(kit.mesh(edgeGeo, 'trim', 0, -t, 0), { step: 1, delay: 0, dur: 0.4, from: [-0.05, 0, 0.2], explode: [-0.05, 0, 0.1] });
  const endU0 = 0.0205, endLen = fieldU + 0.12 - endU0;
  const endGeo = kit.extrude(strokeOutline(jLine, t), endLen, 'alongX', true);
  const end = kit.part(kit.mesh(endGeo, 'trim', endU0, 0, 0.0003), { step: 1, delay: 0.22, dur: 0.4, from: [0, -0.05, 0.2], explode: [0, -0.05, 0.1] });
  const jointV = L1 + GAP / 2;
  const joint = new THREE.Group();          // SV(P) 18: back flange 76 mm, web, visible face 42 mm (catalogue: ±76, ±42)
  const jw = kit.box(endLen, 0.076, t, { axis: 'x', seed: 2, su: 0.076 / GRAIN_TILE, sv: endLen });
  const jf = kit.box(endLen, 0.042, t, { axis: 'x', seed: 3, su: 0.042 / GRAIN_TILE, sv: endLen });
  joint.add(kit.mesh(jw, 'trim', 0, 0, h + 0.0006));
  joint.add(kit.mesh(kit.box(endLen, t, pocket), 'trim', 0, 0, pocket / 2));
  joint.add(kit.mesh(jf, 'trim', 0, 0, pocket + h));
  joint.position.set(endU0 + endLen / 2, jointV, 0);
  const jointPart = kit.part(joint, { step: 1, delay: 0.44, dur: 0.4, from: [0.1, 0, 0.16], explode: [0, 0.03, 0.1] });

  // -- panels (steps 2 and 3)
  const outline = strokeOutline(prof.points, t).map(([u, w]) => [w, u]);
  const mainLen = L1 - 0.005;
  // cheap groove occlusion: vertices below the face are darkened (the material uses vertex colours)
  const shadeGrooves = (geo) => {
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const w = pos.getZ(i);
      const k = w < prof.groove - t ? 0.8 : lerp(0.55, 1, clamp01((w - prof.groove) / (prof.face - prof.groove)));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  const mainGeo = shadeGrooves(kit.extrude(outline, mainLen, 'alongY', true));
  const stubGeo = shadeGrooves(kit.extrude(outline, STUB, 'alongY', true));
  const hemTop = prof.hem + h;
  // factory nail slots in the hem: small dark marks (slot size and spacing approx)
  const slotGeo = (len) => {
    const pos = [], idx = [];
    const sw = 0.005, sl = 0.022, pitchV = 0.05;
    const count = Math.floor((len - 0.02) / pitchV);
    for (let i = 0; i < count; i++) {
      const v = 0.02 + i * pitchV;
      const u0 = prof.hemCentre - sw / 2, u1 = prof.hemCentre + sw / 2;
      const i0 = pos.length / 3;
      pos.push(u0, v, 0, u1, v, 0, u1, v + sl, 0, u0, v + sl, 0);
      idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return kit.geo(geo);
  };
  const slotsMain = slotGeo(mainLen), slotsStub = slotGeo(STUB);
  const lockMain = kit.box(prof.shelfExtra - 0.001, mainLen, 0.0006);
  const lockStub = kit.box(prof.shelfExtra - 0.001, STUB, 0.0006);
  const screwGeo = kit.geo(new THREE.CylinderGeometry(0.0045, 0.0045, 0.003, 10, 1).rotateX(Math.PI / 2));
  const makePanel = (geo, slots, lock, len) => {
    const grp = new THREE.Group();
    grp.add(kit.mesh(geo, 'finish'));
    const marks = kit.mesh(slots, 'slot', 0, 0, hemTop + 0.0002);
    marks.castShadow = false;
    grp.add(marks);
    grp.add(kit.mesh(lock, 'lock', c + prof.shelfExtra / 2, len / 2, prof.groove + h + 0.0004));
    return grp;
  };
  const tilt = [0, -0.3, 0];              // hem edge lifted while the hook edge is offered up
  const mainV0 = 0.003;
  const stubV0 = L1 + GAP;
  let lastPanel = null;
  let firstScrews = null;
  for (let i = 0; i < N; i++) {
    const u = 0.001 + i * c;
    const ex = [i * 0.035, 0, 0.22];
    const panel = makePanel(mainGeo, slotsMain, lockMain, mainLen);
    panel.position.set(u, mainV0, 0);
    const first = i === 0;
    const delay = first ? 0 : (i - 1) * 0.2;
    const dur = first ? 0.62 : 0.22;
    lastPanel = kit.part(panel, { step: first ? 2 : 3, delay, dur, from: [0.03, 0, 0.2], rot: tilt, pose: clickPose(0.6), explode: ex });
    // fixings through the nail slots, one per batten
    const screws = new THREE.Group();
    for (const v of battenV.slice(0, 2)) screws.add(kit.mesh(screwGeo, 'screw', prof.hemCentre, v - mainV0, hemTop + 0.0015));
    screws.position.set(u, mainV0, 0);
    const sp = kit.part(screws, { step: first ? 2 : 3, delay: first ? 0.7 : delay + 0.2, dur: first ? 0.22 : 0.08, from: [0, 0, 0.07], explode: [ex[0], 0, 0.36] });
    if (first) firstScrews = sp;
    // short second length beyond the joint trim
    const stub = makePanel(stubGeo, slotsStub, lockStub, STUB);
    stub.add(kit.mesh(screwGeo, 'screw', prof.hemCentre, battenV[3] - stubV0, hemTop + 0.0015));
    stub.position.set(u, stubV0, 0);
    kit.part(stub, { step: 3, delay: 0.66 + i * 0.05, dur: 0.18, from: [0.03, 0.05, 0.2], rot: tilt, pose: clickPose(0.6), explode: [ex[0], 0.07, 0.22] });
  }

  // -- orientation
  const root = kit.root;
  if (P.orient === 'ceiling') {
    root.rotation.x = Math.PI / 2;        // v -> +z, w -> down
    root.position.set(0, 3.4, 0);        // high enough for the camera to stay above the floor when it steps back
  } else if (P.orient === 'wallH') {
    root.rotation.z = Math.PI / 2;        // u -> up, v -> -x
    root.position.set(subV1, -subU0, 0);
  } else {
    root.position.set(0, -subV0, 0);
  }
  root.updateMatrixWorld(true);
  const world = (u, v, w) => root.localToWorld(new THREE.Vector3(u, v, w)).toArray();

  // -- callouts
  const faceW = w0 + D;
  kit.label({ text: 'Metal or wooden battens', at: [batU1, battenV[1], -BT / 2], steps: [0] });
  kit.label({ text: P.edgeTrim[1], parent: edge.obj, at: [0, vEnd * 0.42, pocket * 0.6], steps: [1] });
  if (P.endTrim !== P.edgeTrim[1]) kit.label({ text: P.endTrim, parent: end.obj, at: [endLen * 0.45, 0, pocket], steps: [1] });
  kit.label({ text: P.jointTrim, parent: jointPart.obj, at: [endLen * 0.18, 0, pocket + t], steps: [1] });
  kit.label({ text: 'Factory nail slots', parent: firstScrews.obj, at: [prof.hemCentre, battenV[1] - mainV0 + 0.1, hemTop], steps: [2] });
  kit.label({ text: 'Click lock', parent: lastPanel.obj, at: [c + 0.004, mainLen * 0.62, prof.groove], steps: [3], early: 0.6 });
  const uA = (N - 2) * c + 0.001, uB = (N - 1) * c + 0.001;
  kit.dim({ text: `${Math.round(c * 1000)} mm cover`, a: [uA, L1 * 0.72, faceW], b: [uB, L1 * 0.72, faceW], off: [0, 0, 0.035], steps: [4], maxE: 0.1 });
  kit.dim({ text: `${Math.round(W * 1000)} mm panel`, a: [uB, vEnd, faceW], b: [uB + W, vEnd, faceW], off: [0, 0.1, 0.02], steps: [4], maxE: 0.1 });
  kit.label({ text: P.lengthLabel, at: [fieldU * 0.25, L1 * 0.3, faceW], steps: [4], maxE: 0.1 });

  const name = { infratop: 'Infratop', fronto: 'Fronto', max3: 'Max-3', welo: 'Welo' }[productId];
  const dirs = {
    ceiling: { wide: [0.6, -0.62, 0.8], close: [0.55, -0.62, 0.6], key: [-0.4, 1, 0.6], fill: [0.5, -1, 0.7], ground: 0xc4c4c4, maxPolar: 2.75 },
    wallV: { wide: [0.6, 0.25, 1], close: [0.5, 0.2, 1], key: [-0.55, 1, 0.9], fill: [0.9, 0.3, 0.5], ground: 0x8c8c8c, maxPolar: Math.PI / 2 - 0.03 },
    wallH: { wide: [0.5, 0.3, 1], close: [0.6, 0.4, 1], key: [-0.55, 1, 0.9], fill: [0.9, 0.3, 0.5], ground: 0x8c8c8c, maxPolar: Math.PI / 2 - 0.03 },
  }[P.orient];
  const mid = world(fieldU / 2, vEnd / 2, 0);
  return {
    title: P.title,
    finish: `${P.code} · ${fin.label}`,
    source: P.source,
    surface: P.surface,
    steps: [
      { title: 'Substructure',
        text: `${name} panels are mounted on a standard substructure of metal or wooden battens, without the need for special tools.`,
        dur: 2.2, highlight: ['batten'], view: { dir: dirs.wide } },
      { title: 'System trims',
        text: P.trimsText,
        dur: 2.6, highlight: ['trim'], view: { dir: dirs.wide } },
      { title: 'First panel',
        text: 'Seat the first panel in the trim and fix it to every batten through the factory-made nail slots.',
        dur: 3.0, highlight: ['screw'], view: { dir: dirs.close } },
      { title: 'Click and repeat',
        text: `Each following panel clicks into the built-in lock of the one before and covers its nail slots. A ${Math.round(W * 1000)} mm panel covers ${Math.round(c * 1000)} mm.`,
        dur: 4.6, highlight: ['lock'], view: { dir: dirs.close } },
      { title: P.doneTitle,
        text: P.doneText,
        dur: 1.1, highlight: [], view: { dir: dirs.wide } },
    ],
    light: { key: dirs.key, fill: dirs.fill, ground: dirs.ground },
    orbit: { maxPolar: dirs.maxPolar },
  };
}

// =====================================================================================================
// Model assembly
// =====================================================================================================

/**
 * Build the complete model for a product. No DOM or WebGL needed (without a document the wood grain
 * texture is simply left out), so this also runs under node for tests.
 */
export function buildModel(productId, selection) {
  if (!supportedProducts.includes(productId)) throw new Error(`install view: unsupported product "${productId}"`);
  const finish = resolveFinish(productId, selection);
  const kit = createKit(finish);
  let def;
  if (productId === 'linerio') def = buildLinerio(kit, selection);
  else if (productId === 'primerra') def = buildPrimerra(kit, selection, false);
  else if (productId === 'primerra-herringbone') def = buildPrimerra(kit, selection, true);
  else def = buildCladding(kit, productId);

  def.steps.forEach((step, i) => {
    for (const name of step.highlight ?? []) kit.mats.get(name)?.steps.push(i);
  });
  kit.root.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(kit.root);
  let triangles = 0;
  kit.root.traverse((o) => {
    if (o.isMesh) triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  return { ...def, productId, finishInfo: finish, kit, root: kit.root, parts: kit.parts, labels: kit.labels, bbox, triangles };
}

const FIT_SAMPLES = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1];
export const DEFAULT_MARGINS = { l: 0.06, r: 0.06, t: 0.1, b: 0.12 };
/** Margins (fractions) for a stage of that size in px: clear of the hint at the top and of the explode / reset controls at the bottom. */
export function stageMargins(stageW, stageH) {
  const side = Math.min(0.12, Math.max(0.05, 30 / Math.max(1, stageW)));
  return { l: side, r: side, t: Math.min(0.2, 54 / Math.max(1, stageH)), b: Math.min(0.24, 74 / Math.max(1, stageH)) };
}
const _corner = new THREE.Vector3();

/**
 * Everything the camera has to keep in view during a step: the corners of the bounding boxes of all
 * visible meshes, sampled while the step animates and at rest, plus the anchor points of its callouts.
 * Moves the parts about; call applyParts() afterwards to put them back. Returns flat [x, y, z, ...].
 */
export function stepPoints(model, stepIndex, explode) {
  const e = explode ?? model.steps[stepIndex].explode ?? 0;
  const pts = [];
  const visible = (o) => { for (let k = o; k && k !== model.root; k = k.parent) if (!k.visible) return false; return true; };
  // regular samples, plus the moment each part of this step appears (where it is furthest from home)
  const times = new Set(FIT_SAMPLES);
  for (const p of model.parts) if (p.step === stepIndex) times.add(Math.min(1, p.delay + Math.max(0.004, p.dur * 0.03)));
  for (const f of [...times].sort((a, b) => a - b)) {      // ends at 1: the parts are left at rest
    applyParts(model.parts, stepIndex + f, e);
    model.root.updateMatrixWorld(true);
    model.root.traverse((o) => {
      if (!o.isMesh || o.userData.noFit || !visible(o)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const { min, max } = o.geometry.boundingBox;
      for (let c = 0; c < 8; c++) {
        _corner.set(c & 1 ? max.x : min.x, c & 2 ? max.y : min.y, c & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld);
        pts.push(_corner.x, _corner.y, _corner.z);
      }
    });
  }
  return pts;
}

/** Callouts shown at rest in a step, as world-space anchors: [{ label, x, y, z }]. Parts must be at rest for that step. */
function stepLabels(model, stepIndex, e) {
  const out = [];
  for (const l of model.labels) {
    if (!l.steps.includes(stepIndex)) continue;
    let shown = true;
    for (let k = l.parent; k && k !== model.root; k = k.parent) if (!k.visible) shown = false;
    if (!shown) continue;
    if ((l.maxE != null && e > l.maxE) || (l.minE != null && e < l.minE)) continue;
    _corner.copy(l.at);
    l.parent.localToWorld(_corner);
    out.push({ label: l, x: _corner.x, y: _corner.y, z: _corner.z });
  }
  return out;
}

/**
 * Camera placement for a step: the whole model, including the parts that are still flying in, fits the
 * stage inside the margins, and so do the callouts with their text.
 * opts: { explode (default: the step's own), margins (fractions), stageW (px, to make room for the callout text) }.
 * Leaves the parts at rest for that step; call applyParts() afterwards.
 */
export function viewPose(model, stepIndex, fovDeg, aspect, opts = {}) {
  const v = model.steps[stepIndex].view;
  const e = opts.explode ?? model.steps[stepIndex].explode ?? 0;
  const margins = opts.margins ?? DEFAULT_MARGINS;
  const pts = stepPoints(model, stepIndex, e);
  const anchors = stepLabels(model, stepIndex, e);
  for (const a of anchors) pts.push(a.x, a.y, a.z);
  const pad = v.pad ?? 1;
  let fit = fitPoints(pts, v.dir, fovDeg, aspect, margins, pad);
  const sides = new Map();
  if (opts.stageW > 0 && anchors.length) {
    // Make room for the text boxes. They have a fixed size in px, so their size in metres depends on the
    // camera distance: a few rounds settle it. A tag whose text would push the camera back noticeably
    // goes on its other side instead (over the model rather than beside it).
    const n0 = pts.length;
    const tx = Math.tan((fovDeg * Math.PI) / 360) * Math.max(aspect, 0.01);
    const ty = Math.tan((fovDeg * Math.PI) / 360);
    const stageH = opts.stageW / Math.max(aspect, 0.01);
    const cam = new THREE.Vector3(), zAxis = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    const base = fit.distance;
    const reachOf = (a, side) => {
      const w = a.label.width ?? a.label.text.length * 6.4 + 16;
      return a.label.kind === 'dim' ? [-(w / 2 + 6), w / 2 + 6] : [side === 'left' ? -(w + 20) : w + 20];
    };
    const pushText = (a, side) => {
      const depth = (cam.x - a.x) * zAxis.x + (cam.y - a.y) * zAxis.y + (cam.z - a.z) * zAxis.z;
      const perPx = (2 * Math.max(depth, 0.05) * tx) / opts.stageW;
      for (const r of reachOf(a, side)) pts.push(a.x + right.x * r * perPx, a.y, a.z + right.z * r * perPx);
    };
    const useCamera = () => {
      cam.fromArray(fit.position);
      zAxis.fromArray(fit.position).sub(_corner.fromArray(fit.target)).normalize();
      right.set(zAxis.z, 0, -zAxis.x).normalize();
      up.crossVectors(zAxis, right);
    };
    // text box of a callout on the stage, in px relative to the stage centre: [x0, x1, y0, y1]
    const boxOf = (a, side) => {
      const rx = a.x - cam.x, ry = a.y - cam.y, rz = a.z - cam.z;
      const depth = Math.max(0.05, -(rx * zAxis.x + ry * zAxis.y + rz * zAxis.z));
      const px = ((rx * right.x + ry * right.y + rz * right.z) / (depth * tx)) * (opts.stageW / 2);
      const py = ((rx * up.x + ry * up.y + rz * up.z) / (depth * ty)) * (stageH / 2);
      const w = a.label.width ?? a.label.text.length * 6.4 + 16;
      const x0 = a.label.kind === 'dim' ? px - w / 2 : side === 'left' ? px - 12 - w : px + 12;
      return [x0, x0 + w, py - 12, py + 12];
    };
    const collides = (a) => {
      const A = boxOf(a, sides.get(a.label));
      return anchors.some((b) => {
        if (b === a) return false;
        const B = boxOf(b, sides.get(b.label));
        return A[0] < B[1] && B[0] < A[1] && A[2] < B[3] && B[2] < A[3];
      });
    };
    const refit = () => {
      pts.length = n0;
      for (const a of anchors) pushText(a, sides.get(a.label));
      fit = fitPoints(pts, v.dir, fovDeg, aspect, margins, pad);
    };
    for (const a of anchors) sides.set(a.label, a.label.side);
    useCamera();
    refit();
    if (fit.distance > base * 1.1) {
      for (const a of anchors) {
        if (a.label.kind === 'dim') continue;
        const before = fit.distance;
        const other = sides.get(a.label) === 'left' ? 'right' : 'left';
        const keep = sides.get(a.label);
        sides.set(a.label, other);
        refit();
        useCamera();
        // no gain, or the text would land on another callout: stay on the preferred side
        if (fit.distance > before - 1e-6 || collides(a)) { sides.set(a.label, keep); refit(); useCamera(); }
      }
    }
    for (let round = 0; round < 3; round++) { useCamera(); refit(); }
  }
  return {
    target: new THREE.Vector3().fromArray(fit.target),
    position: new THREE.Vector3().fromArray(fit.position),
    distance: fit.distance,
    sides,                                    // label -> side chosen for its text
  };
}

// =====================================================================================================
// The modal
// =====================================================================================================

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  close: 'M6 6l12 12M18 6L6 18',
  prev: 'M14.5 5.5L8 12l6.5 6.5',
  next: 'M9.5 5.5L16 12l-6.5 6.5',
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M8 5.5v13M16 5.5v13',
  reset: 'M4 12a8 8 0 1 0 2.6-5.9M4 5v4.5h4.5',
};

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) node.append(kid);
  return node;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'inst-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
function setIcon(svg, name) { svg.firstChild.setAttribute('d', ICONS[name]); svg.dataset.icon = name; }

let stylesReady = null;
/** Adds install.css to the page once and resolves when it has loaded (or failed, or after 2 s). */
function ensureStyles() {
  if (stylesReady) return stylesReady;
  stylesReady = new Promise((resolve) => {
    const existing = document.querySelector('link[data-inst-styles]');
    if (existing) { resolve(); return; }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./install.css', import.meta.url).href;
    link.dataset.instStyles = '';
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    setTimeout(resolve, 2000);
    document.head.append(link);
  });
  return stylesReady;
}

let activeView = null;

/**
 * Open the installation view for a product. Resolves when the visitor closes it.
 * selection: the visitor's current choice for that product (optional); its colour is used for the model.
 * options (optional, for testing): { step: number to start on, explode: 0..1,
 *   at: 0..1 holds the animation of that step part-way through until the visitor moves on }.
 */
export function openInstallView(productId, selection, options = {}) {
  if (typeof document === 'undefined') return Promise.reject(new Error('install view needs a browser'));
  if (!supportedProducts.includes(productId)) return Promise.reject(new Error(`install view: unsupported product "${productId}"`));
  if (activeView) return activeView;
  activeView = runView(productId, selection, options ?? {}).finally(() => { activeView = null; });
  return activeView;
}

async function runView(productId, selection, options) {
  const opener = document.activeElement;
  await ensureStyles();
  const model = buildModel(productId, selection);
  const steps = model.steps;
  const seq = createSequencer(steps.length);
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => !!motionQuery?.matches;

  // ---- DOM -----------------------------------------------------------------------------------------
  const uid = `inst-${Date.now().toString(36)}`;
  const canvas = el('canvas', { class: 'inst-canvas', role: 'img',
    'aria-label': `3D model: ${model.title}, built up step by step. Drag to orbit, pinch or scroll to zoom.` });
  const labelLayer = el('div', { class: 'inst-labels', 'aria-hidden': 'true' });
  const explodeInput = el('input', { class: 'inst-range', type: 'range', min: '0', max: '100', step: '1', value: '0', id: `${uid}-explode` });
  const resetBtn = el('button', { class: 'inst-tool', type: 'button', 'aria-label': 'Reset the view' }, icon('reset'), el('span', { text: 'Reset view' }));
  const hint = el('p', { class: 'inst-hint', text: 'Drag to orbit · pinch or scroll to zoom' });
  const notice = el('p', { class: 'inst-notice', hidden: true });
  const stage = el('div', { class: 'inst-stage' },
    canvas, labelLayer, hint, notice,
    el('div', { class: 'inst-tools' },
      el('label', { class: 'inst-explode', for: `${uid}-explode` }, el('span', { text: 'Explode' }), explodeInput),
      resetBtn));

  const stepNo = el('span', { class: 'inst-stepno' });
  const stepOf = el('span', { class: 'inst-stepof' });
  const stepTitle = el('h3', { class: 'inst-step-title' });
  const stepText = el('p', { class: 'inst-step-text' });
  const caption = el('div', { class: 'inst-caption', 'aria-live': 'polite' },
    el('div', { class: 'inst-count' }, stepNo, stepOf), stepTitle, stepText);

  const dots = steps.map((s, i) => el('button', { class: 'inst-dot', type: 'button', 'aria-label': `Step ${i + 1}: ${s.title}`, onclick: () => go(i, { replay: true }) }));
  const prevBtn = el('button', { class: 'inst-btn', type: 'button', 'aria-label': 'Previous step', onclick: () => go(seq.index - 1) }, icon('prev'), el('span', { text: 'Back' }));
  const playIcon = icon('play');
  const playText = el('span', { text: 'Play all' });
  const playBtn = el('button', { class: 'inst-btn inst-btn-play', type: 'button', 'aria-pressed': 'false', onclick: () => togglePlay() }, playIcon, playText);
  const nextBtn = el('button', { class: 'inst-btn inst-btn-next', type: 'button', autofocus: true, 'aria-label': 'Next step', onclick: () => go(seq.index + 1) }, el('span', { text: 'Next' }), icon('next'));
  const closeBtn = el('button', { class: 'inst-close', type: 'button', 'aria-label': 'Close installation view', onclick: () => close() }, icon('close'));

  const dialog = el('dialog', { class: 'inst-root', 'aria-labelledby': `${uid}-title`, 'data-product': productId },
    el('div', { class: 'inst-shell' },
      el('header', { class: 'inst-head' },
        el('div', { class: 'inst-heading' },
          el('p', { class: 'inst-eyebrow', text: 'Installation view' }),
          el('h2', { class: 'inst-product', id: `${uid}-title` }, model.title, el('span', { class: 'inst-finish', text: model.finish }))),
        closeBtn),
      stage,
      el('section', { class: 'inst-side', 'aria-label': 'Installation steps' },
        caption,
        el('p', { class: 'inst-source', text: `Source: ${model.source}` }),
        el('nav', { class: 'inst-nav', 'aria-label': 'Step controls' },
          el('div', { class: 'inst-dots' }, dots),
          el('div', { class: 'inst-buttons' }, prevBtn, playBtn, nextBtn)))));

  for (const l of model.labels) {
    l.el = el('span', { class: `inst-label inst-label-${l.kind}${l.side === 'left' ? ' inst-label-left' : ''}`, text: l.text });
    l.shownSide = l.side;
    l.width = l.text.length * 6.4 + 16;      // estimate; measured once the dialog is in the page
    labelLayer.append(l.el);
  }

  // ---- three.js ------------------------------------------------------------------------------------
  let gfx = null;
  const RED = new THREE.Color(VOX_RED);
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    const BG = 0x121213;
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.Fog(BG, 8, 18);         // the ground fades into the background before its edge shows
    scene.add(model.root);

    const center = model.bbox.getCenter(new THREE.Vector3());
    const radius = model.bbox.getSize(new THREE.Vector3()).length() / 2;

    const hemi = new THREE.HemisphereLight(0xffffff, model.light.ground, 1.05);
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    const keyDist = radius * 2 + 2.5;
    key.position.copy(center).addScaledVector(new THREE.Vector3().fromArray(model.light.key).normalize(), keyDist);
    key.target.position.copy(center);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    const ext = radius * 1.35 + 0.3;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.near = 0.2; sc.far = keyDist + center.y + radius + 2;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.002;
    key.shadow.radius = 4;
    const fill = new THREE.DirectionalLight(0xffffff, model.surface === 'ceiling' ? 1.5 : 0.7);
    fill.position.copy(center).addScaledVector(new THREE.Vector3().fromArray(model.light.fill).normalize(), 4);
    fill.target.position.copy(center);
    scene.add(hemi, key, key.target, fill, fill.target);

    const groundGeo = new THREE.CircleGeometry(30, 40).rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 1 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(center.x, 0, center.z);
    ground.receiveShadow = true;
    scene.add(ground);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.15, 40);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.9;
    controls.minDistance = 0.35;
    controls.maxDistance = 10;
    controls.maxPolarAngle = model.orbit.maxPolar;
    controls.screenSpacePanning = true;

    gfx = { renderer, scene, camera, controls, groundGeo, groundMat, key };
  } catch (err) {
    console.warn('[install] WebGL is not available, showing the steps as text only', err);
    notice.textContent = '3D preview is not available on this device. The steps are listed alongside.';
    notice.hidden = false;
    stage.classList.add('inst-stage-off');
  }

  // ---- state ---------------------------------------------------------------------------------------
  let closed = false;
  let raf = 0;
  let lastTime = 0;
  let playing = false;
  let dwellTimer = 0;
  let userMoved = false;
  let held = false;                           // test option `at`: the timeline is held part-way through a step
  let stageW = 1, stageH = 1;
  let explode = clamp01(Number(options.explode ?? steps[0].explode ?? 0));
  let explodeTarget = explode;
  const cam = {
    active: false, t: 0, dur: 0.9,
    fromTarget: new THREE.Vector3(), toTarget: new THREE.Vector3(),
    fromS: new THREE.Spherical(), toS: new THREE.Spherical(), s: new THREE.Spherical(),
  };
  const v3 = new THREE.Vector3();
  const stepDuration = (i) => steps[i]?.dur ?? 1.6;

  function invalidate() {
    if (!closed && !raf) raf = requestAnimationFrame(frame);
  }

  function moveCamera(instant) {
    if (!gfx) return;
    const { camera, controls } = gfx;
    const pose = viewPose(model, seq.index, camera.fov, camera.aspect, { explode: explodeTarget, margins: stageMargins(stageW, stageH), stageW });
    applyParts(model.parts, seq.T, explode);
    for (const [l, side] of pose.sides) l.fitSide = side;
    if (instant) {
      cam.active = false;
      controls.target.copy(pose.target);
      camera.position.copy(pose.position);
      controls.update();
      return;
    }
    cam.fromTarget.copy(controls.target);
    cam.toTarget.copy(pose.target);
    cam.fromS.setFromVector3(v3.copy(camera.position).sub(controls.target));
    cam.toS.setFromVector3(v3.copy(pose.position).sub(pose.target));
    const d = cam.toS.theta - cam.fromS.theta;
    cam.toS.theta = cam.fromS.theta + Math.atan2(Math.sin(d), Math.cos(d));   // the short way round
    cam.t = 0;
    cam.active = true;
  }

  function updateCaption() {
    const i = seq.index;
    stepNo.textContent = String(i + 1).padStart(2, '0');
    stepOf.textContent = `Step ${i + 1} of ${steps.length}`;
    stepTitle.textContent = steps[i].title;
    stepText.textContent = steps[i].text;
    dots.forEach((d, k) => {
      d.classList.toggle('inst-dot-on', k === i);
      d.classList.toggle('inst-dot-done', k < i);
      if (k === i) d.setAttribute('aria-current', 'step'); else d.removeAttribute('aria-current');
    });
    prevBtn.disabled = seq.atFirst;
    nextBtn.disabled = seq.atLast;
    dialog.dataset.step = String(i + 1);
  }

  function setExplodeTarget(value, instant) {
    explodeTarget = clamp01(value);
    if (instant || reduced()) explode = explodeTarget;
    explodeInput.value = String(Math.round(explodeTarget * 100));
  }

  function setPlaying(on) {
    playing = on;
    clearTimeout(dwellTimer);
    dwellTimer = 0;
    playBtn.setAttribute('aria-pressed', String(on));
    playText.textContent = on ? 'Pause' : 'Play all';
    setIcon(playIcon, on ? 'pause' : 'play');
  }

  /** Go to step i. replay: clicking the current step plays it again. */
  function go(i, { fromPlay = false, replay = false } = {}) {
    if (closed) return;
    held = false;
    if (!fromPlay && playing) setPlaying(false);
    const before = seq.index;
    seq.goTo(i);
    if (seq.index === before && !replay && seq.settled) return;
    if (seq.index === before && replay && seq.settled) seq.rewind();
    if (reduced()) seq.jump();
    updateCaption();
    setExplodeTarget(steps[seq.index].explode ?? 0);
    userMoved = false;
    moveCamera(reduced());
    hint.classList.add('inst-hint-off');
    invalidate();
  }

  function togglePlay() {
    if (playing) { setPlaying(false); return; }
    held = false;
    setPlaying(true);
    if (seq.atLast && seq.settled) {          // start over from the first step
      seq.goTo(0);
      seq.rewind();
      if (reduced()) seq.jump();
      updateCaption();
      setExplodeTarget(steps[0].explode ?? 0, true);
      userMoved = false;
      moveCamera(true);
    }
    invalidate();
  }

  function scheduleDwell() {
    if (dwellTimer || !playing) return;
    const wait = (reduced() ? 2600 : 1300) + steps[seq.index].text.length * 22;
    dwellTimer = setTimeout(() => {
      dwellTimer = 0;
      if (closed || !playing) return;
      if (seq.atLast) setPlaying(false);
      else go(seq.index + 1, { fromPlay: true });
    }, wait);
  }

  function chainVisible(obj) {
    for (let o = obj; o && o !== model.root; o = o.parent) if (!o.visible) return false;
    return true;
  }

  function frame(now) {
    raf = 0;
    if (closed) return;
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 1 / 60;
    let busy = held ? false : seq.tick(dt, stepDuration);

    if (explode !== explodeTarget) {
      const stepE = dt / 0.7;
      explode = Math.abs(explodeTarget - explode) <= stepE ? explodeTarget : explode + Math.sign(explodeTarget - explode) * stepE;
      busy = true;
    }

    applyParts(model.parts, seq.T, explode);
    model.onExplode?.(explode);
    for (const { mat, base, steps: hl } of model.kit.mats.values()) {
      if (!hl.length) continue;
      const amount = highlightAmount(seq.T, hl);
      mat.color.copy(base).lerp(RED, amount * 0.92);
      mat.emissive.copy(RED).multiplyScalar(amount * 0.22);
    }

    const T = seq.T;
    for (const l of model.labels) {
      const on = l.steps.includes(seq.index) && T >= seq.index + l.early
        && (l.maxE == null || explode <= l.maxE) && (l.minE == null || explode >= l.minE) && chainVisible(l.parent);
      l.want = on;
      if (l.line) l.line.visible = on;
    }

    if (gfx) {
      const { renderer, scene, camera, controls } = gfx;
      if (cam.active) {
        cam.t = Math.min(1, cam.t + dt / cam.dur);
        const k = easeInOutCubic(cam.t);
        controls.target.lerpVectors(cam.fromTarget, cam.toTarget, k);
        cam.s.radius = lerp(cam.fromS.radius, cam.toS.radius, k);
        cam.s.phi = lerp(cam.fromS.phi, cam.toS.phi, k);
        cam.s.theta = lerp(cam.fromS.theta, cam.toS.theta, k);
        camera.position.setFromSpherical(cam.s).add(controls.target);
        if (cam.t >= 1) cam.active = false;
        busy = true;
      }
      if (controls.update()) busy = true;
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      for (const l of model.labels) {
        let show = l.want;
        if (show) {
          v3.copy(l.at);
          l.parent.localToWorld(v3);
          v3.project(camera);
          show = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
          if (show) {
            const box = labelBox(l.kind, l.fitSide ?? l.side, (v3.x * 0.5 + 0.5) * stageW, l.width, stageW);
            if (box.side !== l.shownSide) {
              l.shownSide = box.side;
              l.el.classList.toggle('inst-label-left', box.side === 'left');
            }
            l.el.style.transform = `translate(${box.x.toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * stageH).toFixed(1)}px)`;
          }
        }
        if (show !== l.on) { l.on = show; l.el.classList.toggle('inst-label-on', show); }
      }
      renderer.render(scene, camera);
      dialog.dataset.triangles = String(renderer.info.render.triangles);
    }

    if (busy) {
      lastTime = now;
      invalidate();
    } else {
      lastTime = 0;
      if (playing && seq.settled) scheduleDwell();
    }
  }

  function resize() {
    stageW = Math.max(1, stage.clientWidth);
    stageH = Math.max(1, stage.clientHeight);
    if (gfx) {
      gfx.renderer.setSize(stageW, stageH, false);
      gfx.camera.aspect = stageW / stageH;
      gfx.camera.updateProjectionMatrix();
      if (!userMoved) moveCamera(true);       // keep the model framed when the layout changes
    }
    invalidate();
  }

  // ---- events --------------------------------------------------------------------------------------
  const onStart = () => { userMoved = true; cam.active = false; hint.classList.add('inst-hint-off'); };
  const onContextLost = (e) => {
    e.preventDefault();
    notice.textContent = 'The 3D preview was interrupted. Close and reopen this view to restore it.';
    notice.hidden = false;
  };
  if (gfx) {
    gfx.controls.addEventListener('change', invalidate);
    gfx.controls.addEventListener('start', onStart);
    canvas.addEventListener('webglcontextlost', onContextLost);
  }
  explodeInput.addEventListener('input', () => {
    explodeTarget = explode = clamp01(Number(explodeInput.value) / 100);
    if (!userMoved) moveCamera(!cam.active);  // keep the opened-up model in frame
    invalidate();
  });
  resetBtn.addEventListener('click', () => {
    userMoved = false;
    setExplodeTarget(steps[seq.index].explode ?? 0);
    moveCamera(reduced());
    invalidate();
  });
  const onKey = (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const inRange = e.target === explodeInput;
    if (e.key === 'ArrowRight' && !inRange) { e.preventDefault(); go(seq.index + 1); }
    else if (e.key === 'ArrowLeft' && !inRange) { e.preventDefault(); go(seq.index - 1); }
    else if (e.key === 'Escape' && !nativeModal) { e.preventDefault(); close(); }
  };
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });   // Esc
  dialog.addEventListener('close', () => close());
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  ro?.observe(stage);
  if (!ro) window.addEventListener('resize', resize);
  const onMotionChange = () => { if (gfx) gfx.controls.enableDamping = !reduced(); };
  motionQuery?.addEventListener?.('change', onMotionChange);
  onMotionChange();

  // ---- open ----------------------------------------------------------------------------------------
  let resolveClosed;
  const done = new Promise((resolve) => { resolveClosed = resolve; });
  let nativeModal = false;

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    clearTimeout(dwellTimer);
    ro?.disconnect();
    window.removeEventListener('resize', resize);
    motionQuery?.removeEventListener?.('change', onMotionChange);
    dialog.removeEventListener('keydown', onKey);
    if (gfx) {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      gfx.controls.removeEventListener('change', invalidate);
      gfx.controls.removeEventListener('start', onStart);
      gfx.controls.dispose();
      gfx.scene.remove(model.root);
      gfx.groundGeo.dispose();
      gfx.groundMat.dispose();
      gfx.key.dispose();                      // frees the shadow map
    }
    model.kit.dispose();
    if (gfx) {
      gfx.renderer.renderLists.dispose();
      gfx.renderer.dispose();
      gfx.renderer.forceContextLoss();
      gfx = null;
    }
    try { if (dialog.open && typeof dialog.close === 'function') dialog.close(); } catch { /* already closed */ }
    dialog.remove();
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    resolveClosed();
  }

  try {
    document.body.append(dialog);
    try {
      if (typeof dialog.showModal === 'function') { dialog.showModal(); nativeModal = true; }
      else dialog.setAttribute('open', '');
    } catch {
      dialog.setAttribute('open', '');
    }
    if (!nativeModal) nextBtn.focus();
    for (const l of model.labels) { const w = l.el.offsetWidth; if (w > 0) l.width = w; }

    if (options.step != null && Number.isFinite(Number(options.step))) { seq.goTo(Number(options.step)); seq.jump(); }
    if (reduced()) seq.jump();
    else if (options.at != null && Number.isFinite(Number(options.at))) { seq.seek(Number(options.at)); held = true; }
    if (options.step != null && options.explode == null) explode = explodeTarget = clamp01(steps[seq.index].explode ?? 0);
    explodeInput.value = String(Math.round(explodeTarget * 100));
    updateCaption();
    resize();
    moveCamera(true);
    invalidate();
  } catch (err) {
    close();                                  // never leave a half-open modal or a WebGL context behind
    throw err;
  }

  return done;
}
