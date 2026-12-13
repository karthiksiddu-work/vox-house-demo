// First-person look-around: the visitor stands at a viewpoint and turns a full 360 degrees.
// Drag to look (the scene follows the finger, like a panorama), wheel or pinch to zoom, arrow keys to
// turn. moveTo() glides to another viewpoint. Nothing here runs unless update() is called.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createLook(camera, dom, { onChange } = {}) {
  camera.rotation.order = 'YXZ';
  let yaw = 0, pitch = 0;             // radians; yaw 0 looks down -Z, positive turns left
  let vYaw = 0, vPitch = 0;           // inertia (rad / s)
  let zoom = 1, baseFov = camera.fov; // fov = baseFov * zoom
  let limits = { minPitch: -1.05, maxPitch: 1.05, minZoom: 0.5 };
  let glide = null;
  let changed = true;
  const pointers = new Map();
  let pinchStart = 0, zoomStart = 1;
  let lastMove = 0;

  const touch = () => { changed = true; onChange?.(); };
  const radPerPixel = () => THREE.MathUtils.degToRad(camera.fov) / Math.max(1, dom.clientHeight);

  function setAngles(y, p) {
    yaw = ((y % TAU) + TAU) % TAU;
    pitch = clamp(p, limits.minPitch, limits.maxPitch);
  }
  function anglesTowards(from, to) {
    const d = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y, -1, 1)) };
  }

  dom.addEventListener('pointerdown', (e) => {
    dom.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    vYaw = vPitch = 0;
    glide = glide && glide.locked ? glide : null;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      zoomStart = zoom;
    }
  });
  dom.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) {
      const k = radPerPixel();
      const now = performance.now();
      const dt = Math.max(0.001, (now - lastMove) / 1000);
      lastMove = now;
      setAngles(yaw + dx * k, pitch + dy * k);
      vYaw = clamp((dx * k) / dt, -6, 6);
      vPitch = clamp((dy * k) / dt, -6, 6);
      touch();
    } else if (pointers.size === 2 && pinchStart > 0) {
      const [a, b] = [...pointers.values()];
      zoom = clamp(zoomStart * (pinchStart / Math.hypot(a.x - b.x, a.y - b.y)), limits.minZoom, 1);
      touch();
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (performance.now() - lastMove > 80) vYaw = vPitch = 0;   // finger rested before lifting: no fling
    touch();
  };
  dom.addEventListener('pointerup', release);
  dom.addEventListener('pointercancel', release);
  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = clamp(zoom * Math.exp(e.deltaY * 0.0012), limits.minZoom, 1);
    touch();
  }, { passive: false });
  dom.tabIndex = 0;
  dom.addEventListener('keydown', (e) => {
    const step = 0.12;
    if (e.key === 'ArrowLeft') setAngles(yaw + step, pitch);
    else if (e.key === 'ArrowRight') setAngles(yaw - step, pitch);
    else if (e.key === 'ArrowUp') setAngles(yaw, pitch + step);
    else if (e.key === 'ArrowDown') setAngles(yaw, pitch - step);
    else return;
    e.preventDefault();
    touch();
  });

  return {
    /** Jump to a viewpoint: position [x,y,z], looking at [x,y,z]. */
    setView(position, lookAt, opts = {}) {
      camera.position.set(...position);
      const a = anglesTowards(position, lookAt);
      limits = { minPitch: opts.minPitch ?? -1.05, maxPitch: opts.maxPitch ?? 1.05, minZoom: opts.minZoom ?? 0.5 };
      setAngles(a.yaw, a.pitch);
      zoom = 1; vYaw = vPitch = 0; glide = null;
      touch();
    },
    /** Glide to another viewpoint over `ms` milliseconds. */
    moveTo(position, lookAt, ms = 900) {
      const a = anglesTowards(position, lookAt);
      let dYaw = a.yaw - yaw;
      dYaw = ((dYaw + Math.PI) % TAU + TAU) % TAU - Math.PI;      // shortest way round
      glide = { t: 0, ms, from: camera.position.clone(), to: new THREE.Vector3(...position),
        yaw0: yaw, dYaw, pitch0: pitch, pitch1: clamp(a.pitch, limits.minPitch, limits.maxPitch), zoom0: zoom };
      vYaw = vPitch = 0;
      touch();
    },
    setBaseFov(fov) { baseFov = fov; touch(); },
    get moving() { return !!glide || Math.abs(vYaw) + Math.abs(vPitch) > 0.002 || pointers.size > 0; },
    /** Advance inertia / glides. Returns true when the camera changed and a frame is needed. */
    update(dt) {
      if (glide) {
        glide.t = Math.min(1, glide.t + (dt * 1000) / glide.ms);
        const k = ease(glide.t);
        camera.position.lerpVectors(glide.from, glide.to, k);
        setAngles(glide.yaw0 + glide.dYaw * k, glide.pitch0 + (glide.pitch1 - glide.pitch0) * k);
        zoom = glide.zoom0 + (1 - glide.zoom0) * k;
        if (glide.t >= 1) glide = null;
        changed = true;
      } else if (pointers.size === 0 && Math.abs(vYaw) + Math.abs(vPitch) > 0.002) {
        setAngles(yaw + vYaw * dt, pitch + vPitch * dt);
        const decay = Math.exp(-dt * 5.5);
        vYaw *= decay; vPitch *= decay;
        changed = true;
      }
      if (!changed) return false;
      changed = false;
      camera.rotation.set(pitch, yaw, 0);
      const fov = baseFov * zoom;
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
      return true;
    },
  };
}
