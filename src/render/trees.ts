import * as THREE from 'three';
import type { Rgb } from '../core/color';
import { Rng } from '../core/rng';
import { rgb } from './color';
import type { LeafCell } from './leaves';
import { blend, dim, Sculpt } from './sculpt';

export type TreeKind = 'willow' | 'oak' | 'birch' | 'alder' | 'pine' | 'shrub' | 'snag';

export interface TreeSpec {
  /** Trunk radius at chest height. */
  radius: number;
  /** Leaf colours in the shade and in the sun, and when the tree is failing. */
  leaf: [string, string];
  dry: string;
  /** Share of the leaves lost to stress. */
  loss: number;
  bark: string;
}

export const TREES: Record<TreeKind, TreeSpec> = {
  willow: { radius: 0.4, leaf: ['#3f6f38', '#8fb85a'], dry: '#b98d3f', loss: 0.62, bark: '#7a5f46' },
  oak: { radius: 0.46, leaf: ['#3f7434', '#8fc04e'], dry: '#cfae45', loss: 0.42, bark: '#72563f' },
  birch: { radius: 0.18, leaf: ['#4f8440', '#a5c862'], dry: '#c99a3a', loss: 0.5, bark: '#eee9dc' },
  alder: { radius: 0.24, leaf: ['#35694a', '#7db35c'], dry: '#a3924a', loss: 0.45, bark: '#66543f' },
  pine: { radius: 0.27, leaf: ['#23523f', '#5a9560'], dry: '#8b7f45', loss: 0.2, bark: '#7a5237' },
  shrub: { radius: 0.06, leaf: ['#4a7d3a', '#93bd55'], dry: '#b39547', loss: 0.5, bark: '#6d553d' },
  snag: { radius: 0.24, leaf: ['#000000', '#000000'], dry: '#000000', loss: 0, bark: '#9a8c7a' },
};

type P = [number, number, number];

/**
 * Builds one tree. `detail` 0 is for far woods, 1 and 2 for trees the player walks among.
 * `leaves` is how thickly it is dressed with leafy twigs. At 0 the crown is a smooth shape.
 */
