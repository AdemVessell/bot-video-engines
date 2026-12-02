/* MINIMAL — an editorial spread.
 * Grammar: warm paper, a hairline 12-column grid and tiny running heads. The line is set
 * in light Inter and inks in word by word (ghost → full black, a vermilion rule under
 * the word being sung). The line's hero word is set enormous in Instrument Serif italic
 * and rises out of a mask as it is sung. Calm cuts: lines slide up, a hairline sweeps. */
const BG = '#F3F0E8', INK = '#141414', ACC = '#E8452C';
export default {
  name: 'minimal',
  fonts: ['300 100px Inter', '500 100px Inter', 'italic 400 100px "Instrument Serif"'],
  finish: { grain: 0.028, vignette: 0.05, contrast: 1.0 },
  setup(S) { S.lay = new Map(); },
  draw(S, t) {
    const { ctx, W, H, K, song } = S, m = S.min * 0.075;
    const li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li] || song.lines.at(-1);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    K.bed(S, t, { filter: 'grayscale(1) contrast(0.9) brightness(1.15)', alpha: 0.16, op: 'multiply' }); // a faint print under the grid
    // grid
    ctx.strokeStyle = 'rgba(20,20,20,0.07)'; ctx.lineWidth = 1;
    for (let c = 0; c <= 12; c++) { const x = Math.round(m + (W - 2 * m) * c / 12) + 0.5; ctx.beginPath(); ctx.moveTo(x, m * 1.6); ctx.lineTo(x, H - m * 1.6); ctx.stroke(); }
    // running heads
    const hs = S.min * 0.022; ctx.font = K.font(hs, 'Inter', 500); ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left'; ctx.fillText((song.title || '').toUpperCase(), m, m * 1.25);
    ctx.textAlign = 'right'; ctx.fillText(`${L.section.replace(/_\d+$/, '').toUpperCase()} — ${String(li + 1).padStart(2, '0')}/${String(song.lines.length).padStart(2, '0')}`, W - m, m * 1.25);
    ctx.textAlign = 'left'; ctx.fillText(K.mmss(t), m, H - m * 0.9);
    ctx.textAlign = 'right'; ctx.fillText('LYRIC', W - m, H - m * 0.9); ctx.textAlign = 'left';
    const sweep = K.outQuint((t - L.show) / 0.6);
    ctx.fillStyle = INK; ctx.fillRect(m, m * 1.5, (W - 2 * m) * sweep, Math.max(1, S.min * 0.0016));
    ctx.fillRect(m, H - m * 1.45, W - 2 * m, Math.max(1, S.min * 0.0012));
    // progress tick along the bottom rule
    const prog = K.clamp((t - L.start) / Math.max(0.1, L.end - L.start));
    ctx.fillStyle = ACC; ctx.fillRect(m, H - m * 1.45 - S.min * 0.004, (W - 2 * m) * prog, S.min * 0.004);
    // line layout (cached per line)
    let lay = S.lay.get(L.id);
    if (!lay) {
      const colW = S.landscape ? (W - 2 * m) * 0.42 : W - 2 * m;
      const boxH = S.landscape ? H * 0.5 : H * (S.portrait ? 0.24 : 0.3);
      lay = K.fitWrap(ctx, L.words, 'Inter', 300, colW, boxH, { maxPx: S.min * 0.085, minPx: S.min * 0.04, lead: 1.12, maxRows: 4 });
      S.lay.set(L.id, lay);
    }
    const inK = K.outCubic(S.open(L, t, 0.45)), outK = S.outro(L, t, 0.25);
    const dy = (1 - inK) * S.min * 0.04 - outK * S.min * 0.03;
    const top = (S.landscape ? H * 0.3 : m * 2.4) + dy, size = lay.size, lead = size * 1.12;
    ctx.font = K.font(size, 'Inter', 300); ctx.textBaseline = 'alphabetic';
    lay.rows.forEach((row, ri) => {
      const y = top + (ri + 1) * lead;
      for (const it of row.words) {
        const k = S.arrive(it.w, t, 0.12), a = (0.16 + 0.84 * k) * inK * (1 - outK);
        ctx.globalAlpha = a; ctx.fillStyle = INK; ctx.fillText(it.text, m + it.x, y);
        const mt = ctx.measureText(it.text);
        S.mark(it.w, m + it.x, y - mt.actualBoundingBoxAscent, it.width, mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent, a);
        const act = S.activeWord(L, t);
        if (act === it.w) { ctx.globalAlpha = inK; ctx.fillStyle = ACC; ctx.fillRect(m + it.x, y + size * 0.16, it.width * K.outCubic(k), Math.max(2, size * 0.05)); }
      }
    });
    ctx.globalAlpha = 1;
    // hero word, huge serif italic, rising out of a mask
    const hw = L.hero, hk = K.outQuint((t - (hw.start - 0.04 - 0.4)) / 0.4), ghost = K.outCubic(S.open(L, t, 0.6)) * (1 - outK);
    {
      const text = hw.text.replace(/[(),.;:!?"]/g, '').toLowerCase();
      const areaW = S.landscape ? (W - 2 * m) * 0.5 : W - 2 * m;
      const hs2 = K.fit(ctx, text, '"Instrument Serif"', 400, areaW, S.min * (S.landscape ? 0.42 : 0.5), 'italic');
      ctx.font = K.font(hs2, '"Instrument Serif"', 400, 'italic');
      const mt = ctx.measureText(text), x = S.landscape ? W - m - mt.width : m;
      const base = S.landscape ? H * 0.72 : S.portrait && H > W * 1.5 ? H * 0.72 : H - m * 2.1 - mt.actualBoundingBoxDescent;
      // the coming hero waits as a hairline outline in its place, so the page is composed before it is sung
      if (hk < 1 && ghost > 0) {
        ctx.globalAlpha = 0.16 * ghost * (1 - hk); ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1, S.min * 0.0012);
        ctx.strokeText(text, x, base); ctx.globalAlpha = 1;
      }
      if (hk > 0) {
        ctx.save(); ctx.beginPath(); ctx.rect(0, base - mt.actualBoundingBoxAscent - hs2 * 0.1, W, mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent + hs2 * 0.2); ctx.clip();
        ctx.globalAlpha = 1 - outK;
        ctx.fillStyle = INK; ctx.fillText(text, x, base + (1 - hk) * hs2 * 0.9);
        ctx.restore(); ctx.globalAlpha = 1;
        ctx.fillStyle = ACC; ctx.beginPath(); ctx.arc(x + mt.width + hs2 * 0.06, base - hs2 * 0.02, hs2 * 0.035 * hk, 0, Math.PI * 2); ctx.fill();
      }
      // big line numeral, hairline, in the empty column of tall frames
      if (S.portrait && H > W * 1.5) {
        ctx.font = K.font(S.min * 0.3, '"Instrument Serif"', 400); ctx.globalAlpha = 0.9 * ghost; ctx.fillStyle = ACC;
        const num = String(L.li + 1).padStart(2, '0'); ctx.fillText(num, W - m - ctx.measureText(num).width, H * 0.47); ctx.globalAlpha = 1;
        ctx.font = K.font(S.min * 0.022, 'Inter', 500); ctx.fillStyle = INK; ctx.textAlign = 'right';
        ctx.fillText(`LINE ${String(L.li + 1).padStart(2, '0')} OF ${String(song.lines.length).padStart(2, '0')}`, W - m, H * 0.47 + S.min * 0.05); ctx.textAlign = 'left';
      }
    }
  },
};
