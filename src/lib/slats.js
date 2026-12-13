// Shared slat-panel geometry (Linerio, Fronto, any lamella profile).
import * as THREE from 'three';
import { mulberry32 } from '../textures.js';

/**
 * Builds a run of vertical slats covering a W x H rectangle.
 * Origin is the bottom-left corner of the wall; slats rise along +Y and face +Z.
 * Rotate the mesh for horizontal installation.
 *
 * @param {{pitch:number, slat:number, depth:number, base:number}} prof  metres. pitch = slat + gap,
 *        depth = total projection from the wall, base = thickness of the backing board.
 * @param {number} W  wall width (m)
 * @param {number} H  wall height (m)
 * @param {{texW?:number, texH?:number, seed?:number, sideShade?:number}} [o]  texW/texH = metres of
 *        material covered by one texture tile; every slat gets a random UV offset so grain differs.
 * @returns {THREE.BufferGeometry} with position, normal, uv and color (side faces darkened as cheap
 *        groove occlusion - use a material with vertexColors: true).
 */
export function buildSlatGeometry(prof, W, H, o = {}) {
  const { texW = 0.32, texH = 1.7, seed = 11, sideShade = 0.72 } = o;
  const d = prof.depth, b = prof.base;
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const quad = (verts, n, uvs, shade) => {
    const i0 = pos.length / 3;
    for (let k = 0; k < 4; k++) {
      pos.push(...verts[k]); nor.push(...n); uv.push(...uvs[k]); col.push(shade, shade, shade);
    }
    idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };
  const rnd = mulberry32(seed);
  const count = Math.ceil(W / prof.pitch);
  for (let i = 0; i < count; i++) {
    const x0 = i * prof.pitch + (prof.pitch - prof.slat) / 2;
    if (x0 >= W) break;
    const x1 = Math.min(x0 + prof.slat, W);
    const u0 = rnd() * 3, v0 = rnd() * 3;
    const u1 = u0 + (x1 - x0) / texW, v1 = v0 + H / texH;
    const us = (d - b) / texW;
    quad([[x0, 0, d], [x1, 0, d], [x1, H, d], [x0, H, d]], [0, 0, 1],
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], 1);
    quad([[x0, 0, b], [x0, 0, d], [x0, H, d], [x0, H, b]], [-1, 0, 0],
      [[u0 - us, v0], [u0, v0], [u0, v1], [u0 - us, v1]], sideShade);
    quad([[x1, 0, d], [x1, 0, b], [x1, H, b], [x1, H, d]], [1, 0, 0],
      [[u1, v0], [u1 + us, v0], [u1 + us, v1], [u1, v1]], sideShade);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