export function treeModel(kind: TreeKind, seed: number, detail: 0 | 1 | 2, leaves = 0): Sculpt {
  const spec = TREES[kind], rng = new Rng(seed * 131 + kind.length * 17), s = new Sculpt();
  const bark = rgb(spec.bark), dark = rgb(spec.leaf[0]), light = rgb(spec.leaf[1]), dry = rgb(spec.dry);
  const far = detail === 0, ball = far ? 1 : detail + 1;
  const r = spec.radius, dressed = leaves > 0;

  const trunk = (top: P, lean: number, taper: number, sides = far ? 5 : 9): P[] => {
    const rows = far ? 2 : 7;
    const points = Array.from({ length: rows + 1 }, (_, i): P => { const t = i / rows; return [top[0] * t ** 1.6 + Math.sin(t * 3) * lean, top[1] * t - (i ? 0 : 0.25), top[2] * t ** 1.6]; });
    // The foot flares into the ground.
    s.limb(points, points.map((_, i) => r * (1 - (1 - taper) * (i / rows)) * (1 + 0.75 * Math.exp(-(i / rows) * 9))), sides, (i, j) => dim(bark, 0.7 + 0.3 * Math.min(1, (i / rows) * 3) + ((j * 7) % 4) * 0.03));
    return points;
  };
  const branch = (from: P, to: P, thick: number) => {
    if (far) return;
    const mid: P = [from[0] * 0.45 + to[0] * 0.55, from[1] * 0.62 + to[1] * 0.38, from[2] * 0.45 + to[2] * 0.55];
    s.limb([from, mid, to], [thick, thick * 0.7, thick * 0.3], 6, (_i, j) => dim(bark, 0.85 + (j % 3) * 0.05));
  };
  const crowns: { at: P; size: number; high: number; low: number; squash: number; shade: number; rnd: number }[] = [];
  /** A cloud of leaves, darker below and brighter toward the top of the tree. */
  const crown = (at: P, size: number, low: number, high: number, squash = 0.84) => {
    const shade = rng.range(-0.08, 0.08), rnd = rng.next();
    crowns.push({ at, size, high, low, squash, shade, rnd });
    const inner = dressed ? 0.86 : 1;
    const tone = (up: number, y: number): Rgb => dim(blend(dark, light, 0.42 * (up * 0.5 + 0.5) + 0.58 * ((y - low) / (high - low)) + shade), dressed ? 0.74 : 1);
    s.blob(at, [size * inner, size * squash * inner, size * inner], ball, rng.int(1, 1e6), 0.07, tone, { dry: blend(dry, dim(dry, 0.72), rnd), loss: spec.loss, sway: 0.05 + at[1] * 0.018, rnd });
  };
  /** Covers the crowns with twigs, leaving out those that would hide inside a neighbour. */
  const dress = (cell: LeafCell, size: number, thick: number) => {
    if (!dressed) return;
    const heart: P = [0, 0, 0];
    for (const c of crowns) c.at.forEach((v, i) => (heart[i] += v / crowns.length));
    const d = new THREE.Vector3(), n = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), face = new THREE.Vector3();
    for (const c of crowns) {
      const count = Math.round((12.6 * c.size * c.size * thick * leaves) / (size * size));
      for (let i = 0; i < count; i++) {
        const y = 1 - (1.72 * (i + 0.5)) / count, ring = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + c.rnd * 6;
        d.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
        const k = c.size * rng.range(0.9, 1.06), at: P = [c.at[0] + d.x * k, c.at[1] + d.y * k * c.squash, c.at[2] + d.z * k];
        if (crowns.some((o) => o !== c && Math.hypot(at[0] - o.at[0], (at[1] - o.at[1]) / o.squash, at[2] - o.at[2]) < o.size * 0.82)) continue;
        n.set(d.x + rng.gauss() * 0.42, d.y + rng.gauss() * 0.42, d.z + rng.gauss() * 0.42).normalize();
        u.set(rng.gauss(), rng.gauss(), rng.gauss()).cross(n).normalize();
        v.crossVectors(n, u);
        const w = size * rng.range(0.85, 1.3), rnd = rng.next();
        face.set(at[0] - heart[0], at[1] - heart[1], at[2] - heart[2]).normalize().multiplyScalar(0.55).add(d);
        const lit = 0.4 * (d.y * 0.5 + 0.5) + 0.6 * ((at[1] - c.low) / (c.high - c.low)) + c.shade + rng.range(-0.1, 0.16), tone = blend(dark, light, lit + 0.08), old = blend(dry, dim(dry, 0.68), rnd);
        s.card([at[0] - (v.x * w) / 2, at[1] - (v.y * w) / 2, at[2] - (v.z * w) / 2], [u.x * w, u.y * w, u.z * w], [v.x * w, v.y * w, v.z * w], cell, at, tone, tone, { dry: old, loss: spec.loss * 1.25, sway: 0.06 + at[1] * 0.02, rnd, facing: [face.x, face.y, face.z] });
      }
    }
  };
  const around = (n: number, i: number, wobble = 0.35) => (i / n) * Math.PI * 2 + rng.range(-wobble, wobble);

  if (kind === 'oak') {
    trunk([0.15, 3.6, 0.1], 0.08, 0.62);
    crown([0, 6.5, 0], 2.15, 3.6, 8.3);
    const n = far ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const a = around(n, i), d = rng.range(1.8, 2.4), y = rng.range(4.6, 5.5), at: P = [Math.cos(a) * d, y, Math.sin(a) * d];
      branch([0.1, 2.7 + rng.next() * 0.7, 0.05], [at[0] * 0.95, y - 0.1, at[2] * 0.95], 0.17);
      crown(at, rng.range(1.45, 1.85), 3.6, 8.3);
    }
    if (!far) for (let i = 0; i < 3; i++) { const a = around(3, i); crown([Math.cos(a) * 1.25, 6.3, Math.sin(a) * 1.25], rng.range(1.2, 1.5), 3.6, 8.3); }
    dress(0, far ? 1.9 : 1.05, far ? 0.8 : 1.15);
  } else if (kind === 'willow') {
    trunk([0.5, 4.2, 0.2], 0.12, 0.58);
    crown([0.4, 6, 0.2], 1.95, 1.4, 7.6, 0.78);
    for (let i = 0; i < (far ? 2 : 4); i++) { const a = around(4, i), at: P = [0.4 + Math.cos(a) * 1.6, 5.3, 0.2 + Math.sin(a) * 1.6]; branch([0.35, 3.6, 0.15], at, 0.15); crown(at, rng.range(1.2, 1.5), 1.4, 7.6, 0.8); }
    dress(3, far ? 1.7 : 0.9, far ? 0.7 : 0.9);
    // Long hanging strands give a willow its outline.
    if (dressed && !far) {
      const n = Math.round(30 + 46 * leaves);
      for (let i = 0; i < n; i++) {
        const a = i * 2.39996 + rng.range(-0.1, 0.1), d = 1.1 + 1.95 * Math.sqrt((i + 0.5) / n), top = 6.3 - d * 0.42 + rng.range(-0.2, 0.3), end = rng.range(0.7, 2.1), rnd = rng.next(), L = top - end;
        const c = Math.cos(a), q = Math.sin(a), x = 0.4 + c * d, z = 0.2 + q * d, twist = a + Math.PI / 2 + rng.range(-0.7, 0.7), w = rng.range(1.05, 1.5), tone = rng.range(-0.1, 0.1);
        // Painted from the tip up, so the foot of the picture hangs free.
        const foot: P = [x + c * 0.35, end, z + q * 0.35], head: P = [x, top, z];
        s.card(foot, [Math.cos(twist) * w, 0, Math.sin(twist) * w], [x - foot[0], L, z - foot[2]], 1, head, blend(dark, light, 0.42 + d * 0.1 + tone), blend(dark, light, 0.62 + d * 0.1 + tone), { dry: blend(dry, dim(dry, 0.66), rnd), loss: spec.loss, sway: 0.5, tip: 0.1, rnd, facing: [c, 0.55, q] });
      }
    } else {
      const n = far ? 7 : 18;
      for (let i = 0; i < n; i++) {
        const a = around(n, i, 0.14), d = i % 2 ? rng.range(2.2, 2.9) : rng.range(1.4, 2.1), top = rng.range(5, 5.7), end = rng.range(0.9, 2.3), rnd = rng.next();
        const x = 0.4 + Math.cos(a) * d, z = 0.2 + Math.sin(a) * d, out = 0.5;
        const head: P = [x - Math.cos(a) * 0.5, top, z - Math.sin(a) * 0.5];
        const pts: P[] = [head, [x + Math.cos(a) * out * 0.5, top - (top - end) * 0.3, z + Math.sin(a) * out * 0.5], [x + Math.cos(a) * out, top - (top - end) * 0.72, z + Math.sin(a) * out], [x + Math.cos(a) * out * 0.9, end, z + Math.sin(a) * out * 0.9]];
        const wide = far ? 0.75 : rng.range(0.36, 0.52), tone = rng.range(-0.12, 0.12);
        s.limb(pts, [wide * 0.6, wide, wide * 0.78, 0.02], 5, (q, j) => blend(dark, light, 0.34 + q * 0.17 + tone + (j % 2) * 0.08), (q) => ({ dry: blend(dry, dim(dry, 0.7), rnd), loss: spec.loss * 0.85, sway: [0.08, 0.16, 0.3, 0.46][q], rnd, middle: head }));
      }
    }
  } else if (kind === 'birch') {
    const H = 9;
    const rows = far ? 3 : 11;
    const pts = Array.from({ length: rows + 1 }, (_, i): P => { const t = i / rows; return [Math.sin(t * 2.4) * 0.3, H * t - (i ? 0 : 0.25), Math.sin(t * 1.7) * 0.2]; });
    const mark = rgb('#3d3a36');
    s.limb(pts, pts.map((_, i) => r * (i ? 1 - 0.75 * (i / rows) : 1.4)), far ? 4 : 6, (i, j) => ((i * 5 + j * 3) % 7 === 0 && i > 0 ? mark : dim(bark, i ? 0.95 : 0.55)));
    const n = far ? 4 : 8;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), a = i * 2.4 + rng.next(), d = (1 - t) * 1 + 0.1, y = 4.2 + t * 4.7, at: P = [Math.cos(a) * d + 0.25, y, Math.sin(a) * d + 0.15];
      if (i < n - 1) branch([0.25, y - 0.6, 0.15], at, 0.05);
      crown(at, (far ? 1.45 : 1.18) * (1 - t * 0.42), 3.4, 9.6, 0.95);
    }
    dress(3, far ? 1.5 : 0.78, far ? 0.7 : 1);
  } else if (kind === 'alder') {
    trunk([0.1, 5.4, 0], 0.1, 0.4);
    const n = far ? 3 : 8;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), a = i * 2.4 + rng.next(), d = Math.sin((0.25 + t * 0.75) * Math.PI) * 1.05, y = 3.1 + t * 4, at: P = [Math.cos(a) * d, y, Math.sin(a) * d];
      if (i < n - 1) branch([0.05, y - 0.7, 0], at, 0.08);
      crown(at, (far ? 1.75 : 1.35) * (1 - Math.abs(t - 0.4) * 0.45), 2.2, 8.2, 0.95);
    }
    dress(3, far ? 1.8 : 0.95, far ? 0.7 : 1);
  } else if (kind === 'pine') {
    trunk([0, 6, 0], 0, 0.45);
    const n = far ? 5 : 9, sides = far ? 8 : 14, slim = dressed ? 0.72 : 1;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), y = 1.7 + t * 8.4, rnd = rng.next(), radius = 2.5 * (1 - t * 0.78), tall = 2.7 - t * 0.9 + (far ? 0.7 : 0);
      s.tier(y, tall, radius * slim, sides, rng.range(0, 3), blend(dark, light, 0.1 + t * 0.35), blend(dark, light, (dressed ? 0.1 : 0.35) + t * 0.6), dim(dark, 0.6), { dry, loss: spec.loss, sway: 0.03 + t * 0.12, rnd });
      const boughs = dressed ? Math.round((far ? 5 : 11) * (1 - t * 0.45) * (far ? 1 : 0.5 + 0.5 * leaves)) : 0;
      for (let j = 0; j < boughs; j++) {
        const a = (j / boughs) * 6.283 + i * 1.1 + rng.range(-0.15, 0.15), c = Math.cos(a), q = Math.sin(a), L = radius * rng.range(0.98, 1.2), w = L * (far ? 1.5 : 0.95), lift = y + tall * 0.4 + rng.range(-0.12, 0.12), roll = rng.range(-0.35, 0.35);
        const foot: P = [c * 0.1, lift, q * 0.1], tone = 0.25 + t * 0.5 + rng.range(-0.08, 0.14);
        s.card(foot, [-q * w, roll * w, c * w], [c * L, -L * rng.range(0.36, 0.52), q * L], 2, foot, blend(dark, light, tone - 0.15), blend(dark, light, tone + 0.25), { dry, loss: spec.loss, sway: 0.03, tip: 0.08 + t * 0.14, rnd, facing: [c * 0.7, 0.9, q * 0.7] });
      }
    }
  } else if (kind === 'shrub') {
    for (let i = 0; i < 4; i++) {
      const a = around(4, i), d = i ? rng.range(0.28, 0.5) : 0;
      crown([Math.cos(a) * d, i ? rng.range(0.32, 0.5) : 0.66, Math.sin(a) * d], i ? rng.range(0.4, 0.56) : 0.6, -0.1, 1.35, 0.85);
    }
    dress(3, 0.5, 1.1);
    for (let i = 0; i < 3; i++) { const a = around(3, i); branch([0, 0, 0], [Math.cos(a) * 0.4, 0.75, Math.sin(a) * 0.4], 0.03); }
  } else {
    trunk([0.4, 5.6, 0.2], 0.16, 0.3);
    for (let i = 0; i < 5; i++) { const a = around(5, i), y = rng.range(2.4, 4.6); branch([0.2, y, 0.1], [Math.cos(a) * rng.range(1, 1.9), y + rng.range(0.5, 1.3), Math.sin(a) * rng.range(1, 1.9)], 0.09); }
  }
  return s;
}

