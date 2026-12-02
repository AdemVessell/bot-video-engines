/* Stage engine: one 2D paint canvas per frame, one WebGL finish pass, one style
 * compositor. Everything is a pure function of song time t, so preview, stills,
 * check and the offline render agree frame for frame.
 *
 * A style module exports { name, fonts, finish, setup(S), draw(S, t) }.
 * draw() paints S.ctx and calls S.mark(word, x, y, w, h, alpha) for every sung
 * word it shows; check_stage.mjs reads those marks at each word's onset. */
import { loadDrive, drive, band, level, flux, hits, bandGroup } from './drive.js';
import { STYLES, resolveStyle } from './styles/index.js';
import { Finish } from './finish.js';
import { loadAssets, seekAssets } from './assets.js';
import * as K from './kit.js';

export const FORMATS = {
  vertical: [1080, 1920], portrait: [1080, 1350], square: [1080, 1080], classic: [1080, 1440], widescreen: [1920, 1080],
};
export const FORMAT_ALIASES = { '9:16': 'vertical', '4:5': 'portrait', '1:1': 'square', '3:4': 'classic', '16:9': 'widescreen' };
export const formatKey = (f) => { const k = String(f || 'vertical').toLowerCase(); return FORMATS[k] ? k : FORMAT_ALIASES[k] || 'vertical'; };

export const LAND = 0.04;                       // every word fully arrived 40 ms before its sung onset
const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('stage');

function buildSong(timed, title, duration) {
  const byLine = new Map();
  for (const w of timed.words) { if (!byLine.has(w.line_id)) byLine.set(w.line_id, []); byLine.get(w.line_id).push(w); }
  const lines = timed.lines.map((L, li) => {
    const words = (byLine.get(L.id) || []).slice().sort((a, b) => a.start - b.start)
      .map((w, i) => ({ text: w.text, start: w.start, end: w.end, i, lineId: L.id, li }));
    return { id: L.id, li, text: L.text, section: L.section || 'song', words, start: words[0]?.start ?? L.start, end: words.at(-1)?.end ?? L.end };
  }).filter((L) => L.words.length);
  // hero word per line: the longest held word, ties to the later one (line endings carry weight)
  for (const L of lines) {
    let best = L.words[0];
    for (const w of L.words) if ((w.end - w.start) * (1 + w.text.length / 12) >= (best.end - best.start) * (1 + best.text.length / 12)) best = w;
    best.hero = true; L.hero = best;
  }
  // each line owns the screen from `show` (a short lead before its first word) to `hide`
  lines.forEach((L, i) => {
    const prevEnd = i ? lines[i - 1].end : 0;
    L.show = Math.max(i ? prevEnd + 0.08 : 0, L.start - 0.9, 0);
    if (i === 0) L.show = Math.min(L.show, Math.max(0, L.start - 0.6));
  });
  lines.forEach((L, i) => { L.hide = i < lines.length - 1 ? lines[i + 1].show : Math.min(duration, L.end + 2.5); });
  const words = lines.flatMap((L) => L.words);
  return { title, lines, words, duration };
}

