/* open-sea: a camera flight over water, words face-on above the swell. */
import * as THREE from 'three';
import { level } from '../../drive.js';
import { makeOcean } from '../../ocean.js';
import { env, C, dir, step, std, scatter } from '../kit.js';
import { straightTrack, placeLines, span } from '../layout.js';

export function sea(ctx, o = {}) {
  const group = new THREE.Group();
  const { T0, T1, V, EYE } = span({ ...o, eye: o.eye ?? 22, speed: o.speed ?? 6 }, ctx);
  const ocean = makeOcean(ctx.sky, { amp: 0.7, chop: 1.1, glint: 1.2, rough: 0.45, mirror: 1 });
  group.add(ocean.mesh);
  // a few dark rocks breaking the surface, well off the camera path
  const rock = std({ color: C(0.12, 0.13, 0.14), roughness: 0.92 }, 'sea-rock');
  group.add(scatter(new THREE.IcosahedronGeometry(1, 1), rock, 24, (i, p, q, s) => {
    const z = -80 - i * 90, x = (i % 2 ? -1 : 1) * (90 + (i % 5) * 20), k = 6 + (i % 4) * 3;
    p.set(x, -1.5, z); q.setFromEuler(new THREE.Euler(0.2, i, 0.1)); s.set(k, k * 0.7, k);
  }));
  const track = straightTrack(T0, T1, V, EYE);
  const { lockups, fadeIn, fadeOut } = placeLines(ctx, group, track, { ...o, t0: T0, t1: T1, speed: V, eye: EYE });
  const E = {
    gain: 1.15,
    zenith: C(0.04, 0.08, 0.18), horizon: C(0.75, 0.45, 0.28), ground: C(0.04, 0.06, 0.08), horizonPow: 0.7,
    sunDir: dir(-20, 8), sunColor: C(3.2, 1.8, 0.9), sunSky: C(2.4, 1.3, 0.7), sunSize: 0.0018, sunGlow: 1.5, sunCore: 22, bands: 0.25,
    fog: C(0.12, 0.14, 0.18), fogSun: C(1.4, 0.7, 0.35), fogSunPow: 5, density: 0.0007, falloff: 0.003,
    sunI: 2.8, hemiI: 0.45, hemiSky: C(0.25, 0.35, 0.55), hemiGround: C(0.05, 0.07, 0.08), shadowFocus: 160,
  };
  return {
    name: 'open sea', t0: T0, t1: T1, group, track, lockups, blurDepth: 40,
    env(t, c) { env(c, E); },
    update() {},
    post(t, P) {
      P.exposure = 1.05; P.bloom = 0.55 + 0.25 * level(t); P.rays = 0.35; P.vignette = 0.4; P.contrast = 1.08;
      P.veilColor.setRGB(0, 0, 0);
      P.veil = Math.max(1 - step(t, T0, fadeIn), step(t, fadeOut, T1));
    },
  };
}
