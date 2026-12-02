/* PLATE — "Physics Now" documentary annotation on a photo plate.
 * Grammar: one photograph (assets.json role "plate": an Imagine still, a frame from an
 * Imagine clip, or the user's own photo) under an eased camera that pushes in on one
 * point of interest per line and pans to the next. White corner brackets are locked to
 * plate pixels through the same camera transform, a hairline leader runs to a dark
 * label slab, and the slab carries the lyric in IBM Plex Sans Condensed with mono
 * readouts of real data (projected screen coords, zoom, timecode, signal sparkline).
 * Accent colour is sampled from the photo. Points of interest come from asset "pois"
 * ([[fx, fy, label], ...]) or are found automatically (local-contrast peaks). */
const MONO = '"IBM Plex Mono"', COND = '"IBM Plex Sans Condensed"';
function findPois(img, n = 4) {
  const w = 48, h = Math.round(48 * img.height / img.width), c = document.createElement('canvas');
  c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  const sc = [];
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    let m = 0; for (let k = -2; k <= 2; k++) m += L[(y + k) * w + x - 2] + L[(y + k) * w + x + 2] + L[(y - 2) * w + x + k] + L[(y + 2) * w + x + k];
    const v = L[y * w + x] - m / 20, edge = Math.min(x, y, w - x, h - y) / 6;
    sc.push([v * Math.min(1, edge) * (0.6 + 0.4 * (1 - Math.abs(y / h - 0.45))), x / w, y / h]);
  }
  sc.sort((a, b) => b[0] - a[0]);
  const out = [];
  for (const s of sc) { if (out.every((p) => Math.hypot(p[0] - s[1], (p[1] - s[2]) * h / w) > 0.22)) out.push([s[1], s[2]]); if (out.length >= n) break; }
  // accent: the dominant saturated hue of the photo (12 hue bins, brightest pixel of the winner)
  const bins = Array.from({ length: 12 }, () => [0, [0, 0, 0], 0]);
  for (let i = 0; i < w * h; i++) {
    const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    if (mx < 120 || mx - mn < 80) continue;
    let hh = mx === R ? (G - B) / (mx - mn) : mx === G ? 2 + (B - R) / (mx - mn) : 4 + (R - G) / (mx - mn);
    const bi = Math.floor((((hh * 60) + 360) % 360) / 30); bins[bi][0]++; if (mx > bins[bi][2]) { bins[bi][1] = [R, G, B]; bins[bi][2] = mx; }
  }
  bins.sort((x, y) => y[0] - x[0]);
  const acc = bins[0][0] ? bins[0][1] : [255, 120, 40], s = 255 / Math.max(...acc);
  return { pois: out, accent: `rgb(${acc.map((v) => Math.round(v * s)).join(',')})` };
}
function fallbackPlate(K, W, H) { // honest placeholder when no photo was given
  const c = K.canvas(W, H), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#0b1020'); gr.addColorStop(0.62, '#2a3550'); gr.addColorStop(0.63, '#0a0c10'); gr.addColorStop(1, '#050608');
  g.fillStyle = gr; g.fillRect(0, 0, W, H); const r = K.rng(3);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.8})`; g.fillRect(r() * W, r() * H * 0.6, 2, 2); }
  g.fillStyle = '#ffd9a0'; g.beginPath(); g.arc(W * 0.66, H * 0.4, W * 0.06, 0, 7); g.fill();
  return c;
}
export default {
  name: 'plate',
  fonts: ['400 40px "IBM Plex Mono"', '500 40px "IBM Plex Mono"', '600 40px "IBM Plex Sans Condensed"', '400 40px "IBM Plex Sans Condensed"'],
  finish: { grain: 0.05, vignette: 0.35, contrast: 1.04, sat: 0.92, chroma: 0.0006 },
  setup(S) {
    const { K, W, H, song } = S;
    const pa = (S.assets || []).find((x) => x.a.role === 'plate') || (S.assets || []).find((x) => x.a.kind === 'still');
    S.plate = pa ? pa.el : fallbackPlate(K, W * 1.2, H * 1.2); S.plateReal = !!pa;
    const pw = S.plate.videoWidth || S.plate.width, ph = S.plate.videoHeight || S.plate.height; S.pw = pw; S.ph = ph;
    const found = findPois(S.plate.videoWidth ? (() => { const c = K.canvas(pw, ph); c.getContext('2d').drawImage(S.plate, 0, 0); return c; })() : S.plate);
    S.pois = (pa && pa.a.pois) || found.pois; S.accent = (pa && pa.a.accent) || found.accent;
    if (!S.pois.length) S.pois = [[0.5, 0.45]];
    S.cover = Math.max(W / pw, H / ph);
    S.shots = song.lines.map((l, i) => { const p = S.pois[i % S.pois.length]; return { fx: p[0], fy: p[1], label: p[2] || `OBJ-${String(i + 1).padStart(2, '0')}`, z: 1.16 + 0.1 * (i % 2) }; });
  },
  cam(S, t) { // log-space eased push per line, eased pan between lines; clamped to the plate
    const { song } = S, li = Math.max(0, S.lineIndexAt(t)), L = song.lines[li], sh = S.shots[li], prev = S.shots[Math.max(0, li - 1)];
    const k = S.K.inOutCubic((t - L.show) / 0.8), push = S.K.smooth(L.show, L.hide + 0.6, t);
    const fx = S.K.lerp(prev.fx, sh.fx, li ? k : 1), fy = S.K.lerp(prev.fy, sh.fy, li ? k : 1);
    const z = Math.exp(Math.log(1.04) + (Math.log(sh.z) - Math.log(1.04)) * push);
    const s = S.cover * z, vw = S.W / s, vh = S.H / s;
    const cx = Math.min(S.pw - vw / 2, Math.max(vw / 2, fx * S.pw)), cy = Math.min(S.ph - vh / 2, Math.max(vh / 2, fy * S.ph));
    return { s, cx, cy, z, li, L, sh, proj: (u, v) => [(u * S.pw - cx) * s + S.W / 2, (v * S.ph - cy) * s + S.H / 2] };
  },
  draw(S, t) {
    const { W, H, K, song } = S, ctx = S.ctx, cam = this.cam(S, t), { L, sh, li } = cam;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(S.plate, cam.cx - W / 2 / cam.s, cam.cy - H / 2 / cam.s, W / cam.s, H / cam.s, 0, 0, W, H);
    // grade: lift-lowered documentary look, darker floor for the slab
    const gr = ctx.createLinearGradient(0, H * 0.45, 0, H); gr.addColorStop(0, 'rgba(4,6,10,0)'); gr.addColorStop(1, 'rgba(4,6,10,0.7)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    const u = S.min, m = u * 0.055, lw = Math.max(1.5, u * 0.0022), acc = S.accent;
    // bracket on the plate point, closing in as the line shows
    const [px, py] = cam.proj(sh.fx, sh.fy), lock = K.outCubic((t - L.show) / 0.45), bs = u * (0.05 + 0.05 * (1 - lock)), c = bs * 0.45;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = lw * 1.4; ctx.globalAlpha = 0.25 + 0.75 * lock;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath(); ctx.moveTo(px + sx * bs, py + sy * (bs - c)); ctx.lineTo(px + sx * bs, py + sy * bs); ctx.lineTo(px + sx * (bs - c), py + sy * bs); ctx.stroke();
    }
    ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(px, py, u * 0.006, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    // label slab: screen-stable, side alternates by line
    const rows = K.wrap(ctx, L.words, u * (S.landscape ? 0.06 : 0.074), COND, 600, (S.landscape ? 0.46 : 0.84) * W - 2 * m);
    const fs = u * (S.landscape ? 0.06 : 0.074), lh = fs * 1.08, hs = u * 0.024;
    const bw = Math.max(...rows.map((r) => r.width)) + 2 * m * 0.7, bh = hs * 3.4 + rows.length * lh + m * 0.5;
    const right = li % 2 === 1, bx = right ? W - m - bw : m;
    const by = S.landscape ? H - m * 1.6 - bh : H * (S.portrait ? 0.7 : 0.66) - bh / 2;
    const open = K.outCubic(S.open(L, t, 0.35));
    ctx.globalAlpha = open; ctx.fillStyle = 'rgba(10,12,16,0.8)'; ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = lw; ctx.strokeRect(bx, by, bw, bh);
    // leader: from the bracket edge to the slab's nearest top corner
    const lx = right ? bx + bw * 0.12 : bx + bw * 0.88, ly = by;
    const ang = Math.atan2(ly - py, lx - px), sx0 = px + Math.cos(ang) * bs * 1.1, sy0 = py + Math.sin(ang) * bs * 1.1;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(K.lerp(sx0, lx, open), K.lerp(sy0, ly, open)); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(lx, ly, u * 0.004, 0, 7); ctx.fill();
    // slab header: label + real projected screen coords
    ctx.textBaseline = 'alphabetic'; ctx.font = K.font(hs, MONO, 500); ctx.fillStyle = '#fff';
    ctx.fillText(`${sh.label}  LINE ${String(li + 1).padStart(2, '0')}/${String(song.lines.length).padStart(2, '0')}`, bx + m * 0.7, by + hs * 1.5);
    ctx.font = K.font(hs, MONO, 400); ctx.fillStyle = acc;
    ctx.fillText(`scr X ${(px / W).toFixed(3)} Y ${(py / H).toFixed(3)}  z ${cam.z.toFixed(2)}x`, bx + m * 0.7, by + hs * 2.8);
    ctx.globalAlpha = 1;
    // the lyric
    ctx.font = K.font(fs, COND, 600);
    rows.forEach((row, ri) => {
      const y = by + hs * 3.4 + (ri + 0.82) * lh;
      for (const it of row.words) {
        const k = S.arrive(it.w, t, 0.12), x = bx + m * 0.7 + it.x;
        const a = 0.3 + 0.7 * k;
        ctx.globalAlpha = a * open; ctx.fillStyle = it.w.hero && k >= 1 ? acc : '#fff';
        ctx.fillText(it.text, x, y + (1 - k) * fs * 0.12);
        S.mark(it.w, x, y - fs * 0.78, it.width, fs * 0.95, a * open);
      }
    });
    ctx.globalAlpha = 1;
    // top readouts
    ctx.font = K.font(hs, MONO, 500); ctx.fillStyle = '#fff';
    ctx.fillText(String(song.title || '').toUpperCase() + (S.plateReal ? '' : '  · NO PLATE (add role:plate)'), m, m + hs);
    const tc = `T ${K.mmss(t)}`; ctx.fillText(tc, W - m - ctx.measureText(tc).width, m + hs);
    ctx.font = K.font(hs * 0.85, MONO); ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(`cam push ${sh.z.toFixed(2)}x · poi ${(li % S.pois.length) + 1}/${S.pois.length}`, m, m + hs * 2.3);
    // bottom: signal sparkline (last 4 s of real level)
    const sw = W - 2 * m, sy = H - m * 0.9, sh2 = u * 0.04;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(m, sy); ctx.lineTo(m + sw, sy); ctx.stroke();
    ctx.strokeStyle = acc; ctx.lineWidth = lw * 1.3; ctx.beginPath();
    for (let i = 0; i <= 120; i++) { const tt = t - 4 + (4 * i) / 120, v = tt < 0 ? 0 : S.level(tt); const x = m + (sw * i) / 120, y = sy - v * sh2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    ctx.font = K.font(hs * 0.85, MONO); ctx.fillStyle = 'rgba(255,255,255,0.7)';
    const lv = `signal ${S.level(t).toFixed(2)}`; ctx.fillText(lv, W - m - ctx.measureText(lv).width, sy - sh2 - hs * 0.4);
  },
};
