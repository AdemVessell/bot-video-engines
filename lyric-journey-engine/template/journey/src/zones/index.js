import { plain } from './presets/plain.js';
import { sea } from './presets/sea.js';
import { night } from './presets/night.js';
import { sky } from './presets/sky.js';
import { kinetic, neon, minimal, zine, dreamy } from './styles/typographic.js';

export const WORLDS = { plain, sea, night, sky, 'dusk-plain': plain, 'open-sea': sea, 'night-ridge': night, 'high-sky': sky };
export const PRESETS = WORLDS; // back-compat alias used by older call sites
export const STYLE_FNS = { kinetic, neon, minimal, zine, dreamy, grunge: zine };
export const STYLE_NAMES = ['journey', 'kinetic', 'neon', 'minimal', 'zine', 'dreamy'];
export const STYLE_GRIT = { journey: 2, kinetic: 0, neon: 0, minimal: 0, zine: 2, grunge: 2, dreamy: 0 };

export function resolveStyle(ctx = {}) {
  let style = String(ctx.style || '').toLowerCase();
  let world = String(ctx.world || '').toLowerCase();
  const preset = String(ctx.preset || '').toLowerCase();
  if (!style) {
    if (preset === 'grunge') style = 'zine';
    else if (STYLE_FNS[preset]) style = preset === 'grunge' ? 'zine' : preset;
    else if (WORLDS[preset]) { style = 'journey'; world = world || preset; }
    else style = 'journey';
  }
  if (style === 'grunge') style = 'zine';
  if (style !== 'journey') world = '';
  else if (!world || !WORLDS[world]) world = 'plain';
  return { style, world };
}

// One style covers the whole song. Journey may pick a world (plain/sea/night/sky).
export function zones(ctx) {
  const { style, world } = resolveStyle(ctx);
  if (style === 'journey') {
    const fn = WORLDS[world] || plain;
    return [fn(ctx, { title: ctx.title })];
  }
  const fn = STYLE_FNS[style] || kinetic;
  return [fn(ctx, { title: ctx.title })];
}
