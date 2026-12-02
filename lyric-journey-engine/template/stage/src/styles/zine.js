/* ZINE — xerox cut-and-paste.
 * Grammar: the lyric is a ransom note. Every word is cut out of a different printed
 * source (typewriter, poster condensed, serif italic, slab black, marker) on its own
 * paper chip, slapped down crooked as it is sung. Torn scraps, halftone and tape sit
 * on photocopied paper; the hero word gets a red marker scribble; each new line is a
 * jump-cut with a frame jolt. Hard contrast, toner speckle, slight misregistration. */
const SOURCES = [
  { f: '"Special Elite"', w: 400, s: 1.0, up: false },
  { f: 'Anton', w: 400, s: 1.15, up: true },
  { f: '"Playfair Display"', w: 700, s: 1.0, up: false, st: 'italic' },
  { f: '"Archivo Black"', w: 400, s: 0.92, up: true },
  { f: '"Permanent Marker"', w: 400, s: 0.95, up: false },
];
const CHIPS = [
  { bg: '#f7f4ea', ink: '#111' }, { bg: '#111', ink: '#f2efe6' }, { bg: '#f1d34a', ink: '#111' },
  { bg: '#e33b2e', ink: '#fff7ee' }, { bg: '#d9d4c6', ink: '#111' }, { bg: '#f7f4ea', ink: '#c42a1e' },
];
export default {
  name: 'zine',
  fonts: ['400 100px "Special Elite"', '400 100px Anton', 'italic 700 100px "Playfair Display"', '400 100px "Archivo Black"', '400 100px "Permanent Marker"'],
  finish: (S, t) => ({ grain: 0.11, vignette: 0.22, chroma: 1.6, contrast: 1.22, sat: 0.92 }),
  setup(S) {
    const { W, H, K } = S;
    S.plates = [0, 1].map((p) => {
      const c = K.paper(W, H, p ? '#e6e2d6' : '#ebe8df', 5 + p, 0.14), g = c.getContext('2d'), r = K.rng(40 + p);
      // photocopy streaks and toner speckle
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; g.fillRect(r() * W, 0, 1 + r() * 3, H); }
      for (let i = 0; i < (W * H) / 1600; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.6})`; const s = r() * 2.6; g.fillRect(r() * W, r() * H, s, s); }
      // torn scraps: newsprint with fake text, a black block, a red block
      const scrap = (x, y, w, h, rot, fill, lines) => {
        g.save(); g.translate(x, y); g.rotate(rot);
        const pts = [...K.tornEdge(-w / 2, -h / 2, w / 2, -h / 2, S.min * 0.006, r() * 1e5), ...K.tornEdge(w / 2, h / 2, -w / 2, h / 2, S.min * 0.006, r() * 1e5)];
        g.shadowColor = 'rgba(0,0,0,0.25)'; g.shadowBlur = S.min * 0.01; g.shadowOffsetY = S.min * 0.004;
        g.fillStyle = fill; g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fill(); g.shadowColor = 'transparent';
        if (lines) { g.fillStyle = 'rgba(0,0,0,0.38)'; for (let yy = -h / 2 + h * 0.08; yy < h / 2 - h * 0.08; yy += S.min * 0.016) g.fillRect(-w / 2 + w * 0.07, yy, w * (0.6 + r() * 0.26), S.min * 0.005); }
        g.restore();
      };
      scrap(W * (0.2 + 0.6 * r()), H * 0.12, S.min * 0.55, S.min * 0.3, (r() - 0.5) * 0.3, '#d8d2c2', true);
      scrap(W * (0.75 - 0.5 * p), H * 0.86, S.min * 0.5, S.min * 0.2, (r() - 0.5) * 0.4, p ? '#1a1a1a' : '#c9362a', false);
      scrap(W * (0.15 + 0.7 * p), H * (S.portrait ? 0.72 : 0.6), S.min * 0.3, S.min * 0.42, (r() - 0.5) * 0.5, '#cfc8b6', true);
      // halftone disc
      const hx = W * (0.78 - 0.55 * p), hy = H * (S.portrait ? 0.24 : 0.3), hr = S.min * 0.2;
      g.fillStyle = 'rgba(15,15,15,0.85)';
      for (let y = -hr; y < hr; y += S.min * 0.014) for (let x = -hr; x < hr; x += S.min * 0.014) {
        const d = Math.hypot(x, y) / hr; if (d > 1) continue;
        g.beginPath(); g.arc(hx + x, hy + y, S.min * 0.0068 * (1 - d * 0.85), 0, Math.PI * 2); g.fill();
      }
      // vignette of the copier lid
      const v = g.createRadialGradient(W / 2, H / 2, S.min * 0.3, W / 2, H / 2, S.max * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = v; g.fillRect(0, 0, W, H);
      return c;
    });
    S.lay = new Map();
  },
  layout(S, L) {
    const { ctx, W, H, K } = S, m = S.min * 0.09;
    const maxW = W - 2 * m, maxH = H * (S.portrait ? 0.5 : 0.62);
    const pick = (w) => ({ src: SOURCES[Math.floor(K.hash(L.li * 7 + w.i * 3.1) * SOURCES.length)], chip: CHIPS[Math.floor(K.hash(L.li * 11 + w.i * 5.7 + 2) * CHIPS.length)] });
    for (let s = S.min * 0.15; s > S.min * 0.04; s *= 0.94) {
      const rows = []; let row = [], rw = 0; const gap = s * 0.22, pad = s * 0.18;
      for (const w of L.words) {
        const { src, chip } = pick(w), txt = src.up ? w.text.toUpperCase() : w.text, fs = s * src.s;
        ctx.font = K.font(fs, src.f, src.w, src.st || 'normal'); const mt = ctx.measureText(txt);
        const cw = mt.width + 2 * pad;
        if (row.length && rw + gap + cw > maxW) { rows.push({ items: row, w: rw }); row = []; rw = 0; }
        row.push({ w, txt, src, chip, fs, cw, pad, asc: mt.actualBoundingBoxAscent, desc: mt.actualBoundingBoxDescent, x: row.length ? rw + gap : 0 });
        rw = row.length > 1 ? rw + gap + cw : cw;
      }
      if (row.length) rows.push({ items: row, w: rw });
      const rowH = s * 1.45;
      if (rows.length * rowH <= maxH && rows.every((r) => r.w <= maxW)) return { s, rows, rowH };
    }
    return null;
  },
  draw(S, t) {
    const { ctx, W, H, K, song } = S;
    const li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li] || song.lines.at(-1);
    // jump-cut jolt for 3 frames at a line change, plus gate weave
    const since = t - L.show, jolt = li > 0 && since < 0.1 ? S.min * 0.018 * (1 - since / 0.1) : 0;
    const wx = K.noise(t * 6, 3) * S.min * 0.0015 + jolt * (li % 2 ? 1 : -1), wy = K.noise(t * 6, 4) * S.min * 0.0015 - jolt * 0.6;
    ctx.save(); ctx.translate(wx, wy);
    ctx.drawImage(S.plates[li % 2], -4, -4, W + 8, H + 8);
    K.bed(S, t, { filter: 'grayscale(1) contrast(2.4) brightness(1.1)', alpha: 0.6, op: 'multiply' }); // photocopied photo
    let lay = S.lay.get(L.id); if (!lay) { lay = this.layout(S, L); S.lay.set(L.id, lay); }
    const total = lay.rows.length * lay.rowH, top = H * (S.portrait ? 0.46 : 0.5) - total / 2;
    lay.rows.forEach((row, ri) => {
      const x0 = (W - row.w) / 2 + (K.hash(L.li * 3 + ri) - 0.5) * S.min * 0.05;
      const cy = top + ri * lay.rowH + lay.rowH / 2;
      for (const it of row.items) {
        const k = S.arrive(it.w, t, 0.12); if (k <= 0) continue;
        const rot = (K.hash(L.li * 13 + it.w.i * 1.7) - 0.5) * 0.16, sc = 1 + 0.28 * (1 - K.outCubic(k));
        const ch = (it.asc + it.desc) + it.pad * 1.3, cx = x0 + it.x + it.cw / 2;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(sc, sc);
        ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = S.min * 0.006 * (1 + 3 * (1 - k)); ctx.shadowOffsetX = S.min * 0.004; ctx.shadowOffsetY = S.min * 0.006 * (1 + 4 * (1 - k));
        ctx.fillStyle = it.chip.bg; ctx.beginPath();
        const pts = [...K.tornEdge(-it.cw / 2, -ch / 2, it.cw / 2, -ch / 2, S.min * 0.003, it.w.i + L.li * 50, 7), ...K.tornEdge(it.cw / 2, ch / 2, -it.cw / 2, ch / 2, S.min * 0.003, it.w.i + L.li * 50 + 9, 7)];
        pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.font = K.font(it.fs, it.src.f, it.src.w, it.src.st || 'normal'); ctx.fillStyle = it.chip.ink; ctx.textBaseline = 'alphabetic';
        ctx.globalAlpha = K.clamp(k * 3);
        ctx.fillText(it.txt, -it.cw / 2 + it.pad, (it.asc - it.desc) / 2);
        if (it.w === L.words[0] || it.w === L.words.at(-1)) { ctx.fillStyle = 'rgba(235,228,190,0.55)'; ctx.fillRect(-it.cw * 0.18, -ch / 2 - S.min * 0.016, it.cw * 0.36, S.min * 0.032); }
        ctx.restore();
        S.mark(it.w, cx - it.cw / 2 + it.pad + wx, cy - it.asc + (it.asc - it.desc) / 2 + wy, it.cw - 2 * it.pad, it.asc + it.desc, K.clamp(k * 3));
        // red marker scribble round the hero word
        if (it.w.hero && k >= 1) {
          const p = K.outCubic((t - it.w.start) / 0.35); if (p > 0) {
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot * 0.5); ctx.strokeStyle = 'rgba(214,32,24,0.9)'; ctx.lineWidth = S.min * 0.007; ctx.lineCap = 'round';
            ctx.beginPath(); const rx = it.cw * 0.62, ry = ch * 0.85;
            for (let a = 0; a <= p * Math.PI * 2.15; a += 0.08) { const j = 1 + 0.05 * Math.sin(a * 3 + L.li); const px = Math.cos(a - 2) * rx * j, py = Math.sin(a - 2) * ry * j; a ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
            ctx.stroke(); ctx.restore();
          }
        }
      }
    });
    ctx.restore();
  },
};
