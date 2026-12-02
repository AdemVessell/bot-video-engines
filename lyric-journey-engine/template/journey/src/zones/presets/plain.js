/* dusk-plain: a dusk meadow with standing stones. The default bundled journey. */
import * as THREE from 'three';
import { drive, level } from '../../drive.js';
import { std, terrain, env, C, dir, step, fbm, mulberry32, scatter, spire, makeMist } from '../kit.js';
import { straightTrack, placeLines, span } from '../layout.js';

export function plain(ctx, o = {}) {
  const group = new THREE.Group();
  const { T0, T1, V, EYE } = span({ ...o, eye: o.eye ?? 30, speed: o.speed ?? 3 }, ctx);
  const len = V * (T1 - T0) + 200;
  const rnd = mulberry32(o.seed || 7001);
  const ground = (x, z) => 18 * fbm(x * 0.003 + 5, z * 0.003, 5) * step(Math.abs(x), 30, 140) + 1.1 * fbm(x * 0.02, z * 0.02, 3) - 0.6;
  group.add(terrain(ground, { x0: -1500, x1: 1500, z0: -len - 1800, z1: 150, nx: 400, nz: Math.min(1000, Math.ceil((len + 1950) / 4)) },
    std({ color: C(0.3, 0.25, 0.2), roughness: 0.95 }, 'meadow')));
  const stoneM = std({ color: C(0.36, 0.33, 0.31), roughness: 0.9 }, 'stone');
  for (let v = 0; v < 3; v++) {
    const geo = spire(1, 0.16, 3 + v * 5, stoneM).geometry;
    group.add(scatter(geo, stoneM, Math.ceil(len / 9), (i, p, q, s) => {
      const z = 40 - rnd() * (len + 300), x = (rnd() < 0.5 ? -1 : 1) * (60 + Math.pow(rnd(), 1.4) * 220), k = 4 + rnd() * 22;
      p.set(x, ground(x, z) - 0.5, z); q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.12, rnd() * 6.3, (rnd() - 0.5) * 0.12)); s.set(k * (0.5 + rnd() * 0.5), k, k * (0.5 + rnd() * 0.5));
    }));
    group.add(scatter(geo, stoneM, 40, (i, p, q, s) => {
      const z = -rnd() * (len + 900), x = (rnd() < 0.5 ? -1 : 1) * (260 + rnd() * 520), k = 60 + rnd() * 140;
      p.set(x, ground(x, z) - 4, z); q.setFromEuler(new THREE.Euler(0, rnd() * 6.3, 0)); s.set(k * 0.7, k, k * 0.7);
    }));
  }
  group.add(scatter(new THREE.IcosahedronGeometry(1, 1), std({ color: C(0.38, 0.35, 0.31), roughness: 0.92 }, 'stone-pebble'), 2400, (i, p, q, s) => {
    const z = 40 - rnd() * (len + 300), x = (rnd() - 0.5) * 300;
    p.set(x, ground(x, z), z); q.setFromEuler(new THREE.Euler(rnd(), rnd(), rnd())); s.set(0.3 + rnd() * 1.2, 0.2 + rnd() * 0.6, 0.3 + rnd() * 1.2);
  }));
  const mist = makeMist({ count: Math.ceil(len / 80), z0: -30, z1: -len, width: 620, height: 50, y: 12, opacity: 0.18, spreadX: 140, bottom: -1, soft: 12, tint: C(1, 0.9, 0.86), seed: 31 });
  group.add(mist.group);
  const track = straightTrack(T0, T1, V, EYE);
  const { lockups, fadeIn, fadeOut } = placeLines(ctx, group, track, { ...o, t0: T0, t1: T1, speed: V, eye: EYE });
  const E = {
    gain: 1.3,
    zenith: C(0.06, 0.08, 0.2), horizon: C(0.85, 0.42, 0.3), ground: C(0.2, 0.15, 0.18), horizonPow: 0.55,
    sunDir: dir(-38, 3), sunColor: C(3.0, 1.5, 0.75), sunSky: C(2.6, 1.2, 0.55), sunSize: 0.0016, sunGlow: 1.3, sunCore: 20, bands: 0.4,
    fog: C(0.2, 0.15, 0.18), fogSun: C(1.2, 0.6, 0.3), fogSunPow: 6, density: 0.0011, falloff: 0.004,
    sunI: 2.6, hemiI: 0.55, hemiSky: C(0.3, 0.32, 0.55), hemiGround: C(0.22, 0.16, 0.14), shadowFocus: 110,
  };
  return {
    name: 'dusk plain', t0: T0, t1: T1, group, track, lockups, blurDepth: 30,
    env(t, c) { env(c, E); },
    update(t) { mist.u.uOpacity.value = 0.14 + 0.1 * level(t); },
    post(t, P) {
      P.exposure = 1.0; P.bloom = 0.5 + 0.3 * level(t); P.rays = 0.25; P.vignette = 0.45; P.contrast = 1.06;
      P.veilColor.setRGB(0, 0, 0);
      P.veil = Math.max(1 - step(t, T0, fadeIn), step(t, fadeOut, T1));
    },
  };
}
