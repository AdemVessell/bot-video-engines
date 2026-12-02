// Legibility check for a stage style, against the real painted frames in headless Chrome.
// At LAND (40 ms) before every sung word's onset, the word must be marked by the style
// exactly once, fully opaque (alpha >= 0.9), inside the safe frame, at least MIN_PX
// tall, and its box must show real ink contrast on the painted frame. Every letter
// must render in the style's bundled font (no fallback), and the page must raise no errors.
//   node check_stage.mjs [--json]
import { openStage } from './pw.mjs';
const json = process.argv.includes('--json');
const { browser, page, errors } = await openStage({ flags: process.env.FLAGS || '', timeout: 120000 });
const res = await page.evaluate(async () => {
  const P = window.stageProbe, { song, W, H } = P, LAND = 0.04;
  const minPx = Math.round(Math.min(W, H) * 0.028), m = Math.min(W, H) * 0.02;
  const out = [];
  for (const w of song.words) {
    const t = Math.max(0, w.start - LAND);
    const marks = await P.probe(t);
    const mine = marks.filter((k) => k.line === w.lineId && k.i === w.i);
    const fails = [];
    if (mine.length !== 1) fails.push(mine.length ? `marked ${mine.length}x` : 'not shown');
    const b = mine[0];
    if (b) {
      if (b.alpha < 0.9) fails.push(`alpha ${b.alpha.toFixed(2)}`);
      if (b.x < m || b.y < m || b.x + b.w > W - m || b.y + b.h > H - m) fails.push(`off safe frame (${b.x.toFixed(0)},${b.y.toFixed(0)} ${b.w.toFixed(0)}x${b.h.toFixed(0)})`);
      if (b.h < minPx) fails.push(`too small (${b.h.toFixed(0)} px < ${minPx})`);
      const c = P.contrast(b);
      if (c < 0.22) fails.push(`low contrast (${c.toFixed(2)})`);
      b.contrast = +c.toFixed(2);
    }
    out.push({ line: w.lineId, i: w.i, text: w.text, t: +t.toFixed(3), box: b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), contrast: b.contrast } : null, fails });
  }
  return { style: P.style, format: P.format, W, H, minPx, words: out };
});
await browser.close();
const bad = res.words.filter((w) => w.fails.length);
if (errors.length) bad.push({ text: 'page', fails: errors });
if (json) console.log(JSON.stringify({ ...res, pageErrors: errors, pass: !bad.length }, null, 1));
else {
  console.log(`check ${res.style} ${res.format} ${res.W}x${res.H}: ${res.words.length} words, min ${res.minPx} px`);
  for (const w of bad) console.log(`  FAIL ${w.line || ''}:${w.i ?? ''} "${w.text}" @${w.t ?? ''} — ${w.fails.join('; ')}`);
  console.log(bad.length ? `FAIL — ${bad.length} words` : 'PASS — every sung word legible at its onset');
}
process.exit(bad.length ? 1 : 0);
