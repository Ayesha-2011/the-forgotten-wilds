import { Rng } from '../core/rng';
import { STRIDE } from './scatter';
import type { Terrain } from './terrain';

export interface GrassSpec {
  /** Height in metres, from short to tall tufts. */
  height: [number, number];
  tip: string;
  dryTip: string;
  /** Height and share left where the ground is unhealthy. */
  dryScale: number;
  dryCover: number;
  /** 0..1 thickness at a point. */
  density: (x: number, z: number) => number;
}

/** Decides where every tuft stands. */
export function plantGrass(terrain: Terrain, spec: GrassSpec, perMetre: number, seed: number, options: { bare?: { x: number; z: number; r: number }[]; overPaths?: boolean; within?: { x: number; z: number; r: number } } = {}): Float32Array {
  const rng = new Rng(seed);
  const { bare = [], overPaths = false, within = { x: 0, z: 0, r: 52 } } = options;
  const wanted = Math.round(Math.PI * within.r ** 2 * perMetre);
  const data = new Float32Array(wanted * STRIDE);
  let n = 0;
  for (let i = 0; i < wanted; i++) {
    const a = rng.next() * Math.PI * 2, r = Math.sqrt(rng.next()) * within.r;
    const x = within.x + Math.cos(a) * r, z = within.z + Math.sin(a) * r;
    const turn = rng.next() * 6.283, chance = rng.next(), tilt = (rng.next() - 0.5) * 0.3;
    // Tufts gather in drifts, which leaves some ground open.
    const drift = 0.62 + 0.55 * terrain.noise.n2(x * 0.09, z * 0.09);
    if (rng.next() > spec.density(x, z) * (overPaths ? 1 : drift)) continue;
    const path = terrain.pathDistance(x, z);
    if (overPaths ? path > 0.35 : path < 0.12 + chance * 0.3) continue;
    if (terrain.underwater(x, z, 0.03) || bare.some((b) => b.r > 0 && Math.hypot(b.x - x, b.z - z) < b.r)) continue;
    const tall = spec.height[0] + (spec.height[1] - spec.height[0]) * rng.next();
    data.set([x, terrain.height(x, z), z, tall * (path < 1 && !overPaths ? 0.6 + 0.4 * path : 1), turn, chance, 0, tilt], n++ * STRIDE);
  }
  return data.slice(0, n * STRIDE);
}
