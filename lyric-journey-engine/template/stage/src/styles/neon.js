/* NEON — a sign on a wet brick wall at night.
 * Grammar: the line is a neon sign. Unsung words hang as dead glass tubes; each word
 * buzzes on (three-stutter flicker) and is solid 40 ms before it is sung. Light
 * spills onto the bricks and pulses with the kick, rain cuts across, and the sign
 * shimmers upside down in the puddle below. Colour changes per line, like a new sign. */
const TUBES = ['#ff2d78', '#21e6ff', '#ffb230', '#b26bff', '#4dff9a'];
const FACE = 'Unbounded';
export default {
  name: 'neon',
  fonts: ['500 100px Unbounded', '300 100px Unbounded'],
  finish: (S, t) => ({ grain: 0.05, vignette: 0.42, chroma: 1.3, contrast: 1.08, gamma: [1.02, 1, 1.04] }),
  setup(S) {
    const { W, H, K } = S;
    S.ground = Math.round(H * (S.portrait ? 0.76 : 0.74));
    // brick wall, built once
    const wall = K.canvas(W, S.ground), g = wall.getContext('2d'), r = K.rng(11);
    g.fillStyle = '#0b0809'; g.fillRect(0, 0, W, S.ground);
    const bh = S.min * 0.045, bw = bh * 2.6;
    for (let row = 0, y = 0; y < S.ground; row++, y += bh) {
      for (let x = row % 2 ? -bw / 2 : 0; x < W; x += bw) {
        const v = 26 + r() * 22, red = v + 10 + r() * 8;
        g.fillStyle = `rgb(${red|0},${(v * 0.62)|0},${(v * 0.6)|0})`;
        g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.25})`; g.fillRect(x + 2, y + bh * 0.55, bw - 4, bh * 0.45 - 2);
      }
    }
    const tex = g.getImageData(0, 0, W, S.ground), d = tex.data;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 22; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(tex, 0, 0);
    const shade = g.createLinearGradient(0, 0, 0, S.ground); shade.addColorStop(0, 'rgba(0,0,0,0.55)'); shade.addColorStop(0.5, 'rgba(0,0,0,0.15)'); shade.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = shade; g.fillRect(0, 0, W, S.ground);
    S.wall = wall;
    S.glowLayer = K.canvas(W, H); S.gctx = S.glowLayer.getContext('2d');
    S.refl = K.canvas(W / 4, (H - S.ground) / 4);
    // rain streaks
    S.rain = Array.from({ length: 140 }, () => ({ x: r(), y: r(), l: 0.02 + r() * 0.05, s: 0.7 + r() * 0.8, a: 0.05 + r() * 0.12 }));
    S.layouts = new Map();
  },
  draw(S, t) {
    const { ctx, W, H, K, song, gctx } = S, m = S.min * 0.08;
    const li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li] || song.lines.at(-1);
    const col = TUBES[li % TUBES.length], col2 = TUBES[(li + 2) % TUBES.length];
    const kick = Math.min(1, S.kick(t));
    // layout of this line (cached): wrap into the sign box
    let lay = S.layouts.get(L.id);
    if (!lay) {
      const boxW = W - 2 * m * 1.4, boxH = S.ground * (S.portrait ? 0.42 : 0.5);
      lay = K.fitWrap(ctx, L.words, FACE, 500, boxW, boxH, { maxPx: S.min * 0.16, minPx: S.min * 0.05, lead: 1.25, upper: true, maxRows: S.portrait ? 4 : 2 });
      lay.cy = S.ground * (S.portrait ? 0.5 : 0.52); S.layouts.set(L.id, lay);
    }
    const size = lay.size, lead = size * 1.25, top = lay.cy - (lay.rows.length * lead) / 2;
    // light: how much of the sign is lit now
    let litN = 0; const lit = new Map();
    for (const w of L.words) {
      const k = S.arrive(w, t, 0.2);
      let on = 0;
      if (k >= 1) on = 1;
      else if (k > 0) on = [1, 0, 0.8, 0, 0, 1, 0.3, 1][Math.floor(k * 8)] ?? 1;
      lit.set(w, on); litN += on;
    }
    const lineIn = K.clamp((t - L.show) / 0.25), frac = litN / L.words.length;
    // wall + colour spill
    ctx.drawImage(S.wall, 0, 0);
    K.bed(S, t, { filter: 'saturate(1.2) brightness(0.55) blur(2px)', alpha: 0.55, op: 'overlay' }); // night footage soaking the bricks
    const spill = ctx.createRadialGradient(W / 2, lay.cy, 0, W / 2, lay.cy, S.max * 0.55);
    spill.addColorStop(0, K.hex(col, 0.18 + 0.32 * frac + 0.12 * kick)); spill.addColorStop(1, K.hex(col, 0));
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = spill; ctx.fillRect(0, 0, W, S.ground); ctx.globalCompositeOperation = 'source-over';
    // ground: wet asphalt
    const gg = ctx.createLinearGradient(0, S.ground, 0, H); gg.addColorStop(0, '#050506'); gg.addColorStop(1, '#0d0c10');
    ctx.fillStyle = gg; ctx.fillRect(0, S.ground, W, H - S.ground);
    ctx.fillStyle = '#000'; ctx.fillRect(0, S.ground - 3, W, 6);
    // sign glass + tubes on the glow layer
    gctx.setTransform(1, 0, 0, 1, 0, 0); gctx.clearRect(0, 0, W, H);
    gctx.font = K.font(size, FACE, 500); gctx.textBaseline = 'alphabetic'; gctx.lineJoin = 'round';
    const lw = size * 0.075;
    // border tube
    const bx = m * 0.8, by = top - size * 0.75, bw = W - 2 * bx, bh = lay.rows.length * lead + size * 0.7;
    const borderOn = lineIn >= 1 ? 1 : [0, 1, 0, 1, 1][Math.floor(lineIn * 5)];
    gctx.lineWidth = lw * 0.8; gctx.strokeStyle = borderOn ? col2 : 'rgba(80,70,75,0.35)';
    K.roundRect(gctx, bx, by, bw, bh, size * 0.35); gctx.stroke();
    if (borderOn) { gctx.lineWidth = lw * 0.25; gctx.strokeStyle = 'rgba(255,255,255,0.85)'; K.roundRect(gctx, bx, by, bw, bh, size * 0.35); gctx.stroke(); }
    lay.rows.forEach((row, ri) => {
      const x0 = (W - row.width) / 2, y = top + ri * lead + size * 0.36;
      for (const it of row.words) {
        const on = lit.get(it.w) || 0, x = x0 + it.x;
        if (on <= 0) { gctx.lineWidth = lw; gctx.strokeStyle = 'rgba(90,80,85,0.45)'; gctx.strokeText(it.text, x, y); continue; }
        gctx.globalAlpha = on; gctx.lineWidth = lw; gctx.strokeStyle = col; gctx.strokeText(it.text, x, y);
        gctx.lineWidth = lw * 0.32; gctx.strokeStyle = '#fff6fb'; gctx.strokeText(it.text, x, y);
        gctx.globalAlpha = 1;
        const mt = gctx.measureText(it.text);
        S.mark(it.w, x - lw / 2, y - mt.actualBoundingBoxAscent - lw / 2, it.width + lw, mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent + lw, on);
      }
    });
    // composite: tubes, then their glow (twice: tight + wide)
    ctx.drawImage(S.glowLayer, 0, 0);
    K.glow(ctx, S.glowLayer, 0.9 + 0.5 * kick, 14);
    K.glow(ctx, S.glowLayer, 0.55 + 0.4 * kick, 60, 0.125);
    // puddle reflection with ripple
    const rh = H - S.ground, rc = S.refl.getContext('2d');
    rc.setTransform(1, 0, 0, 1, 0, 0); rc.clearRect(0, 0, S.refl.width, S.refl.height);
    rc.filter = 'blur(2px)'; rc.save(); rc.scale(0.25, -0.25); rc.drawImage(S.paint, 0, by - size * 0.2, W, bh + size * 0.4, 0, -rh, W, rh * 0.8); rc.restore(); rc.filter = 'none';
    ctx.save(); ctx.globalAlpha = 0.55; ctx.globalCompositeOperation = 'lighter';
    const slices = 48;
    for (let i = 0; i < slices; i++) {
      const sy = (i / slices) * S.refl.height, sh = S.refl.height / slices + 1, off = Math.sin(i * 0.9 + t * 3.1) * S.min * 0.006 * (i / slices + 0.3);
      ctx.drawImage(S.refl, 0, sy, S.refl.width, sh, off, S.ground + (i / slices) * rh, W, rh / slices + 1);
    }
    ctx.restore();
    // rain
    ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = Math.max(1, S.min * 0.0016);
    for (const d of S.rain) {
      const y = ((d.y + t * d.s) % 1.1) * H - 0.05 * H, x = ((d.x - t * d.s * 0.18) % 1 + 1) % 1 * W;
      ctx.globalAlpha = d.a; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - d.l * H * 0.18, y + d.l * H); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
};
