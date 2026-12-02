/* PAPER — tactile cut-paper diorama (canvas only; no Remotion).
 * Grammar: everything is a piece of paper with tooth, a deckled edge and a real drop
 * shadow. Four layers of torn hills drift at parallax speeds under a cut-paper sun and
 * clouds; each sung word is a cream slip that unfolds down from a hinge (shaded while
 * it turns), the hero word on a terracotta slip. Lines change behind a torn cover sheet
 * that sweeps across. Palette: cream, sage, ochre, terracotta, deep teal. */
const SERIF = 'Fraunces';
const SKY = '#f1e6d0', SLIP = '#fbf5e8', INK = '#2b2118', HERO = '#c4562f';
const HILLS = ['#d9b56f', '#9fae8a', '#5f8a7e', '#24494d'];
function tornShape(K, w, h, top, seed, amp) { // hill silhouette: a torn top edge over a band
  const r = K.rng(seed), pts = [];
  for (let x = 0; x <= w; x += 8) {
    const y = top + Math.sin(x / w * Math.PI * 2 * (1 + seed % 3) + seed) * h * 0.18 + Math.sin(x / w * Math.PI * 6 + seed * 2) * h * 0.06 + (r() - 0.5) * amp;
    pts.push([x, y]);
  }
  return pts;
}
function cutout(K, w, h, color, path, seed, shadow) { // paper piece with tooth and baked shadow
  const c = K.canvas(w, h), g = c.getContext('2d');
  g.save(); g.shadowColor = 'rgba(40,25,10,0.35)'; g.shadowBlur = shadow; g.shadowOffsetY = shadow * 0.35;
  g.fillStyle = color; path(g); g.fill(); g.restore();
  g.save(); path(g); g.clip(); g.globalCompositeOperation = 'multiply'; g.drawImage(K.paper(w, h, '#ffffff', seed, 0.1), 0, 0);
  // a pale cut-edge highlight
  g.globalCompositeOperation = 'source-over'; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; path(g); g.stroke(); g.restore();
  return c;
}
export default {
  name: 'paper',
  fonts: ['600 60px Fraunces', 'italic 400 60px Fraunces'],
  finish: { grain: 0.04, vignette: 0.3, contrast: 1.02, sat: 1.0 },
  setup(S) {
    const { K, W, H } = S;
    S.sky = K.paper(W, H, SKY, 11, 0.06);
    const hw = Math.round(W * 1.8);
    S.hills = HILLS.map((col, i) => {
      const top = H * (0.05 + i * 0.05), hh = H * (S.landscape ? 0.4 - i * 0.05 : 0.33 - i * 0.035);
      const pts = tornShape(K, hw, hh, top, 5 + i * 7, 6);
      const h2 = Math.round(hh + top + 40);
      const path = (g) => { g.beginPath(); g.moveTo(0, h2); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(hw, h2); g.closePath(); };
      const c = cutout(K, hw, h2, col, path, 30 + i, 18 + i * 4);
      if (i === 2) { // a row of cut-paper pines along the ridge, baked into the layer
        const g = c.getContext('2d'), r = K.rng(8);
        for (let n = 0; n < 9; n++) {
          const p = pts[Math.floor(r() * pts.length)], th = S.min * (0.06 + r() * 0.05), tw = th * 0.42;
          g.save(); g.shadowColor = 'rgba(40,25,10,0.35)'; g.shadowBlur = 10; g.shadowOffsetY = 4; g.fillStyle = '#3d6b60';
          g.beginPath(); g.moveTo(p[0], p[1] - th); g.lineTo(p[0] + tw, p[1] + 6); g.lineTo(p[0] - tw, p[1] + 6); g.closePath(); g.fill(); g.restore();
        }
      }
      return { c, y: H - h2 + H * 0.02 * i + 20, speed: 6 + i * 14 };
    });
    const sr = S.min * 0.16;
    S.sun = cutout(K, sr * 2.6, sr * 2.6, '#e98a4f', (g) => { g.beginPath(); for (let a = 0; a < 6.3; a += 0.05) { const rr = sr * (1 + 0.012 * Math.sin(a * 23)); g.lineTo(sr * 1.3 + Math.cos(a) * rr, sr * 1.3 + Math.sin(a) * rr); } g.closePath(); }, 3, 22);
    S.clouds = [0, 1, 2].map((i) => {
      const cw = S.min * (0.34 + 0.08 * i), ch = cw * 0.42;
      return { c: cutout(K, cw * 1.2, ch * 1.6, '#fffaf0', (g) => { g.beginPath(); g.arc(cw * 0.35, ch * 0.95, ch * 0.42, Math.PI, 0); g.arc(cw * 0.6, ch * 0.8, ch * 0.55, Math.PI, 0); g.arc(cw * 0.85, ch * 1.0, ch * 0.35, Math.PI, 0); g.lineTo(cw * 1.1, ch * 1.2); g.lineTo(cw * 0.1, ch * 1.2); g.closePath(); }, 50 + i, 14), y: H * (0.1 + 0.11 * i), speed: 10 + 7 * i, x0: i * 0.37 };
    });
    S.sheet = cutout(K, W * 0.75, H * 1.1, '#e7d6b4', (g) => { const a = K.tornEdge(W * 0.06, 0, W * 0.06, H * 1.1, W * 0.011, 9, 6), b = K.tornEdge(W * 0.69, H * 1.1, W * 0.69, 0, W * 0.011, 4, 6); g.beginPath(); [...a, ...b].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }, 77, 26);
  },
  slip(S, it, x, y, fs, k, hero) { // unfolding slip, hinged at its top edge
    const { ctx, K } = S, padX = fs * 0.28, padY = fs * 0.2, w = it.width + padX * 2, h = fs * 1.02 + padY * 2;
    const rot = (K.hash(it.w.lineId * 7 + it.w.i) - 0.5) * 0.06, fold = K.outBack(k, 1.2);
    ctx.save(); ctx.translate(x - padX, y - fs * 0.86 - padY); ctx.rotate(rot); ctx.scale(1, Math.max(0.02, fold));
    ctx.shadowColor = 'rgba(40,25,10,0.35)'; ctx.shadowBlur = fs * 0.25 * k; ctx.shadowOffsetY = fs * 0.12 * k;
    ctx.fillStyle = hero ? HERO : SLIP; ctx.fillRect(0, 0, w, h); ctx.shadowColor = 'transparent';
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(S.tooth, 0, 0, w, h, 0, 0, w, h); ctx.globalCompositeOperation = 'source-over';
    if (k < 1) { ctx.fillStyle = `rgba(60,40,20,${0.45 * (1 - k)})`; ctx.fillRect(0, 0, w, h); } // turning away from the light
    ctx.fillStyle = hero ? SLIP : INK; ctx.font = K.font(fs, SERIF, 600); ctx.fillText(it.text, padX, padY + fs * 0.86);
    ctx.restore();
  },
  draw(S, t) {
    const { W, H, K, song } = S, ctx = S.ctx, bass = S.bass(t);
    if (!S.tooth) S.tooth = K.paper(Math.round(W), Math.round(S.min * 0.3), '#ffffff', 21, 0.12);
    ctx.drawImage(S.sky, 0, 0);
    K.bed(S, t, { filter: 'sepia(0.5) contrast(0.9) brightness(1.1)', alpha: 0.25, op: 'multiply' }); // a printed photo pasted on the sky sheet
    const sr = S.sun.width; ctx.drawImage(S.sun, W * 0.62 - sr / 2, H * (S.landscape ? 0.5 : 0.52) - sr / 2 - t * S.min * 0.004);
    for (const c of S.clouds) { const span = W + c.c.width, x = ((c.x0 * span + t * c.speed) % span) - c.c.width; ctx.drawImage(c.c, x, c.y); }
    S.hills.forEach((h, i) => { const x = -((t * h.speed) % (h.c.width - W)); ctx.drawImage(h.c, x, h.y - bass * (i + 1) * 3); });
    // lyric slips in the sky
    const L = S.lineAt(t) || song.lines.at(-1), m = S.min * 0.07;
    const fs = S.min * (S.landscape ? 0.08 : 0.1), lh = fs * 1.6;
    const rows = K.wrap(ctx, L.words, fs, SERIF, 600, W - 2.6 * m);
    const top = H * (S.portrait ? 0.27 : S.landscape ? 0.24 : 0.22) - (rows.length - 1) * lh * 0.3;
    rows.forEach((row, ri) => {
      const y = top + ri * lh, x0 = (W - row.width - (row.words.length - 1) * fs * 0.25) / 2;
      row.words.forEach((it, wi) => {
        const k = S.arrive(it.w, t, 0.22); if (k <= 0) return;
        const x = x0 + it.x + wi * fs * 0.25, hero = it.w.hero;
        this.slip(S, it, x, y, fs, k, hero);
        S.mark(it.w, x, y - fs * 0.86, it.width, fs * 1.0, k >= 1 ? 1 : k);
      });
    });
    // torn cover sheet sweeps across at each line change
    const li = song.lines.indexOf(L), nx = song.lines[li + 1];
    for (const N of [L, nx]) {
      if (!N || song.lines.indexOf(N) === 0) continue;
      const w1 = Math.min(N.show + 0.2, N.words[0].start - 0.12), k = (t - (w1 - 0.5)) / 0.5;
      if (k <= 0 || k >= 1) continue;
      const sw = S.sheet.width, x = K.lerp(-sw, W, K.inOutCubic(k));
      ctx.drawImage(S.sheet, x, -H * 0.05, sw, H * 1.1);
    }
  },
};
