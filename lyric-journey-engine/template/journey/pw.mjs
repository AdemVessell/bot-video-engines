// Headless Chrome for the check, the render and the stills.
//
// It finds Playwright and Chrome, serves the project folder to the page straight
// from disk (no server, no network), and opens the journey once its world is built.
//   LJ_PLAYWRIGHT  a playwright or playwright-core package folder. Without it: the
//                  engine's vendored playwright-core, then node_modules, then npm.
//   LJ_CHROME      the Chrome binary. Without it: pinned Chrome for Testing under
//                  ~/lj-engine/0.2.0-rc1/chrome, then system google-chrome.
import path from 'node:path';
import os from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');

export const FORMATS = {
  vertical: [1080, 1920], '9:16': [1080, 1920], portrait: [1080, 1350], '4:5': [1080, 1350],
  square: [1080, 1080], '1:1': [1080, 1080], classic: [1080, 1440], '3:4': [1080, 1440],
  widescreen: [1920, 1080], '16:9': [1920, 1080],
};
const ALIAS = { '9:16': 'vertical', '4:5': 'portrait', '1:1': 'square', '3:4': 'classic', '16:9': 'widescreen' };
export function projectFormat() {
  let name = process.env.LJ_FORMAT || 'vertical';
  const p = path.join(HERE, 'preset.json');
  if (existsSync(p)) {
    try { name = JSON.parse(readFileSync(p, 'utf8')).format || name; } catch { /* default */ }
  }
  const key = String(name).toLowerCase();
  const size = FORMATS[key] || FORMATS.vertical;
  const format = !FORMATS[key] ? 'vertical' : ALIAS[key] || key;
  return { format, w: size[0], h: size[1] };
}
export function lightScale(w, h) {
  const s = 720 / Math.min(w, h);
  return [Math.round(w * s / 2) * 2, Math.round(h * s / 2) * 2];
}

const HOST = 'http://lj.local';
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

function packageDirs() {
  const dirs = [];
  const engine = process.env.LJ_ENGINE;
  if (engine) dirs.push(path.join(engine, 'vendor/playwright-core'));
  dirs.push(path.join(os.homedir(), 'lj-engine/0.2.0-rc1/engine/vendor/playwright-core'));
  // from a project copy of journey/: ../../../vendor is the engine vendor when run in-tree
  dirs.push(path.resolve(HERE, '../../../vendor/playwright-core'));
  try {
    const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (g) dirs.push(path.join(g, 'playwright'), path.join(g, 'playwright-core'));
  } catch { /* no npm on PATH */ }
  return dirs;
}
async function fromDir(dir) {
  const entry = ['index.mjs', 'index.js'].map((f) => path.join(dir, f)).find((f) => existsSync(f));
  if (!entry) return null;
  const m = await import(pathToFileURL(entry).href);
  const chromium = m.chromium || m.default?.chromium;
  return chromium ? { chromium, from: dir } : null;
}
export async function loadPlaywright() {
  if (process.env.LJ_PLAYWRIGHT) {
    const pw = await fromDir(path.resolve(process.env.LJ_PLAYWRIGHT));
    if (pw) return pw;
    throw Error(`LJ_PLAYWRIGHT=${process.env.LJ_PLAYWRIGHT} holds no playwright package`);
  }
  for (const spec of ['playwright', 'playwright-core']) {
    try { const m = await import(spec); return { chromium: m.chromium || m.default.chromium, from: spec }; } catch { /* not installed here */ }
  }
  for (const dir of packageDirs()) { const pw = await fromDir(dir); if (pw) return pw; }
  throw Error('Playwright not found. Set LJ_PLAYWRIGHT to a playwright or playwright-core folder; `lj doctor` lists where it looked.');
}
export function hasGpu() {
  if (process.env.LJ_SWIFTSHADER === '1') return false;
  if (process.env.LJ_GPU === '0') return false;
  return existsSync('/dev/dri');
}
export function chromePath() {
  if (process.env.LJ_CHROME) return process.env.LJ_CHROME;
  const cands = [
    process.env.LJ_CFT,
    path.join(os.homedir(), 'lj-engine/0.2.0-rc1/chrome/chrome-linux64/chrome'),
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return cands.find((p) => p && existsSync(p));
}
// Prefer a real GPU when /dev/dri is present; otherwise SwiftShader (slow but works).
export const chromeArgs = () => (hasGpu()
  ? ['--no-sandbox', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl', '--enable-gpu']
  : ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']);

// Opens journey/index.html?film&<flags> and waits for window.filmReady.
// Returns { browser, page, errors }; errors collects uncaught page errors.
export async function openJourney({ flags = '', timeout = 180000, consoleErrors = false } = {}) {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true, executablePath: chromePath(), args: chromeArgs() });
  const { w, h } = projectFormat();
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.route(HOST + '/**', (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname), f = path.join(ROOT, p);
    // only the kinds of file the page loads, and only from inside the project. The master
    // song is never fetched (ffmpeg muxes it from disk). Imagine clips and bundled fonts are.
    if (!f.startsWith(ROOT + path.sep)) return route.abort();
    const rel = p.replace(/\\/g, '/').toLowerCase();
    if (rel === '/assets/song.wav' || rel.endsWith('/assets/song.wav')) return route.fulfill({ status: 204, body: '' });
    const ext = path.extname(p).toLowerCase();
    if (!TYPES[ext]) return route.abort();
    return route.fulfill({ path: f, contentType: TYPES[ext] });
  });
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.error('pageerror:', e.message); });
  if (consoleErrors) page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`console ${m.type()}:`, m.text()); });
  await page.goto(`${HOST}/journey/index.html?film${flags ? '&' + flags : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.filmReady === true || window.filmError, { timeout });
  const err = await page.evaluate(() => window.filmError);
  if (err) { await browser.close(); throw Error(err); }
  return { browser, page, errors };
}
