// Herringbone floor texture, generated at runtime from a straight-plank decor photo.
//
// Individual planks (650 x 150 mm for Primerra Herringbone) are cut out of the photo - each from a
// different place, always with the grain along the plank and never across one of the photo's own
// plank joints - and laid in a true 90-degree herringbone, with fine dark joints. The result is one
// seamless tile (default 2 x 8 pattern periods = 32 different planks, about 1.84 x 1.70 m) that is
// repeated over the floor, so the cost is a single 1024 px texture and no extra geometry.
import * as THREE from 'three';

const R2 = Math.SQRT2;

/** Small seeded RNG so a decor always produces the same floor. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable seed from a string such as a decor id. */
export function seedFrom(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Geometry of the pattern. In "pattern" coordinates the planks are axis-aligned: plank H covers
 * [0,L] x [0,W], plank V covers [L,L+W] x [W-L,W], and the pair repeats with the lattice vectors
 * t1 = (W, W) and t2 = (L, -L). Rotated by 45 degrees those become the vertical period W*sqrt(2)
 * and the horizontal period L*sqrt(2), so a rectangle of cols x rows periods tiles seamlessly.
 * In tile coordinates u runs across the zigzag and v runs along its spines.
 *
 * @param {{l:number, w:number}} plank  metres
 * @returns {{w:number, h:number, peakU:number, planks:Array<{u:number, v:number, angle:number, id:number}>, count:number}}
 *   w/h = tile size in metres, peakU = u of a spine (the line through the points of the Vs),
 *   planks = every plank that touches the tile (centre u/v, long-axis angle, id of the plank image:
 *   planks that are copies of each other across the tile edges share an id), count = number of ids.
 */
export function herringboneLayout(plank, cols = 2, rows = 8) {
  const L = plank.l, W = plank.w;
  const tileW = cols * L * R2, tileH = rows * W * R2;
  const reach = Math.hypot(L, W) / 2;
  const mod = (a, n) => ((a % n) + n) % n;
  const planks = [];
  const mPad = Math.ceil((L + W) / W) + 1;
  for (let n = -1; n <= cols; n++) {
    for (let m = -mPad; m <= rows + 1; m++) {
      for (let type = 0; type < 2; type++) {
        // plank centre in pattern coordinates
        const px = (type === 0 ? L / 2 : L + W / 2) + m * W + n * L;
        const py = (type === 0 ? W / 2 : W - L / 2) + m * W - n * L;
        const u = (px - py) / R2, v = (px + py) / R2;
        if (u < -reach || u > tileW + reach || v < -reach || v > tileH + reach) continue;
        planks.push({ u, v, angle: Math.PI / 4 + (type ? Math.PI / 2 : 0),
          id: (type * rows + mod(m, rows)) * cols + mod(n, cols) });
      }
    }
  }
  return { w: tileW, h: tileH, peakU: (2 * L - W) / (2 * R2), planks, count: 2 * rows * cols };
}

/**
 * How the prepared Primerra decor photos (public/textures/primerra/*.jpg, 1024 x 683) are laid out:
 * straight planks running left to right, plank joints at about y = 129, 273, 423 and 567 px.
 * bands = usable strips between those joints as fractions of the image height; one band is one
 * 177.8 mm plank. Measured on the twelve photos; override via options.photo for other images.
 */
export const PRIMERRA_PHOTO = {
  bands: [[6, 124], [140, 266], [284, 416], [432, 560], [578, 678]].map(([a, b]) => [a / 683, b / 683]),
  bandM: 0.1778,          // real height of one photo plank
  bandPx: 146 / 683,      // its height in the photo, as a fraction of the image height
};

const WORK_W = 1024, WORK_H = 683;     // the photo is normalised to this size before analysis

/**
 * Finds the photo's own plank end joints (thin dark vertical lines) inside one band, so that no
 * herringbone plank is cut across one. Thresholds were tuned on the Primerra photos at 1024 x 683.
 */
function findEndJoints(lum, y0, y1) {
  const n = Math.max(1, Math.floor((y1 - y0) / 2));
  const joints = [];
  let last = -100;
  for (let x = 4; x < WORK_W - 4; x++) {
    let s = 0, c = 0;
    for (let y = y0; y < y1; y += 2) {
      const row = y * WORK_W;
      const d = (lum[row + x - 3] + lum[row + x + 3]) / 2 - lum[row + x];
      s += d;
      if (d > 1.5) c++;
    }
    if (s / n > 3.6 && c / n > 0.55) {
      if (x - last > 12) joints.push(x);
      last = x;
    }
  }
  return joints;
}

/** Splits [0, WORK_W] into the joint-free stretches of a band. */
function freeSegments(joints, margin = 6) {
  const segs = [];
  let start = 2;
  for (const j of joints) {
    if (j - margin > start) segs.push([start, j - margin]);
    start = j + margin;
  }
  if (WORK_W - 2 > start) segs.push([start, WORK_W - 2]);
  return segs;
}

/**
 * Draws the herringbone tile.
 *
 * @param {CanvasImageSource} image  decor photo, planks running horizontally
 * @param {object} [o]
 * @param {{l:number, w:number}} [o.plank]  plank size in metres (default 0.65 x 0.15)
 * @param {number} [o.cols] [o.rows]  pattern periods per tile (default 2 x 8)
 * @param {number} [o.size]  texture size in px (default 1024)
 * @param {number} [o.seed]  layout seed
 * @param {object} [o.photo]  photo layout, see PRIMERRA_PHOTO
 * @returns {{canvas:HTMLCanvasElement, sizeM:{w:number, h:number}, peakU:number}}
 */
export function drawHerringbone(image, o = {}) {
  const { plank = { l: 0.65, w: 0.15 }, cols = 2, rows = 8, size = 1024, seed = 1, photo = PRIMERRA_PHOTO } = o;
  const layout = herringboneLayout(plank, cols, rows);
  const rnd = rng(seed);

  // normalised copy of the photo + luminance for the joint search
  const work = document.createElement('canvas');
  work.width = WORK_W; work.height = WORK_H;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(image, 0, 0, WORK_W, WORK_H);
  let lum = null;
  let avg = [70, 55, 40];
  try {
    const px = wctx.getImageData(0, 0, WORK_W, WORK_H).data;
    lum = new Float32Array(WORK_W * WORK_H);
    let r = 0, g = 0, b = 0;
    for (let i = 0, k = 0; i < lum.length; i++, k += 4) {
      lum[i] = 0.3 * px[k] + 0.59 * px[k + 1] + 0.11 * px[k + 2];
      r += px[k]; g += px[k + 1]; b += px[k + 2];
    }
    avg = [r / lum.length, g / lum.length, b / lum.length];
  } catch { /* tainted canvas: skip the joint search */ }

  const pxPerM = (photo.bandPx * WORK_H) / photo.bandM;
  const wantW = plank.l * pxPerM, wantH = plank.w * pxPerM;
  const bands = photo.bands.map(([a, b]) => {
    const y0 = Math.round(a * WORK_H), y1 = Math.round(b * WORK_H);
    return { y0, y1, segs: freeSegments(lum ? findEndJoints(lum, y0, y1) : []) };
  });

  // one source rectangle per plank image; bands are dealt out evenly so neighbours differ
  const sources = [];
  let deck = [];
  for (let i = 0; i < layout.count; i++) {
    if (!deck.length) deck = bands.map((_, k) => k).sort(() => rnd() - 0.5);
    const band = bands[deck.pop()];
    const fits = band.segs.filter(([a, b]) => b - a >= wantW * 0.8);
    const seg = fits.length ? fits[Math.floor(rnd() * fits.length)]
      : band.segs.reduce((best, s) => (s[1] - s[0] > best[1] - best[0] ? s : best), [2, WORK_W - 2]);
    const sw = Math.min(wantW, seg[1] - seg[0]);
    const sh = Math.min(wantH, band.y1 - band.y0);
    sources.push({
      sx: seg[0] + rnd() * (seg[1] - seg[0] - sw),
      sy: band.y0 + rnd() * (band.y1 - band.y0 - sh),
      sw, sh,
      flip: rnd() < 0.5,
      tone: (rnd() - 0.5) * 0.10,          // plank-to-plank shade variation
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const joint = `rgb(${avg.map((c) => Math.round(c * 0.28)).join(',')})`;
  ctx.fillStyle = joint;
  ctx.fillRect(0, 0, size, size);
  const sx = size / layout.w, sy = size / layout.h;
  const L = plank.l, W = plank.w;

  for (const p of layout.planks) {
    const s = sources[p.id];
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.translate(p.u, p.v);
    ctx.rotate(p.angle + (s.flip ? Math.PI : 0));
    ctx.drawImage(work, s.sx, s.sy, s.sw, s.sh, -L / 2, -W / 2, L, W);
    ctx.fillStyle = s.tone > 0 ? `rgba(255,244,225,${s.tone})` : `rgba(20,10,0,${-s.tone})`;
    ctx.fillRect(-L / 2, -W / 2, L, W);
  }
  // joints: a hairline with a slightly wider soft shoulder (the micro-bevel of the planks)
  for (const [width, alpha] of [[0.0045, 0.16], [0.0018, 0.5]]) {
    ctx.strokeStyle = joint;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    for (const p of layout.planks) {
      ctx.setTransform(sx, 0, 0, sy, 0, 0);
      ctx.translate(p.u, p.v);
      ctx.rotate(p.angle);
      ctx.strokeRect(-L / 2, -W / 2, L, W);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas, sizeM: { w: layout.w, h: layout.h }, peakU: layout.peakU };
}

/**
 * Herringbone floor texture. Map it with repeat = (floorWidth / sizeM.w, floorDepth / sizeM.h);
 * the spines of the zigzag then run along the texture's V axis.
 * userData.sizeM = metres covered by one tile, userData.peakU = distance (m) from the tile's left
 * edge to a spine - use it to put a spine on the room's centre line.
 */
export function herringboneTexture(image, o = {}) {
  const { canvas, sizeM, peakU } = drawHerringbone(image, o);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.anisotropy ?? 8;
  t.userData.sizeM = sizeM;
  t.userData.peakU = peakU;
  return t;
}
