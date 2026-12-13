// "Try on my wall": the visitor adds a photo of their own room, marks a wall and sees Linerio slat
// panels on it. Everything runs in the browser; the photo is never sent anywhere.
//
//   import { openTryOn } from './features/tryon.js';
//   await openTryOn({ selection: { line: 'm', color: 'natural-black' } });
//
// Pipeline: photo (<= 1600 px) -> wall quad (4 corners) -> slat pattern drawn flat at true scale on a
// 2D canvas -> one WebGL pass that maps every photo pixel back into wall space with the inverse
// homography, samples the pattern, multiplies in the blurred luminance of the original wall and
// feathers the quad edge. Rendering happens only when an input changes.
//
// Plain native ES module: no bundler features. The stylesheet (tryon.css, next to this file) is added
// to the page the first time the modal opens.
import linerio, { LINES } from '../products/linerio.js';

const MAX_SIDE = 1600;          // longest side of any working canvas
const LIGHT_SIDE = 160;         // longest side of the low-resolution lighting map
const TILE_W_M = 0.32;          // real size covered by one wood-grain tile (same as textures.js)
const TILE_H_M = 1.7;
const DEFAULT_F = 0.72;         // phone main camera focal length, in units of the photo's long side
const FILE_NAME = 'vox-linerio-my-wall.jpg';
const COLORS = linerio.options.find((o) => o.key === 'color').groups.flatMap((g) => g.items);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ------------------------------------------------------------------------------------------------
 * Geometry (pure functions, unit-tested in node)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Homography that takes the unit square (u to the right, v down) to the quad [TL, TR, BR, BL].
 * Returns a row-major 3x3: x = (m0 u + m1 v + m2) / (m6 u + m7 v + m8), y likewise with m3..m5.
 */
export function squareToQuad(q) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dy1 * dx2;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h, 1,
  ];
}

/** Inverse of a row-major 3x3 up to scale (the adjugate), which is all a homography needs. */
export function invert3(m) {
  return [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
}

/** Apply a row-major homography to a point. */
export function applyH(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
}

/**
 * Matrix for the shader: photo coordinates normalised to 0..1 (origin top-left) -> wall (u, v, w).
 * Scaled so that w is 1 at the middle of the wall, which keeps it positive inside the quad.
 * Returned column-major, ready for uniformMatrix3fv.
 */
export function wallMatrix(q, W, H) {
  const fwd = squareToQuad(q);
  const inv = invert3(fwd);
  const m = [inv[0] * W, inv[1] * H, inv[2], inv[3] * W, inv[4] * H, inv[5], inv[6] * W, inv[7] * H, inv[8]];
  const c = applyH(fwd, 0.5, 0.5);
  const wz = m[6] * (c.x / W) + m[7] * (c.y / H) + m[8];
  for (let i = 0; i < 9; i++) m[i] /= wz;
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

/**
 * The four edges of the quad as lines [a, b, c] with a*x + b*y + c = distance in pixels from the
 * edge, positive inside. The quad must be clockwise on screen (TL, TR, BR, BL with y down).
 */
export function edgeLines(q) {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const p = q[i], n = q[(i + 1) % 4];
    const ex = n.x - p.x, ey = n.y - p.y, len = Math.hypot(ex, ey) || 1;
    const a = -ey / len, b = ex / len;
    out.push([a, b, -(a * p.x + b * p.y)]);
  }
  return out;
}

/** True when [TL, TR, BR, BL] is a usable wall outline: clockwise, convex, no very sharp corner. */
export function isUsableQuad(q, minEdge = 24) {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const e1x = b.x - a.x, e1y = b.y - a.y, e2x = c.x - b.x, e2y = c.y - b.y;
    const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y);
    if (l1 < minEdge || l2 < minEdge) return false;
    if (e1x * e2y - e1y * e2x < 0.12 * l1 * l2) return false;
  }
  return true;
}

/**
 * Width / height of the real rectangle behind a perspective quad (Zhang and He, "Whiteboard scanning
 * and image enhancement"). Assumes the optical centre is the middle of the photo. When the outline
 * has only one usable vanishing point the focal length cannot be recovered, so a typical phone lens
 * is assumed instead.
 */
export function estimateAspect(q, W, H) {
  const L = Math.max(W, H);
  const P = (p) => [(p.x - W / 2) / L, (p.y - H / 2) / L, 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = P(q[0]), m2 = P(q[1]), m3 = P(q[3]), m4 = P(q[2]);
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]);
  const n3 = m3.map((v, i) => k3 * v - m1[i]);
  let f2 = DEFAULT_F * DEFAULT_F;
  if (Math.abs(n2[2]) > 0.03 && Math.abs(n3[2]) > 0.03) {
    const est = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    if (est > 0.16 && est < 9) f2 = est;     // between 0.4 and 3 long sides: a plausible lens
  }
  const a = (n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2];
  const b = (n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2];
  const r = Math.sqrt(a / b);
  return Number.isFinite(r) ? clamp(r, 0.1, 10) : 1;
}

/** Slat front faces across a run of `acrossM` metres: [{ x0, x1 }] in metres (same rule as slats.js). */
export function slatLayout(prof, acrossM) {
  const out = [];
  const count = Math.ceil(acrossM / prof.pitch);
  for (let i = 0; i < count; i++) {
    const x0 = i * prof.pitch + (prof.pitch - prof.slat) / 2;
    if (x0 >= acrossM) break;
    out.push({ x0, x1: x0 + prof.slat });
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Lighting match (pure): blurred luminance of the wall region, relative to the wall's bright areas
 * ---------------------------------------------------------------------------------------------- */

function boxBlur(a, b, w, h, r) {
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      b[o + x] = s / win;
      s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += b[clamp(i, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      a[y * w + x] = s / win;
      s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
    }
  }
}

/** Value below which the fraction `p` of the selected entries of `arr` (values 0..1) lies. */
function percentile(arr, pick, p) {
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < arr.length; i++) if (pick[i]) { hist[clamp(Math.round(arr[i] * 255), 0, 255)]++; count++; }
  let acc = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= count * p) return b / 255;
  }
  return 1;
}

/**
 * Shading map for the panels: the blurred luminance of the original wall, relative to the wall's
 * well-lit areas (its 85th percentile), so existing shadows and light falloff carry over.
 *
 * `src` is the photo at low resolution: { lum, w, h, cr?, cg? } with luminance 0..1 and, optionally,
 * red / green chromaticity. `quad` is the wall outline in the same pixel grid.
 *  - Only wall pixels are blurred together (a normalised blur), so the floor or a window next to the
 *    wall does not bleed in.
 *  - Pixels that clearly are not bare wall (a different colour, nearly black, or glaring) are left
 *    out and filled in from the wall around them at coarser blur levels. This keeps a sofa or TV in
 *    front of the wall from printing a dark ghost onto the panels. A grey object on a white wall
 *    cannot be told apart from a shadow and stays in.
 * Output bytes encode shade * 127.5 (shade 1 = no change).
 */
export function shadeMap(src, quad, r = 4) {
  const { lum, w, h, cr, cg } = src;
  const n = w * h;
  const out = new Uint8Array(n).fill(128);
  const E = edgeLines(quad);
  let wall = new Uint8Array(n);
  const mark = (inset) => {
    let c = 0;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const px = x + 0.5, py = y + 0.5;
        let d = Infinity;
        for (let k = 0; k < 4; k++) d = Math.min(d, E[k][0] * px + E[k][1] * py + E[k][2]);
        wall[i] = d >= inset ? 1 : 0;
        c += wall[i];
      }
    }
    return c;
  };
  let count = mark(1);                    // stay one map pixel inside the outline
  if (count < 12) count = mark(0);
  if (!count) return out;

  // reject what is probably not bare wall
  const midL = percentile(lum, wall, 0.5);
  const midR = cr ? percentile(cr, wall, 0.5) : 0, midG = cg ? percentile(cg, wall, 0.5) : 0;
  const keep = new Uint8Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (!wall[i]) continue;
    const tone = lum[i] >= 0.28 * midL && lum[i] <= Math.max(2.2 * midL, midL + 0.1);
    const hue = !cr || !cg || Math.abs(cr[i] - midR) + Math.abs(cg[i] - midG) < 0.09;
    if (tone && hue) { keep[i] = 1; kept++; }
  }
  if (kept >= count * 0.4) { wall = keep; count = kept; }     // otherwise the wall is patterned: use it all

  const ref = Math.max(percentile(lum, wall, 0.85), 0.04);
  let mean = 0;
  for (let i = 0; i < n; i++) if (wall[i]) mean += lum[i];
  mean /= count;

  // coarse to fine: each finer level replaces the coarser one wherever it has enough wall to go on
  const res = new Float32Array(n).fill(mean);
  const m = new Float32Array(n), a = new Float32Array(n), tmp = new Float32Array(n);
  for (const radius of [r * 6, Math.round(r * 2.5), r]) {
    for (let i = 0; i < n; i++) { m[i] = wall[i]; a[i] = wall[i] ? lum[i] : 0; }
    for (let pass = 0; pass < 3; pass++) { boxBlur(a, tmp, w, h, radius); boxBlur(m, tmp, w, h, radius); }
    for (let i = 0; i < n; i++) {
      const t = clamp((m[i] - 0.02) / 0.28, 0, 1);
      const weight = t * t * (3 - 2 * t);
      if (weight > 0) res[i] += (a[i] / m[i] - res[i]) * weight;
    }
  }
  for (let i = 0; i < n; i++) out[i] = Math.round(clamp(res[i] / ref, 0.2, 1.35) * 127.5);
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Small helpers
 * ---------------------------------------------------------------------------------------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** '#rrggbb' multiplied by k, as a CSS colour. */