async function boot() {
  const [d, timed] = await Promise.all([fetch('../assets/drive.json').then((r) => r.json()), fetch('../timing.json').then((r) => r.json())]);
  loadDrive(d);
  let preset = {}, assetsSpec = { assets: [] };
  try { const r = await fetch('./preset.json'); if (r.ok) preset = await r.json(); } catch { /* defaults */ }
  try { const r = await fetch('../assets.json'); if (r.ok) assetsSpec = await r.json(); } catch { /* none */ }
  const format = formatKey(Q.get('format') || preset.format);
  const [W, H] = FORMATS[format];
  const styleName = resolveStyle(Q.get('style') || preset.style);
  const style = STYLES[styleName];
  canvas.width = W; canvas.height = H;
  const paint = document.createElement('canvas'); paint.width = W; paint.height = H;
  const ctx = paint.getContext('2d', { willReadFrequently: false });
  for (const f of style.fonts || []) await document.fonts.load(f);
  await document.fonts.ready;
  const title = document.querySelector('h1')?.textContent || timed.title || '';
  const song = buildSong(timed, title, d.duration);
  const marks = new Map();
  const S = {
    W, H, format, style: styleName, ctx, paint, song, title, preset, K,
    min: Math.min(W, H), max: Math.max(W, H), portrait: H > W * 1.15, landscape: W > H * 1.15,
    drive, band, level, flux, hits, bandGroup,
    kick: (t) => hits(t, 0.16, 0.45), bass: (t) => bandGroup(0, 6, t), air: (t) => bandGroup(22, 31, t),
    rng: K.rng(1234), assets: [], t: 0, frame: 0,
    // 0 → 1, reaching 1 exactly LAND seconds before the onset
    arrive: (w, t, dur = 0.16) => K.clamp((t - (w.start - LAND - dur)) / dur, 0, 1),
    // 0 → 1 line-intro, never later than the line's first landing
    open: (L, t, dur = 0.4) => K.clamp((t - L.show) / Math.max(0.001, Math.min(dur, L.words[0].start - LAND - L.show)), 0, 1),
    // 0 → 1 line-exit, never before the last word has landed and been seen
    outro: (L, t, dur = 0.4) => { const st = Math.max(L.hide - dur, L.words.at(-1).start + 0.02); return K.clamp((t - st) / Math.max(0.05, L.hide - st), 0, 1); },
    lineAt: (t) => song.lines.find((L) => t >= L.show && t < L.hide) || null,
    lineIndexAt: (t) => song.lines.findIndex((L) => t >= L.show && t < L.hide),
    activeWord: (L, t) => { let a = null; for (const w of L.words) if (t >= w.start - LAND - 0.001) a = w; return a; },
    mark(w, x, y, ww, hh, alpha = 1) { marks.set(w.lineId + ':' + w.i, { line: w.lineId, i: w.i, text: w.text, x, y, w: ww, h: hh, alpha }); },
    marks,
  };
  S.assets = await loadAssets(assetsSpec, S);
  if (style.setup) await style.setup(S);
  const finish = new Finish(canvas, style.finish || {});
  async function renderFilmFrame(t) {
    S.t = t; marks.clear();
    await seekAssets(S, t);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.clearRect(0, 0, W, H);
    style.draw(S, t);
    const fx = typeof style.finish === 'function' ? style.finish(S, t) : (style.finish || {});
    finish.render(paint, { ...fx, ...(style.finishAt ? style.finishAt(S, t) : {}) }, t, S.frame++);
    window.lastSamples = 1;
  }
  window.renderFilmFrame = renderFilmFrame;
  window.stageProbe = { S, song, marks, W, H, format, style: styleName, renderFilmFrame,
    probe: async (t) => { await renderFilmFrame(t); return [...marks.values()]; },
    // luminance spread inside a box of the paint canvas (pre-finish): 0..1
    contrast(b) {
      const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
      const w = Math.max(1, Math.min(W - x, Math.ceil(b.w))), h = Math.max(1, Math.min(H - y, Math.ceil(b.h)));
      const px = ctx.getImageData(x, y, w, h).data, L = [];
      const step = Math.max(1, Math.floor((w * h) / 4000));
      for (let i = 0; i < w * h; i += step) { const j = i * 4; L.push((0.2126 * px[j] + 0.7152 * px[j + 1] + 0.0722 * px[j + 2]) / 255); }
      L.sort((a, b) => a - b);
      return L[Math.floor(L.length * 0.97)] - L[Math.floor(L.length * 0.03)];
    } };
  await renderFilmFrame(Number(Q.get('t') || 0));
  document.getElementById('loading').classList.add('hidden');
  window.filmReady = true;
}

boot().catch((e) => { document.getElementById('loading').textContent = 'Error: ' + e.message; console.error(e); window.filmError = String(e.stack || e); });

/* live preview with audio (lj play) */
const audio = document.getElementById('audio');
if (!Q.has('film')) {
  canvas.addEventListener('click', () => { audio.paused ? audio.play() : audio.pause(); });
  const loop = async () => { if (window.renderFilmFrame && !audio.paused) await window.renderFilmFrame(audio.currentTime); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
