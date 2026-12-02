/* high-sky: a long view above a soft cloud floor, words hanging in clear air. */
import * as THREE from 'three';
import { level } from '../../drive.js';
import { std, env, C, dir, step, mulberry32, scatter } from '../kit.js';
import { straightTrack, placeLines, span } from '../layout.js';

export function sky(ctx, o = {}) {
  const group = new THREE.Group();
  const { T0, T1, V, EYE } = span({ ...o, eye: o.eye ?? 140, speed: o.speed ?? 8 }, ctx);
  const rnd = mulberry32(o.seed || 4102);
  const puff = new THREE.SphereGeometry(1, 10, 8);
  const cloudM = std({ color: C(0.92, 0.93, 0.96), roughness: 1, transparent: true, opacity: 0.9, depthWrite: false }, 'sky-puff');
  cloudM.transparent = true; cloudM.opacity = 0.92;
  const len = V * (T1 - T0) + 400;
  group.add(scatter(puff, cloudM, 80, (i, p, q, s) => {
    const z = 40 - rnd() * (len + 200), x = (rnd() - 0.5) * 500, y = 20 + rnd() * 40, k = 18 + rnd() * 50;
    p.set(x, y, z); q.setFromEuler(new THREE.Euler(0, rnd() * 6.3, rnd() * 0.3)); s.set(k, k * (0.4 + rnd() * 0.3), k * 0.8);
  }));
  const track = straightTrack(T0, T1, V, EYE);
  const { lockups, fadeIn, fadeOut } = placeLines(ctx, group, track, { ...o, t0: T0, t1: T1, speed: V, eye: EYE });
  const E = {
    gain: 1.2,
    zenith: C(0.15, 0.28, 0.62), horizon: C(0.95, 0.72, 0.5), ground: C(0.7, 0.75, 0.85), horizonPow: 0.45,
    sunDir: dir(-25, 18), sunColor: C(3.4, 2.4, 1.4), sunSky: C(2.8, 1.8, 1.0), sunSize: 0.002, sunGlow: 1.6, sunCore: 24, bands: 0.2,
    fog: C(0.7, 0.75, 0.85), fogSun: C(1.6, 1.0, 0.5), fogSunPow: 4, density: 0.0005, falloff: 0.002,
    sunI: 3.0, hemiI: 0.7, hemiSky: C(0.45, 0.55, 0.85), hemiGround: C(0.55, 0.55, 0.6), shadowFocus: 180,
  };
  return {
    name: 'high sky', t0: T0, t1: T1, group, track, lockups, blurDepth: 50,
    env(t, c) { env(c, E); },
    update() {},
    post(t, P) {
      P.exposure = 1.08; P.bloom = 0.45 + 0.2 * level(t); P.rays = 0.3; P.vignette = 0.3; P.contrast = 1.04;
      P.veilColor.setRGB(0.7, 0.75, 0.85);
      P.veil = Math.max(1 - step(t, T0, fadeIn), step(t, fadeOut, T1));
    },
  };
}
