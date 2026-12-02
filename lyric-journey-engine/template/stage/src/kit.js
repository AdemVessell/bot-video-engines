/* Small shared helpers. Styles own their look; this file only does maths, text
 * measuring and a few procedural textures that several styles reuse. */
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
export const outCubic = (k) => 1 - Math.pow(1 - clamp(k), 3);
export const outQuint = (k) => 1 - Math.pow(1 - clamp(k), 5);
export const outExpo = (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(k)));
export const inOutCubic = (k) => { k = clamp(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
export const outBack = (k, s = 1.7) => { k = clamp(k) - 1; return 1 + k * k * ((s + 1) * k + s); };

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// smooth 1D value noise in [-1, 1]
export function noise(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
}

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

export const font = (size, family, weight = 400, style = 'normal') => `${style} ${weight} ${Math.round(size)}px ${family}`;
// largest size (<= maxPx) at which text fits maxW
export function fit(ctx, text, family, weight, maxW, maxPx, style = 'normal', minPx = 10) {
  ctx.font = font(100, family, weight, style);
  const w = ctx.measureText(text).width || 1;
  return Math.max(minPx, Math.min(maxPx, (100 * maxW) / w));
}
export function measure(ctx, text, size, family, weight = 400, style = 'normal') {
  ctx.font = font(size, family, weight, style);
  return ctx.measureText(text).width;
}
// greedy wrap of a line's words at one size; returns rows [{ words:[{w, x, width}], width }]
export function wrap(ctx, words, size, family, weight, maxW, style = 'normal', upper = false) {
  ctx.font = font(size, family, weight, style);
  const space = ctx.measureText(' ').width;
  const rows = []; let row = { words: [], width: 0 };
  for (const w of words) {
    const text = upper ? w.text.toUpperCase() : w.text;
    const width = ctx.measureText(text).width;
    const next = row.words.length ? row.width + space + width : width;
    if (row.words.length && next > maxW) { rows.push(row); row = { words: [], width: 0 }; }
    row.words.push({ w, text, x: row.words.length ? row.width + space : 0, width });
    row.width = row.words.length > 1 ? row.width + space + width : width;
  }
  if (row.words.length) rows.push(row);
  return rows;
}
// largest size whose wrap fits a box (maxRows rows)
export function fitWrap(ctx, words, family, weight, maxW, maxH, { maxPx = 400, minPx = 24, lead = 1.05, style = 'normal', upper = false, maxRows = 4 } = {}) {
  for (let s = maxPx; s >= minPx; s *= 0.94) {
    const rows = wrap(ctx, words, s, family, weight, maxW, style, upper);
    if (rows.length <= maxRows && rows.length * s * lead <= maxH && rows.every((r) => r.width <= maxW)) return { size: s, rows };
  }
  return { size: minPx, rows: wrap(ctx, words, minPx, family, weight, maxW, style, upper) };
}

// draw an image/video cover-cropped into a rect (crop 3:4 → 4:5 etc. by centre + focus)
export function cover(ctx, src, x, y, w, h, { fx = 0.5, fy = 0.5, zoom = 1 } = {}) {
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
  if (!sw || !sh) return;
  const s = Math.max(w / sw, h / sh) * zoom, cw = w / s, ch = h / s;
  const cx = clamp(fx * sw - cw / 2, 0, sw - cw), cy = clamp(fy * sh - ch / 2, 0, sh - ch);
  ctx.drawImage(src, cx, cy, cw, ch, x, y, w, h);
}

// soft glow: downsample, blur, add back (cheap bloom on a software canvas)
const glowBufs = new Map();
export function glow(ctx, src, strength = 0.6, radius = 18, scale = 0.25, op = 'lighter') {
  const key = `${src.width}x${src.height}@${scale}`;
  let b = glowBufs.get(key);
  if (!b) { b = canvas(src.width * scale, src.height * scale); glowBufs.set(key, b); }
  const g = b.getContext('2d');
  g.globalCompositeOperation = 'copy'; g.filter = `blur(${Math.max(1, radius * scale)}px)`;
  g.drawImage(src, 0, 0, b.width, b.height); g.filter = 'none'; g.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = op; ctx.globalAlpha = strength;
  ctx.drawImage(b, 0, 0, src.width, src.height); ctx.restore();
}

// paper with fibres and tooth, tinted; built once per style
export function paper(w, h, base = '#efe9dc', seed = 7, tooth = 0.07) {
  const c = canvas(w, h), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 255 * tooth; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  g.globalAlpha = 0.05; g.strokeStyle = '#6b5a40'; g.lineWidth = 1;
  for (let i = 0; i < (w * h) / 900; i++) { const x = r() * w, y = r() * h, a = r() * Math.PI, l = 4 + r() * 18; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  g.globalAlpha = 1;
  return c;
}

// a torn / deckled edge polygon along a straight side, for paper and zine
export function tornEdge(x0, y0, x1, y1, amp, seed, step = 9) {
  const r = rng(seed), pts = [], n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
  const nx = -(y1 - y0), ny = x1 - x0, nl = Math.hypot(nx, ny) || 1;
  for (let i = 0; i <= n; i++) { const k = i / n, o = (r() - 0.5) * 2 * amp; pts.push([lerp(x0, x1, k) + (nx / nl) * o, lerp(y0, y1, k) + (ny / nl) * o]); }
  return pts;
}

export function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
export function hex(c, a = 1) {
  const n = parseInt(c.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
export const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;

// Imagine/user "bed" clips and stills under a style's own grade: cover-cropped to the
// frame, faded by the asset window, drawn with a canvas filter and blend op.
export function bed(S, t, { filter = 'none', alpha = 1, op = 'source-over', role = 'bed' } = {}) {
  if (!S.assetsAt) return false;
  const list = S.assetsAt(t, role); if (!list.length) return false;
  const ctx = S.ctx; ctx.save(); ctx.globalCompositeOperation = op; ctx.filter = filter;
  for (const x of list) { ctx.globalAlpha = alpha * x.alpha; cover(ctx, x.el, 0, 0, S.W, S.H, { fx: x.a.fx, fy: x.a.fy }); }
  ctx.restore(); return true;
}
