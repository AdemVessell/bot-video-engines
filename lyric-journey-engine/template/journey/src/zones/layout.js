/* Shared automatic line placement used by every bundled journey preset.
   The camera travels straight ahead at walking pace; every sung line sits
   face-on. In landscape, lines alternate upper and lower halves. In portrait,
   they sit in a steady upper band and the previous line exits before the next
   arrives, so two lockups never share the frame. */
import * as THREE from 'three';
import { Track } from '../camera.js';
import { Lockup } from '../type3d.js';
import { drive } from '../drive.js';
import { place, fakeLine } from './kit.js';
import { W, H } from '../engine.js';

const ARRIVALS = [['rise'], ['unfold'], ['condense'], ['assemble'], ['write', [0, 0, 0, 0], 0.3], ['drop'], ['flip'], ['streak', [24, 0, 0, 0]], ['pop'], ['orbit']];
const KINETIC_ARRIVALS = [['pop'], ['drop'], ['condense'], ['streak', [24, 0, 0, 0]], ['flip']];
export { ARRIVALS, KINETIC_ARRIVALS };
export const isPortrait = () => H > W * 1.15;
export function formatFill(lk, o = {}) {
  let fillW = o.capW ?? (isPortrait() ? 0.72 : 0.55);
  if (isPortrait()) fillW = Math.min(fillW, 0.72); // keep >= ~140 px off the right edge (X icon rail)
  const fillH = (o.capH ?? 0.68) * (H / W) * (lk.width / Math.max(0.35, lk.height));
  return Math.min(fillW, fillH);
}
export function formatDy(i) {
  return isPortrait() ? 0.26 : (i % 2 ? -0.27 : 0.27);
}
export function formatDx() {
  return isPortrait() ? -0.04 : 0;
}


export function rowsMarkup(words, max = 16) {
  const rows = [[]];
  for (const w of words) {
    const r = rows[rows.length - 1], len = r.join(' ').length;
    if (r.length && len + 1 + w.length > max) rows.push([w]); else r.push(w);
  }
  return rows.map((r) => r.join(' ')).join(' / ');
}

export function straightTrack(T0, T1, V, EYE) {
  return new Track([
    { t: T0, p: [0, EYE, 0], l: [0, EYE, -100], fov: 42 },
    { t: T1, p: [0, EYE, -V * (T1 - T0)], l: [0, EYE, -V * (T1 - T0) - 100], fov: 42 },
  ]);
}

export function placeLines(ctx, group, track, o = {}) {
  const T0 = o.t0 ?? 0, T1 = o.t1 ?? drive.duration, V = o.speed ?? 3, EYE = o.eye ?? 30;
  const lines = (o.lines || ctx.lines).filter((L) => L.words.length).slice().sort((a, b) => a.words[0].start - b.words[0].start);
  const lastStart = (lk) => lk.words[lk.words.length - 1].start;
  const lockups = lines.map((L, i) => {
    const [name, params, stagger] = ARRIVALS[i % ARRIVALS.length];
    const lk = new Lockup(L, rowsMarkup(L.words.map((w) => w.text))).fx(name, params, stagger);
    // Small lift so Bodoni hairlines hold up on the dusk sky.
    lk.color(new THREE.Color(0.98, 0.96, 0.93));
    lk.set('uGlowColor', new THREE.Color(1.0, 0.96, 0.90));
    lk.set('uIntensity', 1.4);
    lk.set('uHalo', 0.72);
    const a = L.words[0].start, b = L.words[L.words.length - 1].start, half = (b - a) / 2;
    const dist = Math.min(150, Math.max(45, 3 * V * half));
    const fill = formatFill(lk, { capW: isPortrait() ? 0.72 : 0.52, capH: 0.62 });
    place(lk, track, (a + b) / 2, { dist, dy: formatDy(i), fill, dx: formatDx() });
    group.add(lk.group);
    return lk;
  });
  for (let i = 1; i < lockups.length; i++) lockups[i].after(lastStart(lockups[i - 1]));
  lockups.forEach((lk, i) => {
    const last = lastStart(lk);
    const nx = lockups[i + (isPortrait() ? 1 : 2)];
    let a = last + (isPortrait() ? 0.9 : 1.6);
    if (nx) a = Math.min(a, nx.words[0].from - (isPortrait() ? 0.7 : 0.35));
    a = Math.max(a, last + 0.12);
    lk.exit(a, a + (isPortrait() ? 0.25 : 0.3));
  });
  const first = lines.length ? lines[0].words[0].start : T1;
  const lastSung = lines.length ? Math.max(...lines.map((L) => L.words[L.words.length - 1].end)) : T0;
  const fadeIn = Math.max(T0 + 0.05, Math.min(T0 + 0.6, first - 0.3));
  const fadeOut = Math.min(T1 - 0.25, Math.max(T1 - 2.5, lastSung + 0.3));
  const title = (o.title || '').trim();
  if (title && !title.includes('{{') && first - T0 > 4.5) {
    const tl = new Lockup(fakeLine(title.split(/\s+/).map((w, k) => [w, T0 + 1.2 + 0.3 * k, T0 + 1.5 + 0.3 * k])), title.split(/\s+/).join(' ')).fx('condense');
    tl.color(new THREE.Color(0.98, 0.96, 0.93));
    tl.set('uGlowColor', new THREE.Color(1.0, 0.96, 0.90));
    tl.set('uIntensity', 1.4);
    tl.set('uHalo', 0.72);
    const end = first - 1.4;
    place(tl, track, (T0 + 1.2 + end) / 2, { dist: 70, fill: formatFill(tl, { capW: 0.62, capH: 0.28 }), dx: formatDx() });
    tl.exit(end - 0.6, end);
    group.add(tl.group);
    lockups.push(tl);
  }
  return { lockups, first, lastSung, fadeIn, fadeOut };
}

