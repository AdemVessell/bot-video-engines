/* CHROMO — chromostereopsis CRT (from the chromo-crt film recipe, adapted to lyrics).
 * Grammar: pure primaries only. A sparse BLUE dot field sits far back; the word being
 * sung is a big flat RED mass built from hard 6x4 dot cells (built from the lyric
 * itself, never filler) floating forward; the line types out in WHITE VT323 on black
 * knockouts, landing each word before it is sung. One YELLOW accent line (timecode).
 * Finish: palette quantise, nearest-neighbour barrel k=0.045, black scanline rows 6-7
 * of every 8, analogue tear on line cuts, CRT power-on / power-off. */
const RED = '#FF0000', BLUE = '#0000FF', WHITE = '#FFFFFF', YEL = '#FFFF00';
export default {
  name: 'chromo',
  fonts: ['400 100px VT323', '400 100px "Archivo Black"'],
  finishAt(S, t) {
    const L = S.lineAt(t), first = S.song.lines[0]?.start ?? 1;
    const on = Math.max(2 / 30, Math.min(16 / 30, first - 0.06));
    const end = S.song.duration, off = 16 / 30;
    const power = t < on ? Math.max(0.01, t / on) : t > end - off ? Math.max(0.01, (end - t) / off) : 1;
    const since = L ? t - L.show : 9, tear = L && L.li > 0 && since < 0.14 ? 0.035 * (1 - since / 0.14) : 0;
    return { quant: 1, barrel: 0.045, nearest: true, scan: 2, power, tear, tearY: 0.3 + 0.4 * ((L?.li || 0) % 2) };
  },
  setup(S) {
    const { W, H, K } = S;
    S.cell = Math.max(4, Math.round(6 * S.min / 1080)); S.cellH = Math.max(3, Math.round(4 * S.min / 1080));
    S.cw = Math.ceil(W / S.cell); S.ch = Math.ceil(H / S.cellH);
    S.blueC = K.canvas(S.cw, S.ch); S.redC = K.canvas(S.cw, S.ch); S.maskC = K.canvas(S.cw, S.ch);
    S.blueImg = S.blueC.getContext('2d').createImageData(S.cw, S.ch);
    S.redImg = S.redC.getContext('2d').createImageData(S.cw, S.ch);
    // the dot-cell gap grid: makes every filled cell read as a hard dot
    const grid = K.canvas(W, H), g = grid.getContext('2d'); g.fillStyle = '#000';
    for (let x = 0; x < W; x += S.cell) g.fillRect(x + S.cell - Math.max(1, Math.round(S.cell / 3)), 0, Math.max(1, Math.round(S.cell / 3)), H);
    for (let y = 0; y < H; y += S.cellH) g.fillRect(0, y + S.cellH - 1, W, 1);
    S.grid = grid;
    S.maskFor = new Map();
  },
  mask(S, text) {
    // the word as a cell-resolution coverage mask (cached)
    let m = S.maskFor.get(text); if (m) return m;
    const { cw, ch, K } = S, c = S.maskC.getContext('2d', { willReadFrequently: true });
    c.clearRect(0, 0, cw, ch); c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.textAlign = 'center';
    // big flat masses: heavy face, stretched tall so even short words become slabs
    const maxW = cw * 0.94, maxH = ch * (S.portrait ? 0.34 : 0.5), cy = ch * (S.portrait ? 0.36 : 0.38);
    const size = K.fit(c, text, '"Archivo Black"', 400, maxW, maxH);
    c.font = K.font(size, '"Archivo Black"'); const mt = c.measureText(text);
    const hgt = mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent, stretch = Math.min(2.6, maxH / Math.max(1, hgt));
    c.save(); c.translate(cw / 2, cy); c.scale(1, stretch); c.fillText(text, 0, 0); c.restore();
    // data bar: one mass per word of the line, widths = sung durations (real timing data)
    const d = c.getImageData(0, 0, cw, ch).data, out = new Uint8Array(cw * ch);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 110 ? 1 : 0;
    S.maskFor.set(text, out); return out;
  },
  draw(S, t) {
    const { ctx, W, H, K, song, cw, ch } = S;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const L = S.lineAt(t) || song.lines.at(-1), act = S.activeWord(L, t) || L.words[0];
    const kick = Math.min(1, S.kick(t));
    // far blue field: sparse, slow drift, staggered re-roll
    const bd = S.blueImg.data, drift = Math.floor(t * 2.2);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const gx = x + drift, ph = K.hash(gx * 0.37 + y * 1.91), roll = Math.floor(t * 1.3 + ph * 4);
      const dens = 0.05 + 0.09 * (0.5 + 0.5 * Math.sin(gx * 0.05 + y * 0.03 + t * 0.4));
      const on = K.hash(gx * 12.9898 + y * 78.233 + roll * 3.17) < Math.min(0.17, dens) ? 255 : 0;
      const i = (y * cw + x) * 4; bd[i] = 0; bd[i + 1] = 0; bd[i + 2] = 255; bd[i + 3] = on;
    }
    S.blueC.getContext('2d').putImageData(S.blueImg, 0, 0);
    // near red mass: the sung word, as dot cells at ~0.51 density, re-rolling
    const word = act.text.replace(/[(),.;:!?"]/g, '').toUpperCase();
    const mk = this.mask(S, word), rd = S.redImg.data, roll = Math.floor(t * 8);
    const k = K.outCubic(S.arrive(act, t, 0.12));
    for (let i = 0; i < mk.length; i++) {
      const on = mk[i] && K.hash(i * 0.731 + roll * 1.3 + (i % 7)) < 0.51 + 0.2 * kick ? 255 : 0;
      rd[i * 4] = 255; rd[i * 4 + 1] = 0; rd[i * 4 + 2] = 0; rd[i * 4 + 3] = on;
    }
    // data bar: the line's words as red slabs, width = how long each is held (real timing)
    const span = L.end - L.start || 1, by0 = Math.round(ch * (S.portrait ? 0.5 : 0.56)), bh = Math.round(ch * 0.035);
    for (const w of L.words) {
      if (t < w.start - 0.04) continue;
      const x0 = Math.round(cw * (0.06 + 0.88 * (w.start - L.start) / span)), x1 = Math.round(cw * (0.06 + 0.88 * (w.end - L.start) / span));
      for (let y = by0; y < by0 + bh; y++) for (let x = x0; x < Math.max(x0 + 1, x1 - 1); x++) {
        const i = y * cw + x; if (K.hash(i * 0.917 + roll) < 0.62) rd[i * 4 + 3] = 255;
      }
    }
    S.redC.getContext('2d').putImageData(S.redImg, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(S.blueC, 0, 0, cw * S.cell, ch * S.cellH);
    const sc = 0.9 + 0.1 * k + 0.04 * ((t - L.show) / Math.max(1, L.hide - L.show));
    ctx.save(); ctx.translate(W / 2, H * 0.4); ctx.scale(sc, sc); ctx.translate(-W / 2, -H * 0.4);
    ctx.drawImage(S.redC, 0, 0, cw * S.cell, ch * S.cellH); ctx.restore();
    ctx.drawImage(S.grid, 0, 0);
    ctx.imageSmoothingEnabled = true;
    // terminal: BASIC layout, typed on black knockouts
    const fs = Math.round(S.min * (S.portrait ? 0.074 : 0.068)), m = S.min * 0.07, lh = fs * 1.05;
    ctx.font = K.font(fs, 'VT323'); ctx.textBaseline = 'alphabetic';
    const num = `${(L.li + 1) * 10} `;
    const prefix = ctx.measureText(num + 'PRINT "').width;
    const rows = K.wrap(ctx, L.words, fs, 'VT323', 400, W - 2 * m - prefix, 'normal', true);
    const boxTop = H * (S.portrait ? 0.62 : 0.66);
    ctx.fillStyle = '#000'; ctx.fillRect(m * 0.6, boxTop - fs, W - m * 1.2, rows.length * lh + fs * 0.6);
    ctx.fillStyle = WHITE; ctx.fillText(num + 'PRINT "', m, boxTop);
    let cursor = null;
    rows.forEach((row, ri) => {
      const y = boxTop + ri * lh;
      for (const it of row.words) {
        // characters type in over the arrival window; the word is complete at onset - 40 ms
        const kk = S.arrive(it.w, t, Math.min(0.24, 0.035 * it.text.length + 0.04));
        const n = Math.round(kk * it.text.length); if (n <= 0) continue;
        const x = m + prefix + it.x;
        ctx.fillStyle = WHITE; ctx.fillText(it.text.slice(0, n), x, y);
        cursor = [x + ctx.measureText(it.text.slice(0, n)).width, y];
        if (n === it.text.length) S.mark(it.w, x, y - fs * 0.62, it.width, fs * 0.72, 1);
      }
    });
    if (cursor && Math.floor(t * 2.5) % 2 === 0) { ctx.fillStyle = WHITE; ctx.fillRect(cursor[0] + fs * 0.08, cursor[1] - fs * 0.62, fs * 0.42, fs * 0.7); }
    // one yellow accent line: the timecode; sources at the bottom
    ctx.font = K.font(Math.round(S.min * 0.045), 'VT323');
    ctx.fillStyle = '#000'; ctx.fillRect(m * 0.6, m * 0.55, W - m * 1.2, S.min * 0.055);
    ctx.fillStyle = YEL; ctx.fillText(`T+${K.mmss(t)}  [+] LINE ${L.li + 1}/${song.lines.length} -> ${String(song.title || '').toUpperCase()}`, m, m * 0.55 + S.min * 0.042);
    ctx.font = K.font(Math.round(32 * S.min / 1080), 'VT323');
    ctx.fillStyle = '#000'; ctx.fillRect(m * 0.6, H - m * 1.1, W - m * 1.2, 34 * S.min / 1080);
    ctx.fillStyle = WHITE; ctx.fillText('SRC: LYRIC SHEET (VERBATIM) · TIMING: WORD-ALIGNED TO THE VOCAL', m, H - m * 1.1 + 27 * S.min / 1080);
  },
};
