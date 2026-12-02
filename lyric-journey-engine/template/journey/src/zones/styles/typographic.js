/* Typographic styles: kinetic, neon, minimal, zine, dreamy.
   Same lockup / camera / asset / check path as the journey worlds; only the
   look (type, palette, motion, finish) changes. */
import * as THREE from 'three';
import { drive } from '../../drive.js';
import { env, C, dir } from '../kit.js';
import { straightTrack, placePosterLines, span, KINETIC_ARRIVALS, ARRIVALS } from '../layout.js';

function backdrop(group, color, eye) {
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 2400),
    new THREE.MeshBasicMaterial({ color, depthWrite: true }),
  );
  wall.position.set(0, eye, -600);
  group.add(wall);
  return wall;
}

function typographic(ctx, o, S) {
  const { T0, T1, V, EYE } = span({ ...o, eye: S.eye ?? 12, speed: S.speed ?? 0.45 }, ctx);
  const group = new THREE.Group();
  const track = straightTrack(T0, T1, V, EYE);
  if (S.fov) for (const k of track.keys) k.fov = S.fov;
  if (S.build) S.build(group, { T0, T1, V, EYE });
  else backdrop(group, S.wall ?? 0x0a0a0c, EYE);
  const placed = placePosterLines(ctx, group, track, {
    ...o, t0: T0, t1: T1, speed: V, eye: EYE,
    arrivals: S.arrivals || ARRIVALS,
    color: S.color, accent: S.accent, glow: S.glow,
    capW: S.capW, capH: S.capH, dist: S.dist, tilt: S.tilt, spin: S.spin, dySeq: S.dySeq,
    intensity: S.intensity, halo: S.halo,
  });
  const E = S.env;
  return {
    name: S.name, t0: T0, t1: T1, group, track, lockups: placed.lockups, blurDepth: S.blurDepth ?? 18,
    env(t, c) { env(c, E); },
    update() {},
    post(t, P) {
      S.post(t, P, placed);
      P.veilColor.setRGB(S.veilR ?? 0, S.veilG ?? 0, S.veilB ?? 0);
      P.veil = Math.max(1 - step01(t, T0, placed.fadeIn), step01(t, placed.fadeOut, T1));
    },
  };
}
function step01(t, a, b) {
  if (b <= a) return t >= b ? 1 : 0;
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

const DARK = {
  gain: 1, zenith: C(0.04, 0.04, 0.05), horizon: C(0.05, 0.05, 0.06), ground: C(0.03, 0.03, 0.035),
  horizonPow: 0.8, sunDir: dir(-20, 40), sunColor: C(0.2, 0.2, 0.22), sunSky: C(0.1, 0.1, 0.12),
  sunSize: 0, sunGlow: 0, sunCore: 1, bands: 0,
  fog: C(0.04, 0.04, 0.05), fogSun: C(0.1, 0.1, 0.1), fogSunPow: 4, density: 0.00004, falloff: 0.01,
  sunI: 0.2, hemiI: 0.25, hemiSky: C(0.2, 0.2, 0.22), hemiGround: C(0.08, 0.08, 0.09), shadowFocus: 80,
};

export function kinetic(ctx, o = {}) {
  return typographic(ctx, o, {
    name: 'kinetic', eye: 12, speed: 0.35, fov: 32, dist: 58,
    arrivals: KINETIC_ARRIVALS,
    color: new THREE.Color(0.98, 0.96, 0.92),
    glow: new THREE.Color(0.28, 0.26, 0.24),
    intensity: 0.85, halo: 0.18,
    wall: 0x0b0b0e,
    capW: 0.88, capH: 0.72,
    env: { ...DARK, zenith: C(0.03, 0.03, 0.04), horizon: C(0.08, 0.04, 0.04) },
    blurDepth: 12,
    build(group, { EYE }) {
      backdrop(group, 0x0b0b0e, EYE);
      // 9:16 + fov 32: half-width is ~13 at z=-80 and ~19 at z=-120, so -22/26 would sit off-frame.
      // Park them on the portrait edges (widths stay 6 and 3) so they read as side rails, not a full column.
      const slab = new THREE.Mesh(new THREE.PlaneGeometry(6, 1400), new THREE.MeshBasicMaterial({ color: 0xc4162a }));
      slab.position.set(-12, EYE, -80); group.add(slab);
      const slab2 = new THREE.Mesh(new THREE.PlaneGeometry(3, 1400), new THREE.MeshBasicMaterial({ color: 0xf0c420 }));
      slab2.position.set(18.5, EYE, -120); group.add(slab2);
    },
    post(t, P) {
      Object.assign(P, { exposure: 0.96, bloom: 0.22, bloomThreshold: 1.3, contrast: 1.14, saturation: 0.9,
        lookPower: 1.12, lookSat: 1.05, vignette: 0.42, ca: 0.15, grain: 0.02, rays: 0 });
    },
  });
}

export function neon(ctx, o = {}) {
  return typographic(ctx, o, {
    name: 'neon', eye: 12, speed: 0.3, fov: 34, dist: 60,
    arrivals: [['condense'], ['pop'], ['streak', [18, 0, 0, 0]], ['unfold']],
    color: new THREE.Color(0.55, 0.96, 1.0),
    accent: new THREE.Color(1.0, 0.35, 0.85),
    glow: new THREE.Color(0.4, 0.9, 1.0),
    env: {
      ...DARK,
      zenith: C(0.03, 0.02, 0.12), horizon: C(0.25, 0.05, 0.35), ground: C(0.05, 0.02, 0.1),
      sunDir: dir(-15, 8), sunColor: C(1.4, 0.3, 1.0), sunSky: C(0.8, 0.2, 1.2), sunSize: 0.001, sunGlow: 1.4, bands: 0.25,
      fog: C(0.08, 0.03, 0.14), fogSun: C(0.8, 0.2, 1.0), density: 0.00008, falloff: 0.008,
      sunI: 0.6, hemiI: 0.35, hemiSky: C(0.2, 0.1, 0.4),
    },
    build(group, { EYE, T0, T1, V }) {
      const len = V * (T1 - T0) + 800;
      const pts = [];
      const w = 400, step = 28;
      for (let x = -w; x <= w; x += step) pts.push(new THREE.Vector3(x, 0, 40), new THREE.Vector3(x, 0, -len));
      for (let z = 40; z >= -len; z -= step) pts.push(new THREE.Vector3(-w, 0, z), new THREE.Vector3(w, 0, z));
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xff2bd6, transparent: true, opacity: 0.55 }));
      grid.position.y = -40; group.add(grid);
      const g2 = new THREE.BufferGeometry().setFromPoints(pts);
      const grid2 = new THREE.LineSegments(g2, new THREE.LineBasicMaterial({ color: 0x22e6ff, transparent: true, opacity: 0.25 }));
      grid2.position.y = -40.5; group.add(grid2);
    },
    post(t, P) {
      Object.assign(P, { exposure: 0.92, bloom: 0.95, bloomThreshold: 0.7, bloomKnee: 0.5, contrast: 1.08,
        saturation: 1.15, lookPower: 1.18, lookSat: 1.25, vignette: 0.5, ca: 0.8, grain: 0.03, rays: 0.15 });
    },
  });
}

