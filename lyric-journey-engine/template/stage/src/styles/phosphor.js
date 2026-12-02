/* PHOSPHOR — 80s green-phosphor terminal (from the retro-ascii film recipe).
 * Grammar: one palette (green #33FF66, amber #FFB00D for lock-ons, white-hot cores,
 * black). A living ASCII field breathes with the bass; a wireframe globe turns and
 * kicks; the lyric types out big on a black knockout, and the hero word gets amber
 * lock-on brackets. Finish: 4 px scanlines, halation, barrel k=0.075, grain, rolling
 * hum bar, analogue tear on line cuts. No hard cuts; flicker stays under 3 Hz. */
const GREEN = '#33FF66', AMBER = '#FFB00D', HOT = '#F2FFF0';
const RAMP = ' .:-=+*#%@';
export default {
  name: 'phosphor',
  fonts: ['400 100px VT323'],
  finishAt(S, t) {
    const L = S.lineAt(t), since = L ? t - L.show : 9;
    const tear = L && L.li > 0 && since < 0.16 ? 0.05 * (1 - since / 0.16) : 0;
    return { barrel: 0.075, scan: 3, scanAmt: 0.38, grain: 0.035, hum: 0.09, vignette: 0.45, tear, tearY: 0.62, gain: [0.92, 1.04, 0.95], contrast: 1.05 };
  },
  setup(S) {
    const { K } = S;
    S.cs = Math.round(S.min * 0.024); S.cwid = Math.round(S.cs * 0.5);
    S.cols = Math.ceil(S.W / S.cwid); S.rows = Math.ceil(S.H / S.cs);
    // glyph atlas for the ASCII field
    S.atlas = K.canvas(S.cwid * RAMP.length, S.cs); const g = S.atlas.getContext('2d');
    g.font = K.font(S.cs, 'VT323'); g.fillStyle = GREEN; g.textBaseline = 'top';
    [...RAMP].forEach((c, i) => g.fillText(c, i * S.cwid, 0));
    S.globe = []; // lat/long rings as 3D polylines
    for (let la = -75; la <= 75; la += 15) { const p = []; for (let lo = 0; lo <= 360; lo += 6) p.push([la, lo]); S.globe.push(p); }
    for (let lo = 0; lo < 360; lo += 20) { const p = []; for (let la = -90; la <= 90; la += 6) p.push([la, lo]); S.globe.push(p); }
    S.layer = K.canvas(S.W, S.H);
  },
  draw(S, t) {
    const { W, H, K, song } = S, ctx = S.ctx;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    K.bed(S, t, { filter: 'grayscale(1) sepia(1) hue-rotate(75deg) saturate(3) brightness(0.6) contrast(1.4)', alpha: 0.35, op: 'lighter' }); // footage on the green tube
    const L = S.lineAt(t) || song.lines.at(-1), bass = S.bass(t), kick = Math.min(1, S.kick(t));
    // ASCII field: a slow plasma lifted by the bass; dim, it is the far layer
    ctx.globalAlpha = 0.42;
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      const x = c / S.cols, y = r / S.rows;
      let v = Math.sin(x * 9 + t * 0.9) + Math.sin(y * 7 - t * 0.6) + Math.sin((x + y) * 6 + t * 0.4) + Math.sin(Math.hypot(x - 0.5, y - 0.35) * 18 - t * 2.2) * (0.4 + bass);
      v = (v + 3.4) / 6.8; v = v * v * (0.7 + 0.5 * bass);
      const i = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)); if (i <= 0) continue;
      ctx.drawImage(S.atlas, i * S.cwid, 0, S.cwid, S.cs, c * S.cwid, r * S.cs, S.cwid, S.cs);
    }
    ctx.globalAlpha = 1;
    // wireframe globe
    const tall = H > W * 1.5, gx = W / 2, gy = H * (tall ? 0.3 : S.landscape ? 0.38 : 0.37), R = S.min * (tall ? 0.27 : S.landscape ? 0.24 : 0.22) * (1 + 0.04 * kick);
    const rot = t * 0.45, tilt = 0.4;
    ctx.lineWidth = Math.max(1.5, S.min * 0.0026);
    for (const poly of S.globe) {
      let prev = null;
      for (const [la, lo] of poly) {
        const a = (la * Math.PI) / 180, b = (lo * Math.PI) / 180 + rot;
        let x = Math.cos(a) * Math.sin(b), y = Math.sin(a), z = Math.cos(a) * Math.cos(b);
        const y2 = y * Math.cos(tilt) - z * Math.sin(tilt), z2 = y * Math.sin(tilt) + z * Math.cos(tilt);
        const p = [gx + x * R, gy - y2 * R, z2];
        if (prev) { ctx.strokeStyle = GREEN; ctx.globalAlpha = (p[2] + prev[2]) / 2 > 0 ? 0.95 : 0.2; ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); }
        prev = p;
      }
    }
    ctx.globalAlpha = 1;
    // orbiting marker on the globe
    const oa = t * 1.3; ctx.fillStyle = AMBER; ctx.fillRect(gx + Math.cos(oa) * R * 1.12 - 5, gy + Math.sin(oa) * R * 0.35 - 5, 10, 10);
    // header + footer HUD
    const hs = Math.round(S.min * 0.036), m = S.min * 0.07;
    ctx.font = K.font(hs, 'VT323'); ctx.fillStyle = GREEN; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`> ${String(song.title || '').toUpperCase()} // LINE ${String(L.li + 1).padStart(2, '0')}/${String(song.lines.length).padStart(2, '0')} // T+${K.mmss(t)}`, m, m);
    const lvl = S.level(t); ctx.fillStyle = AMBER;
    ctx.fillText(`SIGNAL ${lvl.toFixed(2)}`, m, H - m * 0.8);
    for (let i = 0; i < 24; i++) { ctx.globalAlpha = i / 24 < lvl ? 1 : 0.18; ctx.fillRect(m + hs * 4.6 + i * hs * 0.42, H - m * 0.8 - hs * 0.55, hs * 0.3, hs * 0.5); }
    ctx.globalAlpha = 1;
    // the lyric: typed big on a knockout, hero locked in amber brackets
    const fs = Math.round(S.min * (S.landscape ? 0.085 : 0.095)), lh = fs * 1.0;
    const rows = K.wrap(ctx, L.words, fs, 'VT323', 400, W - 2.4 * m, 'normal', true);
    const top = H * (H > W * 1.5 ? 0.6 : S.landscape ? 0.72 : 0.68) - (rows.length - 1) * lh * 0.5;
    ctx.fillStyle = '#000'; ctx.globalAlpha = 0.9; ctx.fillRect(m * 0.5, top - fs * 0.95, W - m, rows.length * lh + fs * 0.5); ctx.globalAlpha = 1;
    ctx.font = K.font(fs, 'VT323');
    let cur = null;
    rows.forEach((row, ri) => {
      const y = top + ri * lh, x0 = (W - row.width) / 2;
      for (const it of row.words) {
        const k = S.arrive(it.w, t, Math.min(0.22, 0.03 * it.text.length + 0.05)), n = Math.round(k * it.text.length);
        if (n <= 0) continue;
        const x = x0 + it.x, txt = it.text.slice(0, n);
        ctx.fillStyle = it.w === S.activeWord(L, t) ? HOT : GREEN; ctx.fillText(txt, x, y);
        cur = [x + ctx.measureText(txt).width, y];
        if (n === it.text.length) S.mark(it.w, x, y - fs * 0.62, it.width, fs * 0.72, 1);
        if (it.w.hero && k >= 1) {
          const p = K.outCubic((t - (it.w.start - 0.04)) / 0.25), pad = fs * (0.25 + 0.4 * (1 - p));
          const bx = x - pad, by = y - fs * 0.75 - pad * 0.5, bw = it.width + pad * 2, bh = fs * 0.95 + pad;
          ctx.strokeStyle = AMBER; ctx.lineWidth = Math.max(2, S.min * 0.004); const c = fs * 0.22;
          ctx.beginPath();
          ctx.moveTo(bx, by + c); ctx.lineTo(bx, by); ctx.lineTo(bx + c, by);
          ctx.moveTo(bx + bw - c, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + c);
          ctx.moveTo(bx + bw, by + bh - c); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - c, by + bh);
          ctx.moveTo(bx + c, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - c); ctx.stroke();
          ctx.font = K.font(hs, 'VT323'); ctx.fillStyle = AMBER; ctx.fillText('LOCK', bx + bw - ctx.measureText('LOCK').width, by + bh + hs * 0.95); ctx.font = K.font(fs, 'VT323');
        }
      }
    });
    if (cur && Math.floor(t * 2.6) % 2 === 0) { ctx.fillStyle = GREEN; ctx.fillRect(cur[0] + fs * 0.1, cur[1] - fs * 0.62, fs * 0.42, fs * 0.68); }
    // halation: the phosphor bleeds
    K.glow(ctx, S.paint, 0.55, 11, 0.25);
    K.glow(ctx, S.paint, 0.35, 34, 0.125);
  },
};