function shade(hex, k) {
  const v = parseInt(hex.slice(1), 16);
  const c = (s) => clamp(Math.round(((v >> s) & 255) * k), 0, 255);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const pow2ceil = (v) => 2 ** Math.ceil(Math.log2(Math.max(1, v)));

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function freeCanvas(c) {
  if (c) { c.width = 0; c.height = 0; }
}

/* ------------------------------------------------------------------------------------------------
 * Slat pattern in flat wall space
 * ---------------------------------------------------------------------------------------------- */

const grainCache = new Map();

/** Wood grain running down a 256 x 1024 tile (0.32 x 1.7 m). Repeats seamlessly along its length. */
function grainTile(hex) {
  let c = grainCache.get(hex);
  if (c) return c;
  const w = 256, h = 1024;
  c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(hashString(`wood:${hex}`));
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 12; i++) {           // broad tonal bands, so neighbouring slats differ
    const x = rnd() * w, bw = 8 + rnd() * 44;
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.045)';
    ctx.fillRect(x, 0, bw, h);
  }
  for (let i = 0; i < 560; i++) {          // long, slightly wavy grain lines
    const x = rnd() * w, y = rnd() * h;
    const len = h * (0.2 + rnd() * 0.8);
    const wob = (rnd() - 0.5) * 7;
    const alpha = 0.03 + rnd() * 0.08;
    ctx.strokeStyle = rnd() < 0.62 ? `rgba(30,18,8,${alpha})` : `rgba(255,244,225,${alpha * 0.7})`;
    ctx.lineWidth = 0.4 + rnd() * 1.3;
    for (const oy of [0, -h]) {            // the second copy wraps the line around the tile end
      ctx.beginPath();
      ctx.moveTo(x, y + oy);
      ctx.bezierCurveTo(x + wob, y + oy + len / 3, x - wob, y + oy + (2 * len) / 3, x + wob * 0.5, y + oy + len);
      ctx.stroke();
    }
  }
  grainCache.set(hex, c);
  return c;
}

/**
 * Draw the slat run into `canvas`. Slats run down the canvas (Y) and repeat across it (X); the canvas
 * covers acrossM x alongM metres. For horizontal installation the shader swaps the axes.
 * Light is taken to come from the low-X side: left for vertical slats, above for horizontal ones.
 */
function drawPattern(canvas, o) {
  const prof = LINES[o.line];
  const color = o.color;
  const W = o.w, H = o.h;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const sx = W / o.acrossM;                               // pixels per metre across the slats
  const gap = prof.pitch - prof.slat;
  const side = Math.min(Math.max(prof.depth * 0.18, 0.0015), gap * 0.25);   // visible side wall
  const shadowLen = Math.max(0.001, Math.min(gap - 2 * side, prof.depth * 0.9));
  const rnd = mulberry32(hashString(`${o.line}:${color.id}`));
  const tile = color.wood ? grainTile(color.hex) : null;
  const tilePx = (TILE_H_M / o.alongM) * H;               // canvas pixels for one full tile length

  // groove: the backing colour (for example black felt), else a shade of the slat colour. A narrow,
  // deep groove (S-Line) sees little light; a wide one (L-Line) is nearly as bright as the fronts.
  const closed = clamp(prof.depth / gap, 0, 1);
  ctx.fillStyle = color.base ? shade(color.base, 0.95 - 0.2 * closed) : shade(color.hex, 0.78 - 0.33 * closed);
  ctx.fillRect(0, 0, W, H);

  for (const s of slatLayout(prof, o.acrossM)) {
    const xa = (s.x0 - side) * sx, xb = s.x0 * sx, xc = s.x1 * sx, xd = (s.x1 + side) * sx;
    // slat body: front face plus the two side walls
    if (tile) {
      const sw = Math.min(tile.width, ((s.x1 - s.x0 + 2 * side) / TILE_W_M) * tile.width);
      const tx = rnd() * (tile.width - sw);
      let ty = Math.floor(rnd() * (tile.height - 1));
      for (let y = 0; y < H;) {
        const sh = tile.height - ty;
        const dh = (sh / tile.height) * tilePx;
        ctx.drawImage(tile, tx, ty, sw, sh, xa, y, xd - xa, dh + 0.5);
        y += dh; ty = 0;
      }
    } else {
      ctx.fillStyle = color.hex;
      ctx.fillRect(xa, 0, xd - xa, H);
    }
    // tone difference from slat to slat
    const j = rnd() - 0.5, amt = Math.abs(j) * (color.wood ? 0.11 : 0.03);
    ctx.fillStyle = j < 0 ? `rgba(0,0,0,${amt})` : `rgba(255,255,255,${amt})`;
    ctx.fillRect(xa, 0, xd - xa, H);
    // slightly rounded front: lighter at the lit edge, darker at the far edge
    const g = ctx.createLinearGradient(xb, 0, xc, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.09)');
    g.addColorStop(0.2, 'rgba(255,255,255,0)');
    g.addColorStop(0.78, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(xb, 0, xc - xb, H);
    // side walls: lit side a little darker than the front, far side much darker
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(xa, 0, xb - xa, H);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(xc, 0, xd - xc, H);
    // soft shadow the slat throws into the groove, plus a faint contact shade on the lit side
    const xs = xd + shadowLen * sx;
    const sg = ctx.createLinearGradient(xd, 0, xs, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0.62)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(xd, 0, xs - xd, H);
    const xo = xa - 0.002 * sx;
    const cg = ctx.createLinearGradient(xo, 0, xa, 0);
    cg.addColorStop(0, 'rgba(0,0,0,0)');
    cg.addColorStop(1, 'rgba(0,0,0,0.26)');
    ctx.fillStyle = cg;
    ctx.fillRect(xo, 0, xa - xo, H);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Photo loading and the built-in sample room
 * ---------------------------------------------------------------------------------------------- */

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, w: bmp.width, h: bmp.height, release: () => bmp.close() };
    } catch { /* fall through to <img>, which also honours EXIF orientation */ }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
  return { source: img, w: img.naturalWidth, h: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

/** Decode a file and return it as a canvas no larger than MAX_SIDE. The decoded bitmap is released. */
async function fileToCanvas(file) {
  const src = await decodeImage(file);
  try {
    if (src.w < 64 || src.h < 64) throw new Error('too small');
    const k = Math.min(1, MAX_SIDE / Math.max(src.w, src.h));
    const c = makeCanvas(Math.max(1, Math.round(src.w * k)), Math.max(1, Math.round(src.h * k)));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.source, 0, 0, c.width, c.height);
    return c;
  } finally {
    src.release();
  }
}

/** A drawn living-room corner for visitors without a photo at hand: { canvas, quad, widthM }. */
function sampleRoom() {
  const w = 1280, h = 960;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const quad = [{ x: 150, y: 118 }, { x: 1136, y: 176 }, { x: 1136, y: 668 }, { x: 150, y: 770 }];
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  // ceiling and floor
  let g = ctx.createLinearGradient(0, 0, 0, 180);
  g.addColorStop(0, '#e9e6df'); g.addColorStop(1, '#cfcbc2');
  poly([[0, 0], [w, 0], [w, 132], [1136, 176], [150, 118], [0, 36]], g);
  g = ctx.createLinearGradient(0, 660, 0, h);
  g.addColorStop(0, '#6f5a47'); g.addColorStop(1, '#9a7f66');
  poly([[0, 884], [150, 770], [1136, 668], [w, 742], [w, h], [0, h]], g);
  // back wall with light falling off from a lamp on the left
  g = ctx.createLinearGradient(150, 0, 1136, 0);
  g.addColorStop(0, '#ddd6ca'); g.addColorStop(0.55, '#c9c1b4'); g.addColorStop(1, '#a9a297');
  poly(quad.map((p) => [p.x, p.y]), g);
  g = ctx.createRadialGradient(330, 300, 20, 330, 300, 430);
  g.addColorStop(0, 'rgba(255,244,214,0.5)'); g.addColorStop(1, 'rgba(255,244,214,0)');
  poly(quad.map((p) => [p.x, p.y]), g);
  g = ctx.createLinearGradient(0, 120, 0, 300);
  g.addColorStop(0, 'rgba(0,0,0,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  poly(quad.map((p) => [p.x, p.y]), g);
  // side walls
  poly([[0, 36], [150, 118], [150, 770], [0, 884]], '#b9b2a6');
  poly([[1136, 176], [w, 132], [w, 742], [1136, 668]], '#8f897f');
  // sofa in front of the wall (it will be covered by panels: that is what the eraser is for)
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath(); ctx.ellipse(660, 812, 330, 34, 0, 0, Math.PI * 2); ctx.fill();
  const box = (x, y, bw, bh, r, fill) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + bw, y, x + bw, y + bh, r); ctx.arcTo(x + bw, y + bh, x, y + bh, r);
    ctx.arcTo(x, y + bh, x, y, r); ctx.arcTo(x, y, x + bw, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  box(390, 560, 540, 170, 26, '#3d5a5c');
  box(360, 640, 600, 150, 30, '#47696b');
  box(410, 650, 240, 70, 18, '#527678');
  box(670, 650, 240, 70, 18, '#527678');
  // floor lamp
  ctx.fillStyle = '#2a2826';
  ctx.fillRect(246, 330, 6, 500);
  ctx.beginPath(); ctx.ellipse(249, 832, 34, 8, 0, 0, Math.PI * 2); ctx.fill();
  poly([[214, 262], [284, 262], [300, 336], [198, 336]], '#f4ead2');
  // a little sensor noise so the picture is not perfectly flat
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const rnd = mulberry32(7);
  for (let i = 0; i < d.length; i += 4) {
    const nz = (rnd() - 0.5) * 10;
    d[i] += nz; d[i + 1] += nz; d[i + 2] += nz;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, quad, widthM: 4.6 };       // drawn as a wall about 4.6 m wide and 2.5 m high
}

/** Low-resolution luminance and chromaticity of the photo, plus an exposure estimate from its white point. */
function lightSource(photo) {
  const k = LIGHT_SIDE / Math.max(photo.width, photo.height);
  const w = Math.max(2, Math.round(photo.width * k)), h = Math.max(2, Math.round(photo.height * k));
  const mid = makeCanvas(Math.min(photo.width, w * 3), Math.min(photo.height, h * 3));   // two steps: less aliasing
  const mctx = mid.getContext('2d');
  mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(photo, 0, 0, mid.width, mid.height);
  const small = makeCanvas(w, h);
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(mid, 0, 0, w, h);
  const px = sctx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h), cr = new Float32Array(w * h), cg = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], sum = r + g + b;
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    lum[i] = l;
    cr[i] = sum ? r / sum : 1 / 3;          // chromaticity: colour without brightness
    cg[i] = sum ? g / sum : 1 / 3;
    hist[Math.min(255, Math.round(l * 255))]++;
  }
  let acc = 0, white = 1;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= lum.length * 0.97) { white = b / 255; break; }
  }
  freeCanvas(mid); freeCanvas(small);
  // a photo with no bright pixels at all was taken in a dim room: dim the panels with it
  return { lum, cr, cg, w, h, exposure: clamp(white / 0.9, 0.5, 1) };
}