export function minimal(ctx, o = {}) {
  return typographic(ctx, o, {
    name: 'minimal', eye: 12, speed: 0.15, fov: 36, dist: 62,
    arrivals: [['rise'], ['condense'], ['unfold']],
    color: new THREE.Color(0.96, 0.96, 0.96),
    wall: 0x0a0a0a,
    capW: 0.78, capH: 0.62,
    env: { ...DARK, zenith: C(0.02, 0.02, 0.02), horizon: C(0.04, 0.04, 0.04), ground: C(0.02, 0.02, 0.02), sunSize: 0 },
    blurDepth: 8,
    build(group, { EYE }) { backdrop(group, 0x0a0a0a, EYE); },
    post(t, P) {
      Object.assign(P, { exposure: 1.0, bloom: 0.08, bloomThreshold: 1.6, contrast: 1.02, saturation: 0.05,
        lookPower: 1.0, lookSat: 1.0, vignette: 0.22, ca: 0.0, grain: 0.008, rays: 0 });
    },
  });
}

export function zine(ctx, o = {}) {
  const spin = (i) => (i % 2 ? 5 : -4);
  return typographic(ctx, o, {
    name: 'zine', eye: 12, speed: 0.25, fov: 38, dist: 58, spin,
    arrivals: [['write', [0, 0, 0, 0], 0.3], ['drop'], ['assemble'], ['pop']],
    color: new THREE.Color(0.92, 0.88, 0.78),
    capW: 0.84, capH: 0.7,
    env: {
      ...DARK,
      gain: 1, zenith: C(0.62, 0.58, 0.5), horizon: C(0.72, 0.68, 0.58), ground: C(0.55, 0.5, 0.42),
      sunDir: dir(-30, 50), sunColor: C(0.9, 0.85, 0.75), sunSky: C(0.8, 0.75, 0.65), sunSize: 0,
      fog: C(0.7, 0.66, 0.56), density: 0.00005, falloff: 0.01,
      sunI: 0.4, hemiI: 0.5, hemiSky: C(0.7, 0.66, 0.58), hemiGround: C(0.5, 0.46, 0.4),
    },
    veilR: 0.7, veilG: 0.66, veilB: 0.56,
    build(group, { EYE }) {
      // Light ink needs a dark ground; the old paper-white wall washed the type out.
      // Paper lip colour 0xd8cbb3 is used on the sheets themselves.
      backdrop(group, 0x26201a, EYE);
      const papers = [0xd8cbb3, 0xb9a890, 0xe6dcc8, 0x9a9084];
      for (let i = 0; i < 6; i++) {
        // 0.4 of the old 220-unit sheets would fill 9:16 at z=-80..-180; size them to ~0.4 of the frame instead.
        const z = -80 - i * 16;
        const half = Math.abs(z) * Math.tan(38 * Math.PI / 360) * 0.5625;
        const w = 2 * half * 0.4, h = w * 1.35;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: papers[i % papers.length], side: THREE.DoubleSide }));
        const side = i % 2 ? 1 : -1;
        m.position.set(side * half * 1.05, EYE + ((i % 3) - 1) * 16, z);
        m.rotation.set((i % 3) * 0.22 - 0.18, side * 0.45, i % 2 ? 0.36 : -0.28);
        group.add(m);
      }
    },
    post(t, P) {
      Object.assign(P, { exposure: 1.05, bloom: 0.05, bloomThreshold: 1.8, contrast: 1.18, saturation: 0.35,
        lookPower: 1.08, lookSat: 0.9, vignette: 0.28, ca: 0.05, grain: 0.08, rays: 0 });
    },
  });
}

