/* DREAMY — soft-focus film.
 * Grammar: a pastel sky that slowly changes key per line, out-of-focus bokeh drifting
 * up through it, warm light leaks that bloom on the kicks, dust in the light. Words
 * resolve from blur into sharp Cormorant italic, rising gently; the hero word is set
 * larger in rose. Lines dissolve upward. Low contrast, lifted blacks, halation. */
const SKIES = [
  ['#f4ad9a', '#d79cc9', '#8fa9e0'], ['#c6a3e6', '#eaa3bd', '#f6cf9a'],
  ['#9cc4e8', '#b9a6e3', '#f0a7a0'], ['#f3cf8f', '#ee9fb0', '#a99be0'],
];
const INK = '#2a1533', ROSE = '#8e1f4f';
const mix = (a, b, k) => { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k)); return `rgb(${c.join(',')})`; };
export default {
  name: 'dreamy',
  fonts: ['italic 500 100px "Cormorant Garamond"', 'italic 600 100px "Cormorant Garamond"'],
  finish: { grain: 0.04, vignette: 0.2, contrast: 0.94, lift: [0.035, 0.025, 0.045], sat: 1.04 },
  setup(S) {
    const { K } = S, r = K.rng(77);
    // one bokeh disc sprite: soft body, brighter rim
    const d = 256, c = K.canvas(d, d), g = c.getContext('2d');
    const rg = g.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, d / 2);
    rg.addColorStop(0, 'rgba(255,255,255,0.35)'); rg.addColorStop(0.78, 'rgba(255,255,255,0.5)'); rg.addColorStop(0.9, 'rgba(255,255,255,0.85)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(d / 2, d / 2, d / 2, 0, Math.PI * 2); g.fill();
    S.disc = c;
    const tints = ['#ffffff', '#ffe2cf', '#f2dcff', '#d8ecff', '#fff3c4'];
    S.bokeh = Array.from({ length: 46 }, (_, i) => ({ x: r(), y: r(), z: 0.25 + r() * 0.75, tint: tints[i % tints.length], ph: r() * 6.28, a: 0.1 + r() * 0.22 }));
    S.dust = Array.from({ length: 90 }, () => ({ x: r(), y: r(), s: 0.5 + r() * 1.5, ph: r() * 6.28 }));
    S.tinted = new Map();
    S.lay = new Map();
    S.wordBuf = K.canvas(S.W, S.min * 0.5);
  },
  tint(S, col) {
    let c = S.tinted.get(col); if (c) return c;
    c = S.K.canvas(256, 256); const g = c.getContext('2d'); g.drawImage(S.disc, 0, 0);
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = col; g.globalAlpha = 0.65; g.fillRect(0, 0, 256, 256);
    S.tinted.set(col, c); return c;
  },
  draw(S, t) {
    const { ctx, W, H, K, song } = S, m = S.min * 0.09;
    const li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li] || song.lines.at(-1);
    const a = SKIES[(li + SKIES.length - 1) % SKIES.length], b = SKIES[li % SKIES.length];
    const k = li ? K.inOutCubic((t - L.show) / 1.2) : 1;
    const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, mix(a[0], b[0], k)); g.addColorStop(0.55, mix(a[1], b[1], k)); g.addColorStop(1, mix(a[2], b[2], k));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    K.bed(S, t, { filter: 'blur(6px) saturate(0.8) brightness(1.2)', alpha: 0.45, op: 'soft-light' }); // footage melted into the sky
    const bass = S.bass(t), kick = Math.min(1, S.kick(t));
    // bokeh, far to near
    ctx.globalCompositeOperation = 'screen';
    for (const p of S.bokeh) {
      const size = S.min * (0.05 + 0.22 * p.z) * (1 + 0.06 * bass);
      const x = ((p.x + Math.sin(t * 0.13 + p.ph) * 0.04 * p.z) % 1) * W;
      const y = ((((p.y - t * 0.012 * (0.3 + p.z)) % 1) + 1) % 1) * (H + size * 2) - size;
      ctx.globalAlpha = p.a * (0.75 + 0.25 * Math.sin(t * 0.7 + p.ph));
      ctx.drawImage(this.tint(S, p.tint), x - size / 2, y - size / 2, size, size);
    }
    // light leak: warm blob from the edge, blooming on the kicks
    const lx = W * (0.85 - 0.7 * ((li % 2) ? 1 : 0)) + Math.sin(t * 0.3) * W * 0.1, ly = H * (0.15 + 0.1 * Math.sin(t * 0.21));
    const lr = S.max * (0.32 + 0.1 * kick);
    const leak = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
    leak.addColorStop(0, `rgba(255,170,110,${0.28 + 0.2 * kick})`); leak.addColorStop(0.5, 'rgba(255,110,140,0.08)'); leak.addColorStop(1, 'rgba(255,120,150,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = leak; ctx.fillRect(0, 0, W, H);
    // dust in the light
    ctx.fillStyle = '#fff';
    for (const d of S.dust) { const x = ((d.x + Math.sin(t * 0.4 + d.ph) * 0.01) % 1) * W, y = (((d.y - t * 0.006) % 1) + 1) % 1 * H; ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 2 + d.ph); ctx.fillRect(x, y, d.s * S.min * 0.0016, d.s * S.min * 0.0016); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // the line: a quiet italic block; the hero word blooms large beneath it in its own halo
    const CG = '"Cormorant Garamond"', out = S.outro(L, t, 0.5);
    let lay = S.lay.get(L.id);
    if (!lay) { lay = K.fitWrap(ctx, L.words, CG, 500, W - 2 * m, H * (S.portrait ? 0.2 : 0.26), { maxPx: S.min * 0.1, minPx: S.min * 0.078, lead: 1.1, style: 'italic', maxRows: 4 }); S.lay.set(L.id, lay); }
    const size = lay.size, lead = size * 1.1, top = H * (S.portrait ? 0.3 : S.landscape ? 0.16 : 0.2) - (lay.rows.length * lead) / 2;
    // the big word is whichever word is arriving or being sung; it blooms, then yields to the next
    let heroW = null; for (const w of L.words) if (S.arrive(w, t, 0.3) > 0) heroW = w;
    const hk = heroW ? K.outCubic(S.arrive(heroW, t, 0.3)) : 0;
    const word = (it, x, y, fs, weight, color, e) => {
      const blur = (1 - e) * fs * 0.12 + out * fs * 0.15, alpha = e * (1 - out);
      ctx.font = K.font(fs, CG, weight, 'italic'); ctx.filter = blur > 0.4 ? `blur(${blur.toFixed(1)}px)` : 'none';
      ctx.globalAlpha = alpha; ctx.shadowColor = 'rgba(255,240,235,0.8)'; ctx.shadowBlur = fs * 0.3; ctx.fillStyle = color;
      const yy = y + (1 - e) * fs * 0.18; ctx.fillText(it.text, x, yy);
      ctx.shadowColor = 'transparent'; ctx.filter = 'none';
      const mt = ctx.measureText(it.text);
      S.mark(it.w, x, yy - mt.actualBoundingBoxAscent, mt.width, mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent, blur > fs * 0.03 ? Math.min(alpha, 0.5) : alpha);
    };
    lay.rows.forEach((row, ri) => {
      const y = top + (ri + 0.78) * lead - out * S.min * 0.05, x0 = (W - row.width) / 2;
      for (const it of row.words) { const kk = S.arrive(it.w, t, 0.32); if (kk > 0) word(it, x0 + it.x, y, size, it.w.hero ? 600 : 500, it.w.hero ? ROSE : INK, K.outCubic(kk)); }
    });
    if (heroW && hk > 0) {
      const hy = H * (S.portrait ? 0.6 : S.landscape ? 0.62 : 0.62), hr = S.min * (0.42 + 0.04 * bass) * (0.6 + 0.4 * hk);
      const orb = ctx.createRadialGradient(W / 2, hy, 0, W / 2, hy, hr);
      orb.addColorStop(0, `rgba(255,248,240,${0.55 * hk * (1 - out)})`); orb.addColorStop(0.6, `rgba(255,220,225,${0.18 * hk * (1 - out)})`); orb.addColorStop(1, 'rgba(255,220,230,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = orb; ctx.fillRect(0, 0, W, H);
      const fsH = K.fit(ctx, heroW.text, CG, 600, W - 2.2 * m, S.min * Math.min(S.landscape ? 0.3 : 0.42, 0.1 + 0.05 * heroW.text.length), 'italic');
      ctx.font = K.font(fsH, CG, 600, 'italic'); const tw = ctx.measureText(heroW.text).width;
      word({ text: heroW.text, w: heroW }, (W - tw) / 2, hy + fsH * 0.25, fsH, 600, heroW.hero ? ROSE : INK, hk);
    }
    ctx.globalAlpha = 1;
    K.glow(ctx, S.paint, 0.3, 40, 0.125, 'screen');
  },
};