/** A tree in its first years. The player sees these up close, so every leaf is shaped. */
export function youngModel(kind: 'willow' | 'oak' | 'alder', seed: number): Sculpt {
  const spec = TREES[kind], rng = new Rng(seed), s = new Sculpt();
  const bark = rgb('#9b7a58'), dark = rgb(spec.leaf[0]), light = rgb(spec.leaf[1]), dry = rgb(spec.dry);
  const H = 2.6;
  const stem = (t: number): P => [Math.sin(t * 2.2) * 0.09, H * t, Math.sin(t * 3.1) * 0.05];
  s.limb(Array.from({ length: 7 }, (_, i) => stem(i / 6)), [0.05, 0.042, 0.036, 0.03, 0.022, 0.014, 0.005], 6, (i, j) => dim(bark, 0.8 + ((i + j) % 3) * 0.1));
  const long = kind === 'willow';
  const at = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const leaves = (from: P, to: P, n: number) => {
    for (let i = 0; i < n; i++) {
      const t = (i + 0.6) / n, a = rng.range(0, 6.283);
      at.set(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t);
      dir.set(to[0] - from[0], (to[1] - from[1]) * 0.4, to[2] - from[2]).normalize().multiplyScalar(0.55);
      dir.add(new THREE.Vector3(Math.cos(a), long ? -0.75 : 0.05 + rng.next() * 0.4, Math.sin(a))).normalize();
      side.crossVectors(dir, up).normalize();
      const rnd = rng.next();
      s.leaf(at, dir, side, long ? rng.range(0.24, 0.36) : rng.range(0.17, 0.25), long ? 0.065 : 0.125, blend(dark, light, 0.35 + rng.next() * 0.6), { dry: blend(dry, dim(dry, 0.65), rng.next()), loss: 0.5, sway: 0.03 + at.y * 0.02, rnd });
    }
  };
  for (let i = 0; i < 12; i++) {
    const t = 0.3 + (i / 11) * 0.64, a = i * 2.4 + rng.range(-0.3, 0.3), len = (1 - t * 0.62) * rng.range(0.75, 1);
    const from = stem(t), mid: P = [from[0] + Math.cos(a) * len * 0.5, from[1] + len * 0.34, from[2] + Math.sin(a) * len * 0.5], to: P = [from[0] + Math.cos(a) * len * 0.92, from[1] + len * (long ? 0.3 : 0.55), from[2] + Math.sin(a) * len * 0.92];
    s.limb([from, mid, to], [0.014, 0.009, 0.003], 4, () => dim(bark, 0.95));
    leaves(from, mid, 5);
    leaves(mid, to, 8);
  }
  leaves(stem(0.86), stem(1), 9);
  return s;
}