/* ------------------------------------------------------------------------------------------------
 * WebGL compositor
 * ---------------------------------------------------------------------------------------------- */

const VERT = `
attribute vec2 aPos;
uniform mat3 uWall;
varying vec2 vUv;
varying vec3 vWall;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  vWall = uWall * vec3(vUv, 1.0);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uPhoto;
uniform sampler2D uPattern;
uniform sampler2D uLight;
uniform sampler2D uMask;
uniform vec3 uEdge0;
uniform vec3 uEdge1;
uniform vec3 uEdge2;
uniform vec3 uEdge3;
uniform vec2 uSize;
uniform float uHoriz;
uniform float uOpacity;
uniform float uLightAmt;
uniform float uExposure;
uniform float uFeather;
varying vec2 vUv;
varying vec3 vWall;
void main() {
  vec3 photo = texture2D(uPhoto, vUv).rgb;
  // perspective divide per pixel: this is the projective (not affine) mapping into wall space
  float z = vWall.z >= 0.0 ? max(vWall.z, 1e-4) : min(vWall.z, -1e-4);
  vec2 wall = clamp(vWall.xy / z, -2.0, 3.0);
  vec3 panel = texture2D(uPattern, mix(wall, wall.yx, uHoriz)).rgb;
  // lighting match: blurred luminance of the original wall, relative to its bright areas
  float shade = texture2D(uLight, vUv).r * 2.0 * uExposure;
  panel *= mix(1.0, shade, uLightAmt);
  // coverage: distance to the nearest quad edge in photo pixels gives a feathered outline
  vec3 p = vec3(vUv * uSize, 1.0);
  float d = min(min(dot(uEdge0, p), dot(uEdge1, p)), min(dot(uEdge2, p), dot(uEdge3, p)));
  float a = clamp(d / uFeather + 0.5, 0.0, 1.0);
  a *= (1.0 - texture2D(uMask, vUv).a) * uOpacity;
  gl_FragColor = vec4(mix(photo, panel, a), 1.0);
}`;

const UNIFORMS = ['uWall', 'uPhoto', 'uPattern', 'uLight', 'uMask', 'uEdge0', 'uEdge1', 'uEdge2', 'uEdge3',
  'uSize', 'uHoriz', 'uOpacity', 'uLightAmt', 'uExposure', 'uFeather'];

