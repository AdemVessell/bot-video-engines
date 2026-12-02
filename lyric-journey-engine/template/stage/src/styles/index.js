/* Public stage styles. Each is its own compositor with its own visual grammar.
 * `journey` (the 3D camera-journey house look) lives in template/journey. */
import kinetic from './kinetic.js';
import neon from './neon.js';
import minimal from './minimal.js';
import zine from './zine.js';
import dreamy from './dreamy.js';
import chromo from './chromo.js';
import phosphor from './phosphor.js';
import plate from './plate.js';
import paper from './paper.js';

export const STYLES = { kinetic, neon, minimal, zine, dreamy, chromo, phosphor, plate, paper };
const ALIASES = { grunge: 'zine', crt: 'chromo', chromostereopsis: 'chromo', ascii: 'phosphor', 'retro-ascii': 'phosphor', physics: 'plate', 'physics-now': 'plate', tactile: 'paper' };
export function resolveStyle(name) {
  const k = String(name || 'kinetic').toLowerCase();
  return STYLES[k] ? k : ALIASES[k] || 'kinetic';
}
