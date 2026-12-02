// PNG stills of a stage style. TIMES="1.2,4.5" (song seconds) or one per line midpoint.
//   OUT=dir node stills_stage.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HERE, openStage } from './pw.mjs';
const out = process.env.OUT || path.join(HERE, 'stills');
await mkdir(out, { recursive: true });
const { browser, page, errors } = await openStage({ flags: process.env.FLAGS || '' });
let times = (process.env.TIMES || '').split(',').filter(Boolean).map(Number);
if (!times.length) times = await page.evaluate(() => window.stageProbe.song.lines.map((L) => +((L.words.at(-1).start + L.words.at(-1).end) / 2).toFixed(2)));
for (const t of times) {
  const b64 = await page.evaluate(async (t) => { await window.renderFilmFrame(t); return document.getElementById('stage').toDataURL('image/png').split(',')[1]; }, t);
  const f = path.join(out, `still-${t.toFixed(2)}.png`);
  await writeFile(f, Buffer.from(b64, 'base64')); console.log(f);
}
await browser.close();
if (errors.length) { console.error(`FAIL — ${errors.length} page errors`); process.exit(1); }