class Compositor {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {() => void} onRestore called after a lost context is rebuilt
   * @param {boolean} [forceGL1] tests only: skip WebGL2 to exercise the WebGL1 path
   */
  constructor(canvas, onRestore, forceGL1 = false) {
    this.canvas = canvas;
    this.ready = false;
    /** @type {WebGLRenderingContext | null} WebGL2 when available; only the WebGL1 API surface is used */
    this.gl = null;
    this._lost = (e) => { e.preventDefault(); this.ready = false; };
    this._restored = () => { if (this._build()) onRestore(); };
    canvas.addEventListener('webglcontextlost', this._lost);
    canvas.addEventListener('webglcontextrestored', this._restored);
    const attrs = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false };
    let gl = /** @type {WebGLRenderingContext | null} */ (forceGL1 ? null : canvas.getContext('webgl2', attrs));
    this.gl2 = !!gl;
    if (!gl) gl = /** @type {WebGLRenderingContext | null} */ (canvas.getContext('webgl', attrs));
    if (!gl) return;
    this.gl = gl;
    this._build();
  }

  _build() {
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('[tryon] shader:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[tryon] program:', gl.getProgramInfoLog(prog));
      return false;
    }
    this.prog = prog;
    this.u = {};
    for (const name of UNIFORMS) this.u[name] = gl.getUniformLocation(prog, name);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);   // one big triangle
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.tex = [];
    for (let unit = 0; unit < 4; unit++) {          // 0 photo, 1 pattern, 2 light, 3 erase mask
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(unit === 2 ? [128, 128, 128, 255] : [0, 0, 0, 0]));
      this.tex.push(t);
    }
    this.ready = true;
    return true;
  }

  _bind(unit) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[unit]);
    return gl;
  }

  setPhoto(canvas) {
    if (!this.ready) return;
    const gl = this._bind(0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
  }

  /** Pattern texture with mipmaps (and anisotropic filtering) so slats stay clean when foreshortened. */
  setPattern(canvas) {
    if (!this.ready) return;
    const gl = this._bind(1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
    const pot = (v) => (v & (v - 1)) === 0;
    const mips = this.gl2 || (pot(canvas.width) && pot(canvas.height));
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (this.aniso && mips) {
      const max = gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
      gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
    }
  }

  setLight(bytes, w, h) {
    if (!this.ready) return;
    const gl = this._bind(2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
  }

  /** Erase mask: alpha 1 where the original photo should show. Pass null to clear it. */
  setMask(canvas) {
    if (!this.ready) return;
    const gl = this._bind(3);
    if (canvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, gl.ALPHA, gl.UNSIGNED_BYTE, canvas);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  draw(p) {
    if (!this.ready) return false;
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.prog);
    for (let unit = 0; unit < 4; unit++) this._bind(unit);
    gl.uniform1i(u.uPhoto, 0); gl.uniform1i(u.uPattern, 1); gl.uniform1i(u.uLight, 2); gl.uniform1i(u.uMask, 3);
    gl.uniformMatrix3fv(u.uWall, false, p.wall);
    gl.uniform3fv(u.uEdge0, p.edges[0]); gl.uniform3fv(u.uEdge1, p.edges[1]);
    gl.uniform3fv(u.uEdge2, p.edges[2]); gl.uniform3fv(u.uEdge3, p.edges[3]);
    gl.uniform2f(u.uSize, p.w, p.h);
    gl.uniform1f(u.uHoriz, p.horiz ? 1 : 0);
    gl.uniform1f(u.uOpacity, p.opacity);
    gl.uniform1f(u.uLightAmt, p.light);
    gl.uniform1f(u.uExposure, p.exposure);
    gl.uniform1f(u.uFeather, 1.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /** Free GPU memory now instead of waiting for garbage collection. */
  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this._lost);
    this.canvas.removeEventListener('webglcontextrestored', this._restored);
    const gl = this.gl;
    this.ready = false;
    if (!gl) return;
    try {
      for (const t of this.tex || []) gl.deleteTexture(t);
      if (this.buf) gl.deleteBuffer(this.buf);
      if (this.prog) gl.deleteProgram(this.prog);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    } catch { /* the context may already be gone */ }
    this.gl = null;
    this.canvas.width = 1; this.canvas.height = 1;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Markup
 * ---------------------------------------------------------------------------------------------- */

const ICON = {
  close: '<svg class="tryon-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  photo: '<svg class="tryon-ico" viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="3"/><path d="M5 33l11-11 8 8 6-6 13 12"/><circle cx="31" cy="18" r="3.5"/></svg>',
  lock: '<svg class="tryon-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
  compare: '<svg class="tryon-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 2.5v19"/></svg>',
  back: '<svg class="tryon-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg>',
};

const STEPS = [
  { short: 'Photo', title: 'Add your photo' },
  { short: 'Wall', title: 'Mark the wall' },
  { short: 'Finish', title: 'Choose the finish' },
  { short: 'Save', title: 'Refine and save' },
];
const NEXT_LABEL = ['Use this photo', 'Choose finish', 'Refine and save', 'Save picture'];
const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

function markup() {
  const steps = STEPS.map((s, i) => `
        <li><button type="button" class="tryon-step" data-go="${i + 1}">
          <span class="tryon-step-n">${i + 1}</span><span class="tryon-step-t">${s.short}</span>
        </button></li>`).join('');
  const lines = Object.entries(LINES).map(([id, l]) =>
    `<button type="button" class="tryon-seg-btn" data-line="${id}" aria-pressed="false">${esc(l.label)}</button>`).join('');
  const swatches = COLORS.map((c) => {
    const face = c.hex, groove = c.base || shade(c.hex, 0.45);
    return `<button type="button" class="tryon-swatch" data-color="${esc(c.id)}" aria-pressed="false" aria-label="${esc(c.label)}" title="${esc(c.label)}"
              style="background-image:repeating-linear-gradient(90deg, ${face} 0 7px, ${groove} 7px 10px)"></button>`;
  }).join('');
  const handles = CORNERS.map((name, i) =>
    `<button type="button" class="tryon-handle" data-i="${i}" aria-label="${name} corner of the wall. Drag, or use the arrow keys."></button>`).join('');
  return `
  <div class="tryon-shell" data-ref="shell" data-step="1">
    <header class="tryon-head">
      <div class="tryon-brand"><span class="tryon-mark" aria-hidden="true"></span><h1 class="tryon-title" id="tryon-title">Try on my wall</h1></div>
      <ol class="tryon-steps" aria-label="Steps">${steps}
      </ol>
      <button type="button" class="tryon-close" data-ref="close" aria-label="Close">${ICON.close}</button>
    </header>

    <div class="tryon-body">
      <section class="tryon-stage" data-ref="stage" aria-label="Your photo">
        <div class="tryon-drop" data-ref="drop">
          <div class="tryon-drop-art">${ICON.photo}</div>
          <h2 class="tryon-drop-title">Add a photo of your room</h2>
          <p class="tryon-drop-text">Face the wall and keep all four of its corners in the picture.</p>
          <div class="tryon-drop-actions">
            <button type="button" class="tryon-btn tryon-btn-primary" data-ref="pick" autofocus>Choose photo</button>
            <button type="button" class="tryon-btn" data-ref="shoot" hidden>Take photo</button>
          </div>
          <p class="tryon-drop-or" data-ref="dropHint">or drop an image anywhere in this window</p>
          <button type="button" class="tryon-link" data-ref="sample">No photo with you? Use a sample room</button>
          <p class="tryon-error" data-ref="error" role="alert" hidden></p>
          <p class="tryon-privacy">${ICON.lock}<span>Your photo stays on this device. Nothing is uploaded.</span></p>
        </div>

        <div class="tryon-view" data-ref="view" hidden>
          <canvas class="tryon-canvas" data-ref="canvas" width="2" height="2"></canvas>
          <svg class="tryon-quad" data-ref="svg" preserveAspectRatio="none" aria-hidden="true">
            <polygon class="tryon-quad-under" data-ref="polyUnder"></polygon>
            <polygon class="tryon-quad-line" data-ref="poly"></polygon>
          </svg>
          ${handles}
          <div class="tryon-brush" data-ref="brush" hidden></div>
          <canvas class="tryon-loupe" data-ref="loupe" hidden></canvas>
        </div>

        <button type="button" class="tryon-compare" data-ref="compare" hidden title="Shows your original photo while you hold">${ICON.compare}<span>Hold to compare</span></button>
        <div class="tryon-busy" data-ref="busy" hidden><span class="tryon-spin" aria-hidden="true"></span>Preparing your photo</div>
      </section>

      <aside class="tryon-panel">
        <div class="tryon-panes">
          <div class="tryon-pane" data-pane="1">
            <h2 class="tryon-pane-title">See Linerio on your own wall</h2>
            <ol class="tryon-how">
              <li>Add a photo of the room.</li>
              <li>Mark the wall you want to panel.</li>
              <li>Pick a finish and save the picture.</li>
            </ol>
            <p class="tryon-note">Daylight and a straight-on view give the most convincing result.</p>
          </div>

          <div class="tryon-pane" data-pane="2">
            <h2 class="tryon-pane-title">Mark the wall</h2>
            <p class="tryon-note">Drag the four corners onto the corners of your wall.</p>
            <div class="tryon-fields">
              <div class="tryon-field">
                <label class="tryon-label" for="tryon-width">Wall width (m)</label>
                <div class="tryon-num">
                  <button type="button" class="tryon-num-btn" data-nudge="width" data-by="-0.1" aria-label="Narrower by 10 centimetres">&minus;</button>
                  <input class="tryon-input" id="tryon-width" data-ref="width" type="number" inputmode="decimal" min="0.5" max="20" step="0.1" value="3.0">
                  <button type="button" class="tryon-num-btn" data-nudge="width" data-by="0.1" aria-label="Wider by 10 centimetres">+</button>
                </div>
              </div>
              <div class="tryon-field">
                <label class="tryon-label" for="tryon-height">Height (m)</label>
                <div class="tryon-num">
                  <input class="tryon-input" id="tryon-height" data-ref="height" type="number" inputmode="decimal" min="0.3" max="20" step="0.1" placeholder="Auto" aria-describedby="tryon-height-hint">
                </div>
              </div>
            </div>
            <p class="tryon-hint" id="tryon-height-hint" data-ref="heightHint"></p>
            <button type="button" class="tryon-link" data-ref="resetQuad">Reset corners</button>
          </div>

          <div class="tryon-pane" data-pane="3">
            <h2 class="tryon-pane-title">Choose the finish</h2>
            <div class="tryon-group">
              <span class="tryon-label" id="tryon-l-line">Profile</span>
              <div class="tryon-seg" role="group" aria-labelledby="tryon-l-line">${lines}</div>
              <p class="tryon-hint" data-ref="lineNote"></p>
            </div>
            <div class="tryon-group">
              <span class="tryon-label" id="tryon-l-color">Colour <b class="tryon-value" data-ref="colorName"></b></span>
              <div class="tryon-swatches" role="group" aria-labelledby="tryon-l-color">${swatches}</div>
            </div>
            <div class="tryon-group">
              <span class="tryon-label" id="tryon-l-dir">Direction</span>
              <div class="tryon-seg" role="group" aria-labelledby="tryon-l-dir">
                <button type="button" class="tryon-seg-btn" data-dir="v" aria-pressed="true">Vertical</button>
                <button type="button" class="tryon-seg-btn" data-dir="h" aria-pressed="false">Horizontal</button>
              </div>
            </div>
          </div>

          <div class="tryon-pane" data-pane="4">
            <h2 class="tryon-pane-title">Refine and save</h2>
            <div class="tryon-group">
              <label class="tryon-label" for="tryon-light">Match room lighting <b class="tryon-value" data-ref="lightValue">80%</b></label>
              <input class="tryon-range" id="tryon-light" data-ref="light" type="range" min="0" max="100" step="1" value="80">
            </div>
            <div class="tryon-group">
              <span class="tryon-label" id="tryon-l-erase">Furniture in front of the wall</span>
              <p class="tryon-hint">Panels cover everything inside the outline, including a sofa or TV standing in front of the wall. Paint over those to bring them back.</p>
              <div class="tryon-seg" role="group" aria-labelledby="tryon-l-erase">
                <button type="button" class="tryon-seg-btn" data-tool="off" aria-pressed="true">Off</button>
                <button type="button" class="tryon-seg-btn" data-tool="erase" aria-pressed="false">Erase panels</button>
                <button type="button" class="tryon-seg-btn" data-tool="restore" aria-pressed="false">Paint back</button>
              </div>
              <div class="tryon-brushrow" data-ref="brushRow" hidden>
                <label class="tryon-label" for="tryon-brush">Brush size</label>
                <input class="tryon-range" id="tryon-brush" data-ref="brushSize" type="range" min="2" max="16" step="1" value="6">
                <button type="button" class="tryon-link" data-ref="clearMask">Undo all</button>
              </div>
            </div>
            <p class="tryon-privacy">${ICON.lock}<span>Your photo stays on this device. Nothing is uploaded.</span></p>
          </div>
        </div>

        <footer class="tryon-foot" data-ref="foot" hidden>
          <p class="tryon-status" data-ref="status" role="status"></p>
          <div class="tryon-foot-row">
            <button type="button" class="tryon-btn tryon-btn-back" data-ref="back" hidden>${ICON.back}<span>Back</span></button>
            <button type="button" class="tryon-btn" data-ref="share" hidden>Share</button>
            <button type="button" class="tryon-btn tryon-btn-primary tryon-btn-grow" data-ref="next">Next</button>
          </div>
        </footer>
      </aside>
    </div>

    <input class="tryon-sr" type="file" accept="image/*" data-ref="file" tabindex="-1" aria-hidden="true">
    <input class="tryon-sr" type="file" accept="image/*" capture="environment" data-ref="camera" tabindex="-1" aria-hidden="true">
    <p class="tryon-sr" data-ref="live" aria-live="polite"></p>
  </div>`;
}

/* ------------------------------------------------------------------------------------------------
 * The modal
 * ---------------------------------------------------------------------------------------------- */

let active = null;
let stylesReady = null;

/**
 * Add tryon.css to the page once and resolve when it has loaded, so the modal never opens unstyled.
 * A page that already carries the styles (an element marked data-tryon-css) is left alone.
 */
function ensureStyles() {
  if (stylesReady) return stylesReady;
  stylesReady = new Promise((resolve) => {
    const present = document.querySelector('[data-tryon-css]');
    if (present && (present.tagName !== 'LINK' || present.sheet)) { resolve(); return; }
    const link = present || document.createElement('link');
    let timer = 0;
    const done = (ok) => {
      clearTimeout(timer);
      if (!ok) { link.remove(); stylesReady = null; }      // try again the next time the modal opens
      resolve();
    };
    link.addEventListener('load', () => done(true), { once: true });
    link.addEventListener('error', () => done(false), { once: true });
    timer = setTimeout(() => done(true), 5000);            // never leave the visitor waiting on a slow file
    if (!present) {
      link.rel = 'stylesheet';
      link.href = new URL('./tryon.css', import.meta.url).href;
      link.setAttribute('data-tryon-css', '');
      document.head.append(link);
    }
  });
  return stylesReady;
}

// Start fetching the stylesheet as soon as the module is imported (the shell imports it at start-up),
// so the first open does not have to wait for it. All its rules are scoped to .tryon- classes.
if (typeof document !== 'undefined') ensureStyles();

/**
 * Open the "Try on my wall" modal. Resolves when it is closed, with the finish the visitor ended on.
 * @param {{ selection?: { line?: string, color?: string } }} [opts]
 * @returns {Promise<{ selection: { line: string, color: string } }>}
 */
export function openTryOn(opts) {
  if (active) return active;
  active = ensureStyles()
    .then(() => new Promise((resolve) => run(opts || {}, resolve)))
    .finally(() => { active = null; });
  return active;
}

function run(opts, resolve) {
  const opener = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'tryon-dialog';
  dialog.setAttribute('aria-labelledby', 'tryon-title');
  dialog.innerHTML = markup();
  const $ = (name) => dialog.querySelector(`[data-ref="${name}"]`);
  const $$ = (selector) => Array.from(dialog.querySelectorAll(selector));

  const shell = $('shell'), stage = $('stage'), drop = $('drop'), view = $('view'), canvas = $('canvas');
  const svg = $('svg'), loupe = $('loupe'), brush = $('brush'), compare = $('compare'), busy = $('busy');
  const foot = $('foot'), back = $('back'), next = $('next'), shareBtn = $('share'), status = $('status');
  const handles = $$('.tryon-handle');
  const stepBtns = $$('.tryon-step');

  const wanted = opts.selection || {};
  const sel = {
    line: LINES[wanted.line] ? wanted.line : linerio.defaults.line,
    color: COLORS.some((c) => c.id === wanted.color) ? wanted.color : linerio.defaults.color,
  };
  const st = {
    step: 1,
    photo: null,            // { canvas, w, h }
    quad: null,             // [TL, TR, BR, BL] in photo pixels
    widthM: 3,
    heightM: null,          // null = estimate from the outline
    autoHeightM: 2.6,
    horiz: false,
    light: 0.8,
    tool: 'off',            // 'off' | 'erase' | 'restore'
    brush: 0.06,            // brush diameter as a fraction of the photo's long side
    comparing: false,
    dragging: false,
  };
  const dirty = { photo: false, pattern: false, light: false, mask: false };
  let gl = null;            // Compositor, created with the first photo
  let lightSrc = null;      // { lum, cr, cg, w, h, exposure }
  let mask = null;          // erase-mask canvas, half the photo's resolution, created on first stroke
  let patternKey = '';
  let patternSpec = null;
  const patternCanvas = document.createElement('canvas');
  let raf = 0, inFrame = false, settleTimer = 0, warmTimer = 0;
  let version = 0;          // bumps whenever the saved picture would change
  let exportCache = { version: -1, blob: null };
  let closed = false;
  let loadToken = 0;
  let drag = null, stroke = null;
  const shareOk = canShareFiles();
  const colorOf = (id) => COLORS.find((c) => c.id === id) || COLORS[0];

  /* ---- rendering ---- */

  function heightM() {
    return st.heightM || st.autoHeightM;
  }

  /** Decide the size of the flat pattern canvas from how large the wall appears in the photo. */
  function refreshPattern() {
    if (!st.photo || !gl) return;
    const q = st.quad;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const wPx = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
    const hPx = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    const acrossM = st.horiz ? heightM() : st.widthM;
    const alongM = st.horiz ? st.widthM : heightM();
    const slats = acrossM / LINES[sel.line].pitch;
    const q128 = (v) => Math.ceil(v / 128) * 128;
    // 1.5 texels per photo pixel across the slats (crisp edges), fewer along the grain
    let w = clamp(q128(Math.max((st.horiz ? hPx : wPx) * 1.5, slats * 8)), 256, MAX_SIDE);
    let h = clamp(q128((st.horiz ? wPx : hPx) * 0.75), 128, MAX_SIDE);
    if (!gl.gl2) { w = Math.min(1024, pow2ceil(w)); h = Math.min(1024, pow2ceil(h)); }   // WebGL1 mipmaps need powers of two
    const key = [sel.line, sel.color, acrossM.toFixed(2), alongM.toFixed(2), w, h].join('|');
    if (key !== patternKey) {
      patternKey = key;
      patternSpec = { line: sel.line, color: colorOf(sel.color), acrossM, alongM, w, h };
      dirty.pattern = true;
    }
  }

  /** One frame at most per display refresh: pending corner drags are applied, then the scene is drawn. */
  function requestRender() {
    if (raf || inFrame || closed) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      inFrame = true;
      try {
        if (drag && drag.pending) {
          const p = drag.pending;
          drag.pending = null;
          moveCorner(drag.i, p.x, p.y);
          showLoupe(drag.i);
        }
        render();
      } finally {
        inFrame = false;
      }
    });
  }

  /** The picture changed (not just the preview state): invalidate any prepared export. */
  function changed() {
    version++;
    requestRender();
    if (st.step === 4) scheduleWarm();
  }

  function render(forceOpacity) {
    if (closed || !st.photo || !gl || !gl.ready) return false;
    const { w, h } = st.photo;
    if (dirty.photo) { gl.setPhoto(st.photo.canvas); dirty.photo = false; }
    if (dirty.pattern && patternSpec) {
      drawPattern(patternCanvas, patternSpec);
      gl.setPattern(patternCanvas);
      freeCanvas(patternCanvas);            // the GPU has it now
      dirty.pattern = false;
    }
    if (dirty.light && lightSrc) {
      const k = lightSrc.w / w;
      const small = st.quad.map((p) => ({ x: p.x * k, y: p.y * (lightSrc.h / h) }));
      gl.setLight(shadeMap(lightSrc, small), lightSrc.w, lightSrc.h);
      dirty.light = false;
    }
    if (dirty.mask) { gl.setMask(mask); dirty.mask = false; }
    let opacity = 1;
    if (forceOpacity != null) opacity = forceOpacity;
    else if (st.comparing) opacity = 0;
    else if (st.step === 2) opacity = st.dragging ? 0.35 : 0.62;
    return gl.draw({
      wall: wallMatrix(st.quad, w, h),
      edges: edgeLines(st.quad),
      w, h,
      horiz: st.horiz,
      opacity,
      light: st.light,
      exposure: lightSrc ? lightSrc.exposure : 1,
    });
  }

  /* ---- photo ---- */

  function defaultQuad(w, h) {
    return [{ x: w * 0.12, y: h * 0.1 }, { x: w * 0.88, y: h * 0.1 }, { x: w * 0.88, y: h * 0.74 }, { x: w * 0.12, y: h * 0.74 }];
  }

  function setPhoto(photoCanvas, quad) {
    if (st.photo) freeCanvas(st.photo.canvas);
    const w = photoCanvas.width, h = photoCanvas.height;
    st.photo = { canvas: photoCanvas, w, h, quad0: quad || defaultQuad(w, h) };
    st.quad = st.photo.quad0.map((p) => ({ ...p }));
    if (!gl) gl = new Compositor(canvas, () => { markAllDirty(); requestRender(); }, !!(opts._test && opts._test.webgl1));
    if (!gl.ready) {
      showError('This browser could not start its graphics engine, so the preview cannot be shown.');
      freeCanvas(photoCanvas);
      st.photo = null;
      go(1);
      return;
    }
    canvas.width = w; canvas.height = h;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    lightSrc = lightSource(photoCanvas);
    freeCanvas(mask); mask = null;
    patternKey = '';
    markAllDirty();
    showError('');
    quadChanged(true);
    version++;
    go(2);
  }

  function useSample(quad) {
    const s = sampleRoom();
    st.widthM = s.widthM;                  // the drawn room has a known size
    $('width').value = st.widthM.toFixed(1);
    setPhoto(s.canvas, quad || s.quad);
  }

  function markAllDirty() {
    dirty.photo = dirty.light = dirty.mask = true;
    patternKey = '';
    refreshPattern();
  }

  async function loadFile(file) {
    if (!file || closed) return;
    if (file.type && !file.type.startsWith('image/')) { showError('That file is not a picture. Please choose a JPG or PNG photo.'); return; }
    const token = ++loadToken;
    busy.hidden = false;
    showError('');
    try {
      const c = await fileToCanvas(file);
      if (closed || token !== loadToken) { freeCanvas(c); return; }
      setPhoto(c);
    } catch {
      if (!closed && token === loadToken) {
        go(1);
        showError('This picture could not be opened. Please try a JPG or PNG photo.');
      }
    } finally {
      if (token === loadToken) busy.hidden = true;
    }
  }

  function showError(text) {
    const el = $('error');
    el.textContent = text;
    el.hidden = !text;
  }

  /* ---- layout ---- */

  function fitView() {
    if (!st.photo || view.hidden) return;
    const cs = getComputedStyle(stage);
    const aw = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ah = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (!(aw > 0 && ah > 0)) return;
    const k = Math.min(aw / st.photo.w, ah / st.photo.h, 2.5);
    view.style.width = `${Math.max(1, Math.floor(st.photo.w * k))}px`;
    view.style.height = `${Math.max(1, Math.floor(st.photo.h * k))}px`;
  }

  /** Photo pixels per CSS pixel, and the view's position on screen. */
  function viewScale() {
    const r = view.getBoundingClientRect();
    return { r, k: r.width > 0 ? st.photo.w / r.width : 1 };
  }

  function updateOverlay() {
    const q = st.quad, { w, h } = st.photo;
    const pts = q.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    $('poly').setAttribute('points', pts);
    $('polyUnder').setAttribute('points', pts);
    handles.forEach((el, i) => {
      el.style.left = `${(q[i].x / w) * 100}%`;
      el.style.top = `${(q[i].y / h) * 100}%`;
    });
  }

  /** Called on every outline change. `settled` is false while a corner is still being dragged. */
  function quadChanged(settled) {
    updateOverlay();
    dirty.light = true;
    if (settled) {
      st.autoHeightM = clamp(Math.round((st.widthM / estimateAspect(st.quad, st.photo.w, st.photo.h)) * 20) / 20, 0.3, 30);
      updateHeightHint();
      refreshPattern();      // slat scale and texture size follow the final outline
    }
    changed();
  }

  function updateHeightHint() {
    $('heightHint').textContent = st.heightM
      ? `Using your height of ${st.heightM.toFixed(2)} m. Clear the field to estimate it from the outline.`
      : `Height from your outline: about ${st.autoHeightM.toFixed(2)} m. Slats are drawn at true size.`;
  }

  function settleSoon() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (!closed && st.photo) quadChanged(true); }, 220);
  }

  function moveCorner(i, x, y) {
    const { w, h } = st.photo;
    const from = st.quad[i];
    const to = { x: clamp(x, 0, w), y: clamp(y, 0, h) };
    const at = (t) => st.quad.map((p, k) => (k === i ? { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t } : p));
    let t = 1;
    if (!isUsableQuad(at(1))) {           // go as far towards the pointer as keeps the outline convex
      let lo = 0, hi = 1;
      for (let n = 0; n < 8; n++) {
        const mid = (lo + hi) / 2;
        if (isUsableQuad(at(mid))) lo = mid; else hi = mid;
      }
      t = lo;
    }
    if (t <= 0) return;
    st.quad = at(t);
    quadChanged(false);
  }

  /* ---- loupe ---- */

  function showLoupe(i) {
    const size = 132, zoom = 2.5;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    if (loupe.width !== px) { loupe.width = px; loupe.height = px; }
    const { r, k } = viewScale();
    const p = st.quad[i];
    const ctx = loupe.getContext('2d');
    const half = (size / zoom / 2) * k;          // photo pixels from the centre to the loupe edge
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(0, 0, px, px);
    ctx.imageSmoothingQuality = 'high';
    // intersect the source square with the photo ourselves (out-of-range source rects are not portable)
    const sx0 = Math.max(0, p.x - half), sy0 = Math.max(0, p.y - half);
    const sx1 = Math.min(st.photo.w, p.x + half), sy1 = Math.min(st.photo.h, p.y + half);
    if (sx1 > sx0 && sy1 > sy0) {
      const s = px / (2 * half);
      ctx.drawImage(st.photo.canvas, sx0, sy0, sx1 - sx0, sy1 - sy0,
        (sx0 - (p.x - half)) * s, (sy0 - (p.y - half)) * s, (sx1 - sx0) * s, (sy1 - sy0) * s);
    }
    const c = px / 2;
    for (const [color, width] of [['rgba(0,0,0,0.6)', 3 * dpr], ['#ffffff', 1.25 * dpr]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(c - 16 * dpr, c); ctx.lineTo(c - 4 * dpr, c); ctx.moveTo(c + 4 * dpr, c); ctx.lineTo(c + 16 * dpr, c);
      ctx.moveTo(c, c - 16 * dpr); ctx.lineTo(c, c - 4 * dpr); ctx.moveTo(c, c + 4 * dpr); ctx.lineTo(c, c + 16 * dpr);
      ctx.stroke();
    }
    // above the finger when there is room, otherwise below; kept inside the stage sideways
    const sr = stage.getBoundingClientRect();
    const hx = p.x / k, hy = p.y / k;
    const above = r.top + hy - 96 - size / 2 >= sr.top + 4;
    const left = clamp(hx - size / 2, sr.left - r.left + 4, sr.right - r.left - size - 4);
    loupe.style.left = `${left}px`;
    loupe.style.top = `${hy + (above ? -96 : 96) - size / 2}px`;
    loupe.hidden = false;
  }

  /* ---- steps ---- */

  function go(n) {
    if (n > 1 && !st.photo) n = 1;
    st.step = n;
    shell.dataset.step = String(n);
    drop.hidden = n !== 1;
    view.hidden = n === 1;
    compare.hidden = n < 3;
    for (const b of stepBtns) {
      const k = Number(b.dataset.go);
      b.disabled = k > 1 && !st.photo;
      if (k === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('tryon-step-done', k < n);
    }
    foot.hidden = n === 1 && !st.photo;
    back.hidden = n === 1;
    next.textContent = NEXT_LABEL[n - 1];
    shareBtn.hidden = !(n === 4 && shareOk);
    status.textContent = '';
    syncTool();
    loupe.hidden = true;
    $('live').textContent = `Step ${n} of 4: ${STEPS[n - 1].title}`;
    if (n > 1) {
      fitView();
      requestRender();
    }
    if (n === 4) scheduleWarm();
    const focused = document.activeElement;
    if (dialog.open && (!focused || !dialog.contains(focused) || focused === dialog || focused.closest('[hidden]') || focused.disabled)) {
      (n === 1 ? $('pick') : next).focus({ preventScroll: true });
    }
  }

  function syncFinish() {
    for (const b of $$('[data-line]')) b.setAttribute('aria-pressed', String(b.dataset.line === sel.line));
    for (const b of $$('[data-color]')) b.setAttribute('aria-pressed', String(b.dataset.color === sel.color));
    for (const b of $$('[data-dir]')) b.setAttribute('aria-pressed', String((b.dataset.dir === 'h') === st.horiz));
    $('lineNote').textContent = LINES[sel.line].note || '';
    $('colorName').textContent = colorOf(sel.color).label;
  }

  function syncTool() {
    const on = st.step === 4 && st.tool !== 'off';
    for (const b of $$('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === st.tool));
    $('brushRow').hidden = st.tool === 'off';
    view.classList.toggle('tryon-erasing', on);
    if (!on) brush.hidden = true;
  }

  /* ---- erase brush ---- */

  const brushPhotoPx = () => st.brush * Math.max(st.photo.w, st.photo.h);

  function placeBrush(e) {
    const { r, k } = viewScale();
    const d = brushPhotoPx() / k;
    brush.style.width = `${d}px`;
    brush.style.height = `${d}px`;
    brush.style.left = `${e.clientX - r.left}px`;
    brush.style.top = `${e.clientY - r.top}px`;
    brush.hidden = false;
  }

  function paint(e) {
    if (!mask) mask = makeCanvas(Math.ceil(st.photo.w / 2), Math.ceil(st.photo.h / 2));
    const { r } = viewScale();
    const x = ((e.clientX - r.left) / r.width) * mask.width;
    const y = ((e.clientY - r.top) / r.height) * mask.height;
    const d = brushPhotoPx() * (mask.width / st.photo.w);
    const ctx = mask.getContext('2d');
    ctx.globalCompositeOperation = st.tool === 'restore' ? 'destination-out' : 'source-over';
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = d * 0.18;               // soft brush edge
    ctx.lineWidth = d * 0.85;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (stroke.last) {
      ctx.moveTo(stroke.last.x, stroke.last.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    } else {
      ctx.arc(x, y, d * 0.425, 0, Math.PI * 2);
      ctx.fill();
    }
    stroke.last = { x, y };
    dirty.mask = true;
    changed();
  }

  /* ---- save and share ---- */

  function canShareFiles() {
    try {
      if (!navigator.share || !navigator.canShare) return false;
      return navigator.canShare({ files: [new File([new Uint8Array(1)], FILE_NAME, { type: 'image/jpeg' })] });
    } catch {
      return false;
    }
  }

  /** Render at full strength and encode a JPG. Reuses the last result while nothing has changed. */
  async function exportBlob() {
    if (exportCache.blob && exportCache.version === version) return exportCache.blob;
    const at = version;
    if (!render(1)) throw new Error('renderer unavailable');
    const { w, h } = st.photo;
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d');
    ctx.drawImage(canvas, 0, 0);            // same task as the draw call, so the buffer is still valid
    requestRender();                        // put the preview back (compare or step 2 opacity)
    const text = `VOX ${linerio.describe(sel)} · visualisation`;
    const fs = Math.max(13, Math.round(Math.max(w, h) * 0.014));
    ctx.font = `600 ${fs}px system-ui, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, h - fs * 2.1, tw + fs * 1.6, fs * 2.1);
    ctx.fillStyle = '#e80808';
    ctx.fillRect(0, h - fs * 2.1, Math.max(3, fs * 0.25), fs * 2.1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, fs * 0.85, h - fs * 1.02);
    const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', 0.92));
    freeCanvas(out);
    if (!blob) throw new Error('encoding failed');
    if (at === version) exportCache = { version: at, blob };
    return blob;
  }

  /** Prepare the JPG shortly after the last change, so Share can run inside the tap itself. */
  function scheduleWarm() {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      if (!closed && st.step === 4 && !st.comparing && !stroke) exportBlob().catch(() => {});
    }, 600);
  }

  function download(blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = FILE_NAME;
    a.hidden = true;
    dialog.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  async function save() {
    status.textContent = 'Preparing your picture…';
    try {
      download(await exportBlob());
      if (!closed) status.textContent = 'Saved. Look in your downloads or photos.';
    } catch {
      if (!closed) status.textContent = 'Sorry, the picture could not be created. Please try again.';
    }
  }

  async function share() {
    let blob = null;
    try {
      blob = await exportBlob();
      await navigator.share({
        files: [new File([blob], FILE_NAME, { type: 'image/jpeg' })],
        title: 'My wall with VOX Linerio',
        text: linerio.describe(sel),
      });
    } catch (err) {
      if (closed || (err && err.name === 'AbortError')) return;     // the visitor closed the share sheet
      if (blob && err && err.name === 'NotAllowedError') status.textContent = 'Please tap Share once more.';
      else if (blob) { download(blob); status.textContent = 'Sharing is not available here, so the picture was saved instead.'; }
      else status.textContent = 'Sorry, the picture could not be created. Please try again.';
    }
  }

  /* ---- events ---- */

  const on = (el, type, fn, o) => el.addEventListener(type, fn, o);

  on($('close'), 'click', () => dialog.close());
  on(dialog, 'close', cleanup);
  // keep keys and wheel away from the 3D scene's own shortcuts while the modal is open
  for (const type of ['keydown', 'keyup', 'keypress', 'wheel']) on(dialog, type, (e) => e.stopPropagation(), { passive: true });

  on($('pick'), 'click', () => $('file').click());
  on($('shoot'), 'click', () => $('camera').click());
  for (const name of ['file', 'camera']) {
    on($(name), 'change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      loadFile(file);
    });
  }
  on($('sample'), 'click', () => {
    loadToken++;                 // abandon a photo that is still being decoded
    busy.hidden = true;
    useSample();
  });
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    $('shoot').hidden = false;
    $('dropHint').hidden = true;
  }

  // drag and drop: the whole modal is the target, so a missed drop never makes the browser open the file
  const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  on(dialog, 'dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); stage.classList.add('tryon-dragover'); } });
  on(dialog, 'dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  on(dialog, 'dragleave', (e) => { if (!dialog.contains(e.relatedTarget)) stage.classList.remove('tryon-dragover'); });
  on(dialog, 'drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    stage.classList.remove('tryon-dragover');
    loadFile(e.dataTransfer.files && e.dataTransfer.files[0]);
  });

  for (const b of stepBtns) on(b, 'click', () => go(Number(b.dataset.go)));
  on(back, 'click', () => go(st.step - 1));
  on(next, 'click', () => (st.step === 4 ? save() : go(st.step + 1)));
  on(shareBtn, 'click', share);

  // corner handles: pointer drag with capture, arrow keys for fine adjustment
  handles.forEach((el, i) => {
    on(el, 'pointerdown', (e) => {
      if (st.step !== 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const { r, k } = viewScale();
      el.setPointerCapture(e.pointerId);
      drag = { i, id: e.pointerId, dx: st.quad[i].x - (e.clientX - r.left) * k, dy: st.quad[i].y - (e.clientY - r.top) * k };
      st.dragging = true;
      el.classList.add('tryon-handle-active');
      clearTimeout(settleTimer);
      showLoupe(i);
      requestRender();
    });
    on(el, 'pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { r, k } = viewScale();
      drag.pending = { x: (e.clientX - r.left) * k + drag.dx, y: (e.clientY - r.top) * k + drag.dy };
      requestRender();                    // applied once per frame, however fast the pointer reports
    });
    const end = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.pending) moveCorner(i, drag.pending.x, drag.pending.y);
      drag = null;
      st.dragging = false;
      el.classList.remove('tryon-handle-active');
      loupe.hidden = true;
      quadChanged(true);
    };
    on(el, 'pointerup', end);
    on(el, 'pointercancel', end);
    on(el, 'lostpointercapture', end);
    on(el, 'keydown', (e) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || st.step !== 2) return;
      e.preventDefault();
      const stepPx = (e.shiftKey ? 12 : 2) * Math.max(1, st.photo.w / 800);
      moveCorner(i, st.quad[i].x + dir[0] * stepPx, st.quad[i].y + dir[1] * stepPx);
      showLoupe(i);
      settleSoon();
    });
    on(el, 'blur', () => { if (!drag) loupe.hidden = true; });
  });

  on($('resetQuad'), 'click', () => {
    st.quad = st.photo.quad0.map((p) => ({ ...p }));
    quadChanged(true);
  });

  // wall size
  const widthInput = $('width'), heightInput = $('height');
  on(widthInput, 'input', () => {
    const v = widthInput.valueAsNumber;
    if (!(v >= 0.5 && v <= 20)) return;
    st.widthM = v;
    quadChanged(true);
  });
  on(widthInput, 'change', () => { widthInput.value = st.widthM.toFixed(1); });
  on(heightInput, 'input', () => {
    const v = heightInput.valueAsNumber;
    if (heightInput.value !== '' && !(v >= 0.3 && v <= 20)) return;
    st.heightM = heightInput.value === '' ? null : v;
    quadChanged(true);
  });
  for (const b of $$('[data-nudge]')) {
    on(b, 'click', () => {
      st.widthM = clamp(Math.round((st.widthM + Number(b.dataset.by)) * 10) / 10, 0.5, 20);
      widthInput.value = st.widthM.toFixed(1);
      quadChanged(true);
    });
  }

  // finish
  for (const b of $$('[data-line]')) on(b, 'click', () => { sel.line = b.dataset.line; finishChanged(); });
  for (const b of $$('[data-color]')) on(b, 'click', () => { sel.color = b.dataset.color; finishChanged(); });
  for (const b of $$('[data-dir]')) on(b, 'click', () => { st.horiz = b.dataset.dir === 'h'; finishChanged(); });
  function finishChanged() {
    syncFinish();
    refreshPattern();
    changed();
  }

  // lighting match
  on($('light'), 'input', (e) => {
    st.light = Number(e.target.value) / 100;
    $('lightValue').textContent = `${e.target.value}%`;
    changed();
  });

  // before / after: press and hold (pointer, or Space / Enter)
  const setCompare = (v) => {
    if (st.comparing === v) return;
    st.comparing = v;
    compare.classList.toggle('tryon-compare-on', v);
    requestRender();
    if (!v && st.step === 4) scheduleWarm();
  };
  on(compare, 'pointerdown', (e) => { compare.setPointerCapture(e.pointerId); setCompare(true); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) on(compare, type, () => setCompare(false));
  on(compare, 'keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setCompare(true); } });
  on(compare, 'keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') setCompare(false); });
  on(compare, 'contextmenu', (e) => e.preventDefault());       // long-press on touch screens

  // erase brush
  for (const b of $$('[data-tool]')) on(b, 'click', () => { st.tool = b.dataset.tool; syncTool(); });
  on($('brushSize'), 'input', (e) => { st.brush = Number(e.target.value) / 100; });
  on($('clearMask'), 'click', () => {
    if (!mask) return;
    mask.getContext('2d').clearRect(0, 0, mask.width, mask.height);
    dirty.mask = true;
    changed();
  });
  const erasing = () => st.step === 4 && st.tool !== 'off';
  on(view, 'pointerdown', (e) => {
    if (!erasing() || stroke || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    view.setPointerCapture(e.pointerId);
    stroke = { id: e.pointerId, last: null };
    placeBrush(e);
    paint(e);
  });
  on(view, 'pointermove', (e) => {
    if (!erasing()) return;
    if (stroke ? stroke.id === e.pointerId : e.pointerType === 'mouse') placeBrush(e);
    if (stroke && stroke.id === e.pointerId) paint(e);
  });
  const endStroke = (e) => {
    if (!stroke || stroke.id !== e.pointerId) return;
    stroke = null;
    if (e.pointerType !== 'mouse') brush.hidden = true;
    scheduleWarm();
  };
  on(view, 'pointerup', endStroke);
  on(view, 'pointercancel', endStroke);
  on(view, 'pointerleave', () => { if (!stroke) brush.hidden = true; });

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitView()) : null;
  if (ro) ro.observe(stage);
  else on(window, 'resize', fitView);

  /* ---- teardown: release everything that holds pixels or GPU memory ---- */

  function cleanup() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    clearTimeout(settleTimer);
    clearTimeout(warmTimer);
    if (ro) ro.disconnect();
    else window.removeEventListener('resize', fitView);
    if (gl) gl.dispose();
    gl = null;
    if (st.photo) freeCanvas(st.photo.canvas);
    st.photo = null;
    freeCanvas(mask); freeCanvas(patternCanvas); freeCanvas(loupe);
    for (const c of grainCache.values()) freeCanvas(c);
    grainCache.clear();
    lightSrc = null;
    exportCache = { version: -1, blob: null };
    dialog.remove();
    if (opener && opener.isConnected && document.activeElement === document.body && typeof opener.focus === 'function') {
      opener.focus({ preventScroll: true });     // only if the browser did not already return focus
    }
    resolve({ selection: { ...sel } });
  }

  /* ---- automated checks only (never reachable from the UI) ----
   * openTryOn({ _test: { step: 'wall' | 'finish' | 'save', corners?: [[x, y] x 4] (sample-room pixels),
   *   file?: Blob (use this picture instead of the sample room), horiz?, light? (0..1), widthM?,
   *   compare?, loupe? (corner index), erase?: [[x, y], ...] (photo pixels), webgl1? } })
   * lets a headless browser, which cannot click, reach a given state. */
  async function applyTest(t) {
    if (t.file) {
      await loadFile(t.file);
    } else {
      useSample(t.corners && t.corners.map(([x, y]) => ({ x, y })));
    }
    if (closed || !st.photo) return;
    if (t.horiz != null) st.horiz = !!t.horiz;
    if (t.light != null) {
      st.light = clamp(Number(t.light), 0, 1);
      $('light').value = String(Math.round(st.light * 100));
      $('lightValue').textContent = `${$('light').value}%`;
    }
    if (t.widthM) { st.widthM = clamp(Number(t.widthM), 0.5, 20); widthInput.value = st.widthM.toFixed(1); }
    syncFinish();
    quadChanged(true);
    go({ wall: 2, finish: 3, save: 4 }[t.step] || 2);
    if (t.compare) { st.comparing = true; compare.classList.add('tryon-compare-on'); }
    if (t.loupe != null && st.step === 2) showLoupe(Number(t.loupe));
    if (t.erase && st.step === 4) {
      st.tool = 'erase';
      syncTool();
      const { r, k } = viewScale();
      stroke = { id: -1, last: null };
      for (const [x, y] of t.erase) paint({ clientX: r.left + x / k, clientY: r.top + y / k });
      stroke = null;
    }
    requestRender();
  }

  /* ---- open ---- */

  syncFinish();
  updateHeightHint();
  document.body.appendChild(dialog);
  try {
    go(1);
    dialog.showModal();
    if (opts._test) applyTest(opts._test).catch((err) => console.error('[tryon] test path failed', err));
  } catch (err) {
    console.error('[tryon] could not open', err);
    cleanup();                   // never leave a half-open modal behind; the promise resolves as closed
  }
}
