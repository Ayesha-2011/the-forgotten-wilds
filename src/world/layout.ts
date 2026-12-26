import { clamp } from '../core/noise';

export type Point = [number, number];
export interface PathDef {
  points: Point[];
  width: number;
}

export function segmentDistance(px: number, pz: number, a: Point, b: Point): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}

/** Distance to the edge of the nearest path. */
export function pathDistance(paths: PathDef[], x: number, z: number): number {
  let best = 1e9;
  for (const p of paths) for (let i = 1; i < p.points.length; i++) best = Math.min(best, segmentDistance(x, z, p.points[i - 1], p.points[i]) - p.width / 2);
  return best;
}

/** Rounds the corners of a hand-placed route. */
export function smoothPath(points: Point[], width: number, steps = 5): PathDef {
  const out: Point[] = [];
  const at = (i: number) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) as Point);
    }
  }
  out.push(points[points.length - 1]);
  return { points: out, width };
}