export function span(o, ctx) {
  return { T0: o.t0 ?? 0, T1: o.t1 ?? drive.duration, V: o.speed ?? 3, EYE: o.eye ?? 30 };
}

export function placePosterLines(ctx, group, track, o = {}) {
  const arrivals = o.arrivals || ARRIVALS;
  const T0 = o.t0 ?? 0, T1 = o.t1 ?? drive.duration;
  const lines = (o.lines || ctx.lines).filter((L) => L.words.length).slice().sort((a, b) => a.words[0].start - b.words[0].start);
  const lastStart = (lk) => lk.words[lk.words.length - 1].start;
  const lockups = lines.map((L, i) => {
    const [name, params, stagger] = arrivals[i % arrivals.length];
    const lk = new Lockup(L, rowsMarkup(L.words.map((w) => w.text), o.maxRow ?? 16)).fx(name, params, stagger);
    if (o.color) lk.color(o.color, o.accent);
    if (o.glow) lk.set('uGlowColor', o.glow);
    if (o.intensity != null) lk.set('uIntensity', o.intensity);
    if (o.halo != null) lk.set('uHalo', o.halo);
    const a = L.words[0].start, b = L.words[L.words.length - 1].start, half = Math.max(0.2, (b - a) / 2);
    const dist = o.dist ?? Math.min(90, Math.max(50, 50 + 8 * (o.speed ?? 0.5) * half));
    const fill = formatFill(lk, { capW: o.capW, capH: o.capH });
    const dy = o.dy !== undefined ? o.dy : (typeof o.dySeq === 'function' ? o.dySeq(i) : formatDy(i));
    const tilt = typeof o.tilt === 'function' ? o.tilt(i) : (o.tilt || 0);
    const spin = typeof o.spin === 'function' ? o.spin(i) : (o.spin || 0);
    place(lk, track, (a + b) / 2, { dist, dy, fill, tilt, spin, dx: o.dx ?? formatDx() });
    group.add(lk.group);
    return lk;
  });
  for (let i = 1; i < lockups.length; i++) lockups[i].after(lastStart(lockups[i - 1]));
  lockups.forEach((lk, i) => {
    const last = lastStart(lk), nx = lockups[i + 1];
    let a = last + 0.9;
    if (nx) a = Math.min(a, nx.words[0].from - (isPortrait() ? 0.7 : 0.4));
    a = Math.max(a, last + 0.12);
    lk.exit(a, a + 0.25);
  });
  const first = lines.length ? lines[0].words[0].start : T1;
  const lastSung = lines.length ? Math.max(...lines.map((L) => L.words[L.words.length - 1].end)) : T0;
  const fadeIn = Math.max(T0 + 0.05, Math.min(T0 + 0.6, first - 0.3));
  const fadeOut = Math.min(T1 - 0.25, Math.max(T1 - 2.5, lastSung + 0.3));
  const title = (o.title || '').trim();
  if (title && !title.includes('{{') && first - T0 > 4.5) {
    const tl = new Lockup(fakeLine(title.split(/\s+/).map((w, k) => [w, T0 + 1.2 + 0.3 * k, T0 + 1.5 + 0.3 * k])), title.split(/\s+/).join(' ')).fx('condense');
    if (o.color) tl.color(o.color, o.accent);
    const end = first - 1.4;
    place(tl, track, (T0 + 1.2 + end) / 2, { dist: o.dist ?? 70, fill: formatFill(tl, { capW: 0.62, capH: 0.28 }), dx: o.dx ?? formatDx() });
    tl.exit(end - 0.6, end);
    group.add(tl.group);
    lockups.push(tl);
  }
  return { lockups, first, lastSung, fadeIn, fadeOut };
}