export function dreamy(ctx, o = {}) {
  return typographic(ctx, o, {
    name: 'dreamy', eye: 14, speed: 0.22, fov: 38, dist: 64,
    arrivals: [['rise'], ['unfold'], ['orbit'], ['write', [0, 0, 0, 0], 0.4]],
    color: new THREE.Color(0.99, 0.98, 0.99),
    glow: new THREE.Color(1.0, 0.96, 0.98),
    intensity: 1.4, halo: 0.8,
    capW: 0.8, capH: 0.66,
    env: {
      ...DARK,
      gain: 1.1, zenith: C(0.35, 0.32, 0.48), horizon: C(0.85, 0.72, 0.78), ground: C(0.55, 0.48, 0.58),
      horizonPow: 0.5, sunDir: dir(-25, 15), sunColor: C(1.4, 1.1, 1.2), sunSky: C(1.2, 0.9, 1.1),
      sunSize: 0.002, sunGlow: 1.6, sunCore: 12, bands: 0.15,
      fog: C(0.7, 0.62, 0.72), fogSun: C(1.1, 0.9, 1.0), density: 0.00012, falloff: 0.006,
      sunI: 0.9, hemiI: 0.55, hemiSky: C(0.6, 0.55, 0.7), hemiGround: C(0.45, 0.4, 0.45),
    },
    veilR: 0.75, veilG: 0.68, veilB: 0.78,
    blurDepth: 28,
    build(group, { EYE }) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd8ea, transparent: true, opacity: 0.18, depthWrite: false });
      for (let i = 0; i < 12; i++) {
        const s = 8 + (i % 5) * 6;
        const m = new THREE.Mesh(new THREE.SphereGeometry(s, 16, 12), mat);
        m.position.set(((i * 47) % 160) - 80, EYE + ((i * 13) % 50) - 16, -180 - i * 30);
        group.add(m);
      }
    },
    post(t, P) {
      Object.assign(P, { exposure: 1.05, bloom: 0.85, bloomThreshold: 0.85, bloomKnee: 0.7, contrast: 0.96,
        saturation: 1.08, lookPower: 1.1, lookSat: 1.12, vignette: 0.32, ca: 0.35, grain: 0.02, rays: 0.1 });
    },
  });
}

export const grunge = zine;
