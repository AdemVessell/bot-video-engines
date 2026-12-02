/* Imagine (or user) stills and clips. assets.json v2:
 *   { "schema": "arkhe.lyric_journey.assets/v2",
 *     "assets": [{ "id", "path", "kind": "video"|"still", "t0", "t1", "role": "bed"|"plate",
 *                  "fx", "fy", "fade", "source": "grok-imagine"|"user"|"placeholder", "prompt", "tool_aspect" }] }
 * v1 files (no role) load as role "bed". The engine never calls a generator; the bot's
 * own Imagine tools make the files, and each style grades them in its own way
 * (S.assetsAt(t) → [{ a, el, alpha }]). Cropping to the project aspect is a cover crop,
 * so a 3:4 clip fills a 4:5 frame by trimming top and bottom. */
const url = (p) => (/^https?:/i.test(p) || p.startsWith('/') ? p : '../' + p.replace(/^\.\//, ''));
export async function loadAssets(spec, S) {
  const out = [];
  for (const a of (spec && spec.assets) || []) {
    const kind = a.kind || (/\.(mp4|webm|mov)$/i.test(a.path || '') ? 'video' : 'still');
    let el;
    if (kind === 'video') {
      el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url(a.path);
      await new Promise((ok, bad) => { el.onloadeddata = ok; el.onerror = () => bad(Error('asset ' + a.path)); });
    } else {
      el = new Image(); el.src = url(a.path); await el.decode();
    }
    out.push({ a: { role: 'bed', fade: 0.35, t0: 0, t1: 1e9, fx: 0.5, fy: 0.5, ...a, kind }, el });
  }
  S.assetsAt = (t, role) => out.filter(({ a }) => t >= a.t0 && t < a.t1 && (!role || a.role === role)).map((x) => {
    const f = x.a.fade || 0.001;
    return { ...x, alpha: Math.min(1, (t - x.a.t0) / f, (x.a.t1 - t) / f) };
  });
  return out;
}
export async function seekAssets(S, t) {
  const waits = [];
  for (const x of S.assets) {
    if (x.a.kind !== 'video' || t < x.a.t0 || t >= x.a.t1) continue;
    const dur = x.el.duration || 1, local = ((t - x.a.t0) * (x.a.speed || 1)) % dur;
    if (Math.abs(x.el.currentTime - local) > 0.001) {
      waits.push(new Promise((ok) => { x.el.onseeked = ok; x.el.currentTime = local; setTimeout(ok, 1500); }));
    }
  }
  await Promise.all(waits);
}
