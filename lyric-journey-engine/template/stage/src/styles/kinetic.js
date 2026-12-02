/* KINETIC — Swiss-punk poster.
 * Grammar: one giant Anton word owns the frame and slams in on its syllable; hard flat
 * colour fields flip per line through a diagonal wipe; the line so far stacks as a
 * small solid receipt; a misregistered accent shadow kicks with the drums; a ticker
 * band and a counter frame the poster. No gradients, no blur: print, not glow. */
const PAL = [
  { bg: '#F2EDE4', ink: '#0E0E0E', acc: '#FF3B1F' },
  { bg: '#FF3B1F', ink: '#0E0E0E', acc: '#F2EDE4' },
  { bg: '#0E0E0E', ink: '#F2EDE4', acc: '#FFE500' },
  { bg: '#1F3BFF', ink: '#F2EDE4', acc: '#FFE500' },
  { bg: '#FFE500', ink: '#0E0E0E', acc: '#1F3BFF' },
];
const HERO = 'Anton', MONO = 'Space Mono';
export default {
  name: 'kinetic',
  fonts: ['400 100px Anton', '700 40px "Space Mono"', '400 40px "Space Mono"'],
  finish: { grain: 0.055, vignette: 0.1, contrast: 1.04 },
  setup(S) {
    S.pal = (i) => PAL[((i % PAL.length) + PAL.length) % PAL.length];
  },
  draw(S, t) {
    const { ctx, W, H, K, song } = S, m = S.min * 0.065;
    const li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li] || song.lines.at(-1);
    const pal = S.pal(li), prev = S.pal(li - 1);
    // background field with diagonal wipe on line change
    const wk = li > 0 ? K.inOutCubic((t - L.show) / 0.3) : 1;
    ctx.fillStyle = prev.bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.bg; ctx.beginPath();
    const span = W + H, e = wk * span * 1.05;
    ctx.moveTo(0, 0); ctx.lineTo(e, 0); ctx.lineTo(e - H, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    K.bed(S, t, { filter: 'grayscale(1) contrast(1.6)', alpha: 0.32, op: pal.ink === '#F2EDE4' ? 'screen' : 'multiply' }); // photo as a halftone-ish duotone field
    const kick = Math.min(1.2, S.kick(t)), bass = S.bass(t);
    // drum shake (seeded per frame, decays with the hit)
    const sx = K.noise(t * 31, 1) * kick * S.min * 0.007, sy = K.noise(t * 29, 2) * kick * S.min * 0.007;
    ctx.save(); ctx.translate(sx, sy);
    // accent disc: one per line, breathing with the bass
    const discX = [0.72, 0.28, 0.65, 0.35, 0.5][li % 5] * W, discY = (S.portrait ? [0.3, 0.36, 0.28, 0.34, 0.3] : [0.42, 0.5, 0.45, 0.5, 0.42])[li % 5] * H;
    const r = S.min * (0.2 + 0.05 * bass + 0.03 * kick) * K.outBack((t - L.show) / 0.4);
    ctx.fillStyle = pal.acc; ctx.beginPath(); ctx.arc(discX, discY, Math.max(0, r), 0, Math.PI * 2); ctx.fill();
    // heavy rules
    ctx.fillStyle = pal.ink;
    ctx.fillRect(m, m * 1.9, W - 2 * m, S.min * 0.006);
    ctx.fillRect(m, H - m * 1.9, W - 2 * m, S.min * 0.006);
    // ticker band: the whole line, scrolling
    const tb = S.min * 0.034; ctx.font = K.font(tb, MONO, 700); ctx.textBaseline = 'middle';
    const tick = (L.text.toUpperCase() + '   ///   ').repeat(6), tw = ctx.measureText((L.text.toUpperCase() + '   ///   ')).width;
    ctx.save(); ctx.beginPath(); ctx.rect(m, m * 0.7, W - 2 * m, m * 1.0); ctx.clip();
    ctx.fillStyle = pal.ink; ctx.fillText(tick, m - ((t * S.min * 0.12) % tw), m * 1.2); ctx.restore();
    // counter + timecode
    ctx.font = K.font(S.min * 0.03, MONO, 400); ctx.fillStyle = pal.ink; ctx.textAlign = 'left';
    ctx.fillText(`${String(li + 1).padStart(2, '0')} / ${String(song.lines.length).padStart(2, '0')}`, m, H - m * 1.25);
    ctx.textAlign = 'right'; ctx.fillText(`${(song.title || '').toUpperCase()}  ${K.mmss(t)}`, W - m, H - m * 1.25);
    ctx.textAlign = 'left';
    // the word on screen: the latest arrived (or arriving) word of this line
    const arriving = L.words.filter((w) => t >= w.start - 0.04 - 0.13);
    const w = arriving.at(-1);
    // receipt stack: words already sung in this line, small and solid, top-left
    const rs = S.min * (S.portrait ? 0.062 : 0.055);
    ctx.font = K.font(rs, HERO); ctx.textBaseline = 'alphabetic';
    let ry = m * 1.9 + rs * 1.25, rx = m;
    for (const p of arriving.slice(0, -1)) {
      const tx = p.text.toUpperCase(), pw = ctx.measureText(tx).width;
      if (rx + pw > W - m) { rx = m; ry += rs * 1.02; }
      ctx.fillStyle = pal.ink; ctx.globalAlpha = 0.9; ctx.fillText(tx, rx, ry); rx += pw + rs * 0.28;
    }
    ctx.globalAlpha = 1;
    if (w) {
      const k = S.arrive(w, t, 0.13), text = w.text.toUpperCase();
      const maxH = H * (S.portrait ? 0.3 : S.landscape ? 0.34 : 0.4), size = K.fit(ctx, text, HERO, 400, W - 2 * m, maxH / 0.74);
      const sc = 1 + 0.55 * (1 - K.outExpo(k)) - 0.035 * Math.sin(K.clamp((t - w.start) / 0.18) * Math.PI);
      ctx.font = K.font(size, HERO); const mt = ctx.measureText(text);
      const tw2 = mt.width, asc = mt.actualBoundingBoxAscent, desc = mt.actualBoundingBoxDescent;
      const align = [0, 1, 0.5, 1, 0][(w.i + li) % 5];       // left, right, centre — the word moves around the poster
      const baseY = (S.portrait ? [0.66, 0.6, 0.7, 0.62] : S.landscape ? [0.76, 0.72, 0.78, 0.74] : [0.68, 0.62, 0.7, 0.64])[(w.i + li * 2) % 4] * H;
      const x = m + (W - 2 * m - tw2) * align;
      ctx.save(); ctx.translate(x + tw2 / 2, baseY - asc / 2); ctx.scale(sc, sc); ctx.rotate((1 - k) * (w.i % 2 ? 0.05 : -0.05));
      const off = S.min * (0.011 + 0.01 * kick);
      ctx.globalAlpha = K.clamp(k * 2.5);
      ctx.fillStyle = pal.acc === pal.bg ? pal.ink : pal.acc; ctx.fillText(text, -tw2 / 2 + off, asc / 2 + off);
      ctx.fillStyle = pal.ink; ctx.fillText(text, -tw2 / 2, asc / 2);
      ctx.restore();
      // knock-out: where the word crosses the disc it prints in the paper colour
      if (r > 0 && pal.acc !== pal.bg) {
        ctx.save(); ctx.beginPath(); ctx.arc(discX, discY, r, 0, Math.PI * 2); ctx.clip();
        ctx.translate(x + tw2 / 2, baseY - asc / 2); ctx.scale(sc, sc); ctx.rotate((1 - k) * (w.i % 2 ? 0.05 : -0.05));
        ctx.globalAlpha = K.clamp(k * 2.5); ctx.fillStyle = pal.bg; ctx.fillText(text, -tw2 / 2, asc / 2);
        ctx.restore();
      }
      if (k >= 1) S.mark(w, x + sx, baseY - asc + sy, tw2, asc + desc, 1);
      else S.mark(w, x, baseY - asc, tw2, asc + desc, K.clamp(k * 2.5));
      // outline echo of the coming word, ghosted, so the eye knows where the line goes
      const nx = L.words[w.i + 1];
      if (nx && t < nx.start - 0.17) {
        const nt = nx.text.toUpperCase(); ctx.font = K.font(size * 0.42, HERO);
        ctx.lineWidth = Math.max(1.5, S.min * 0.0025); ctx.strokeStyle = pal.ink; ctx.globalAlpha = 0.35;
        ctx.textAlign = align > 0.6 ? 'left' : 'right';
        ctx.strokeText(nt, align > 0.6 ? m : W - m, baseY + desc + size * 0.42);
        ctx.textAlign = 'left'; ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  },
};
