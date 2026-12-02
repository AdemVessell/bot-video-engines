/* night-ridge: a dark ridge under a cold sky, with a field of drifting motes. */
import * as THREE from 'three';
import { level } from '../../drive.js';
import { makeField } from '../../particles.js';
import { std, terrain, env, C, dir, step, fbm, mulberry32, scatter, spire } from '../kit.js';
import { straightTrack, placeLines, span } from '../layout.js';

export function night(ctx, o = {}) {
  const group = new THREE.Group();
  const { T0, T1, V, EYE } = span({ ...o, eye: o.eye ?? 28, speed: o.speed ?? 3.2 }, ctx);
  const len = V * (T1 - T0) + 200;
  const rnd = mulberry32(o.seed || 9003);
  const ground = (x, z) => 22 * fbm(x * 0.0025 + 2, z * 0.0025, 5) * step(Math.abs(x), 40, 180) + 0.8 * fbm(x * 0.02, z * 0.02, 3);
  group.add(terrain(ground, { x0: -1400, x1: 1400, z0: -len - 1600, z1: 120, nx: 320, nz: Math.min(800, Math.ceil((len + 1720) / 5)) },
    std({ color: C(0.08, 0.09, 0.12), roughness: 0.97 }, 'night-ground')));
  const stoneM = std({ color: C(0.16, 0.17, 0.2), roughness: 0.88 }, 'night-ridge');
  const geo = spire(1, 0.2, 5, stoneM).geometry;
  group.add(scatter(geo, stoneM, Math.ceil(len / 14), (i, p, q, s) => {
    const z = 20 - rnd() * (len + 200), x = (rnd() < 0.5 ? -1 : 1) * (80 + rnd() * 240), k = 10 + rnd() * 40;
    p.set(x, ground(x, z) - 1, z); q.setFromEuler(new THREE.Euler(0, rnd() * 6.3, 0)); s.set(k * 0.6, k, k * 0.6);
  }));
  const stars = makeField({ count: 1800, box: [400, 220, 400], size: 0.35, opacity: 0.9, color: C(0.85, 0.9, 1), twinkle: 1, additive: true, seed: 44, vel: [0, 0, 2] });
  group.add(stars.mesh);
  const track = straightTrack(T0, T1, V, EYE);
  const { lockups, fadeIn, fadeOut } = placeLines(ctx, group, track, { ...o, t0: T0, t1: T1, speed: V, eye: EYE });
  const E = {
    gain: 1.1,
    zenith: C(0.01, 0.02, 0.06), horizon: C(0.12, 0.16, 0.28), ground: C(0.03, 0.03, 0.05), horizonPow: 0.85,
    sunDir: dir(-50, 8), sunColor: C(0.6, 0.7, 1.1), sunSky: C(0.3, 0.4, 0.7), sunSize: 0.0008, sunGlow: 0.6, sunCore: 8, bands: 0.1,
    fog: C(0.03, 0.04, 0.07), fogSun: C(0.25, 0.3, 0.5), fogSunPow: 8, density: 0.0009, falloff: 0.004,
    sunI: 0.8, hemiI: 0.25, hemiSky: C(0.12, 0.16, 0.3), hemiGround: C(0.04, 0.04, 0.06), shadowFocus: 100,
  };
  return {
    name: 'night ridge', t0: T0, t1: T1, group, track, lockups, blurDepth: 28,
    env(t, c) { env(c, E); },
    update(t, c) { if (stars.u.uCenter) stars.u.uCenter.value.copy(c.camera.position); stars.u.uTime.value = t; },
    post(t, P) {
      P.exposure = 0.95; P.bloom = 0.7 + 0.2 * level(t); P.rays = 0.1; P.vignette = 0.55; P.contrast = 1.1;
      P.veilColor.setRGB(0, 0, 0);
      P.veil = Math.max(1 - step(t, T0, fadeIn), step(t, fadeOut, T1));
    },
  };
}
