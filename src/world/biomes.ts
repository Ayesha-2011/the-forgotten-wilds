import type { Noise } from '../core/noise';
import { clamp, lerp, smoothstep } from '../core/noise';
import type { FlowerKind } from '../render/cover';
import type { GrassSpec } from '../render/grass';
import type { SkySpec } from '../render/sky';
import type { TerrainSpec } from '../render/terrain';
import type { Grade } from '../render/tone';
import type { TreeKind } from '../render/trees';
import type { WaterSpec } from '../render/water';
import { pathDistance, smoothPath, type PathDef } from './layout';

/** One kind of thing scattered over the ground. */
export interface ScatterSpec {
  what: 'fern' | 'reed' | 'cattail' | 'lily' | 'mushroom' | 'rock' | 'boulder' | 'shrub' | 'log' | `flower:${FlowerKind}`;
  count: number;
  scale: [number, number];
  /** 0..1 chance of growing at a point. */
  where: (x: number, z: number, h: number, path: number, n: Noise) => number;
  /** Share that survives where the ground is unhealthy. */
  persist?: number;
  sink?: number;
}

export interface TreeStand {
  kind: TreeKind;
  count: number;
  spacing: number;
  scale: [number, number];
  inner: number;
  outer: number;
  where?: (x: number, z: number, n: Noise) => number;
  /** Seen from afar only: simpler and without shadows. */
  backdrop?: boolean;
}

export interface LifeSpec {
  motes: number;
  moteColor: string;
  leaves: number;
  leafColor: string;
  butterflies: number;
  birds: number;
  dragonflies: number;
  mist: number;
}

export type Soundscape = 'woodland' | 'meadow' | 'valley' | 'wetland';

export interface BiomeSpec {
  id: string;
  terrain: TerrainSpec;
  sky: SkySpec;
  grass: GrassSpec;
  water: WaterSpec | null;
  trees: TreeStand[];
  scatter: ScatterSpec[];
  life: LifeSpec;
  grade: Grade;
  /** Colours of stones and of the moss on them. */
  stone: [string, string];
  sound: Soundscape;
  /** How healthy the land outside the affected area is. */
  outside: number;
}

const hills = (x: number, z: number, n: Noise, from: number, to: number, height: number) => {
  const r = Math.hypot(x, z);
  return smoothstep(from, to, r) * height * (0.75 + 0.45 * n.n2(x * 0.017, z * 0.017));
};
const any = () => 1;

/* Willow Grove: a stream on the left, a worn track cutting through the middle. */
const stream = (z: number) => -23 + Math.sin(z * 0.07) * 4.2 + Math.sin(z * 0.19 + 1) * 1.3;
const grovePaths: PathDef[] = [
  smoothPath([[-3, 46], [-3, 36], [-5, 27], [-7, 18], [-4, 9], [-1, 1], [0, -7], [3, -14], [-1, -21], [-8, -27], [-10, -40]], 1.9),
  smoothPath([[-4, 9], [-9, 5], [-14, 4.5], [-19, 2]], 1.2),
  smoothPath([[46, 16], [32, 9], [22, 0], [14, -7], [8, -15], [6, -26], [10, -44]], 2.7),
];
const woodland: BiomeSpec = {
  id: 'woodland',
  terrain: {
    seed: 41,
    waterLevel: -0.62,
    paths: grovePaths,
    colors: { base: '#658f4a', over: '#82a657', dry: '#bca265', path: '#cfad7c', wet: '#7d7046', rock: '#9b9a90' },
    height: (x, z, n) => {
      const d = Math.abs(x - stream(z));
      const bank = smoothstep(1.6, 9, d);
      const base = n.fbm(x * 0.03, z * 0.03, 3) * 0.95 + n.fbm(x * 0.13, z * 0.13, 3) * 0.2 + 0.55;
      const ground = lerp(-0.18, base, bank) + hills(x, z, n, 46, 104, 17) * smoothstep(3, 30, d);
      return ground - 1.15 * Math.exp(-((d / 2.5) ** 2));
    },
    over: (x, z, n) => smoothstep(-0.35, 0.5, n.fbm(x * 0.06 + 9, z * 0.06, 3) + smoothstep(14, 3, Math.abs(x - stream(z))) * 0.6),
  },
  sky: {
    zenith: '#3f93cf', horizon: '#cfeadb', sun: '#fff0c9', sunIntensity: 3.5, azimuth: 212, elevation: 36, skyLight: '#cfe6f0', bounceLight: '#8f9a5c', ambient: 1.75,
    fog: '#b5dccb', fogSun: '#ffe9ac', fogDensity: 0.0105, fogBase: 0, fogFalloff: 0.05, clouds: 0.42, ridge: '#4f9079',
  },
  grass: {
    height: [0.24, 0.52], tip: '#a3c462', dryTip: '#d6b566', dryScale: 0.6, dryCover: 0.3,
    density: (x, z) => 0.85 - 0.35 * smoothstep(2.6, 0.6, Math.abs(x - stream(z))),
  },
  water: { shallow: '#6cc0b4', deep: '#2a7f90', foulShallow: '#6cc0b4', foulDeep: '#2a7f90', flow: [0.05, 0.42], followsHealth: 0 },
  trees: [
    { kind: 'willow', count: 26, spacing: 5.4, scale: [0.85, 1.25], inner: 0, outer: 46, where: (x, z) => 0.4 + 0.6 * smoothstep(17, 5, Math.abs(x - stream(z))) + 0.45 * smoothstep(24, 14, Math.hypot(x - 5, z + 14)) },
    { kind: 'oak', count: 13, spacing: 7, scale: [0.85, 1.2], inner: 14, outer: 50, where: (x, z) => smoothstep(19, 27, Math.hypot(x - 5, z + 14)) },
    { kind: 'birch', count: 30, spacing: 3.4, scale: [0.75, 1.1], inner: 12, outer: 52, where: (x, z, n) => smoothstep(-0.1, 0.5, n.n2(x * 0.05, z * 0.05)) },
    { kind: 'alder', count: 150, spacing: 4.4, scale: [1, 1.7], inner: 50, outer: 98, backdrop: true },
    { kind: 'pine', count: 130, spacing: 4.2, scale: [0.8, 1.35], inner: 60, outer: 112, backdrop: true },
  ],
  scatter: [
    { what: 'fern', count: 620, scale: [0.65, 1.35], persist: 0.05, where: (x, z, _h, p, n) => (p > 0.5 ? 0.35 + 0.65 * smoothstep(-0.2, 0.5, n.n2(x * 0.09, z * 0.09)) : 0) },
    { what: 'shrub', count: 60, scale: [0.6, 1.25], persist: 0.35, where: (x, z, _h, p) => (p > 1.6 && Math.hypot(x, z) > 12 ? 0.8 : 0) },
    { what: 'flower:bell', count: 420, scale: [0.7, 1.15], persist: 0, where: (x, z, _h, p, n) => (p > 0.3 ? smoothstep(0.12, 0.5, n.n2(x * 0.075 + 30, z * 0.075)) : 0) },
    { what: 'flower:buttercup', count: 200, scale: [0.7, 1.1], persist: 0.05, where: (x, z, _h, p) => (p > 0.1 ? smoothstep(10, 3, Math.abs(x - stream(z))) : 0) },
    { what: 'reed', count: 46, scale: [0.5, 0.85], persist: 1, where: (x, z, h) => (h < -0.35 && h > -0.95 ? smoothstep(4, 1, Math.abs(x - stream(z))) : 0) },
    { what: 'mushroom', count: 46, scale: [0.8, 1.5], persist: 0, where: (_x, _z, _h, p) => (p > 0.5 ? 0.8 : 0) },
    { what: 'boulder', count: 26, scale: [0.5, 1.35], where: (x, z, _h, p) => (p > 1.6 ? 0.2 + 0.8 * smoothstep(8, 2, Math.abs(x - stream(z))) : 0), sink: 0.3 },
    { what: 'rock', count: 210, scale: [0.08, 0.32], where: (x, z, _h, p) => (p > -0.3 ? 0.12 + 0.88 * smoothstep(5, 1, Math.abs(x - stream(z))) : 0), sink: 0.3 },
    { what: 'log', count: 9, scale: [0.8, 1.2], where: (_x, _z, h, p) => (p > 2 && h > -0.2 ? 1 : 0) },
  ],
  life: { motes: 420, moteColor: '#ffe9b0', leaves: 60, leafColor: '#c39a4e', butterflies: 7, birds: 9, dragonflies: 4, mist: 14 },
  grade: { exposure: 1 },
  stone: ['#a3a59b', '#7fa64a'],
  sound: 'woodland',
  outside: 1,
};

/* The Silent Meadow: open, bright, with a close-cut middle. */
const meadowPaths: PathDef[] = [
  smoothPath([[2, 50], [2, 38], [5, 28], [7, 16], [4, 6], [1, -2], [2, -11], [8, -18], [14, -27], [18, -44]], 1.7),
  smoothPath([[1, -2], [-9, -3], [-18, -4], [-29, -2]], 1.1),
  smoothPath([[2, -11], [-6, -14], [-13, -15.5]], 1.0),
  smoothPath([[1, -2], [10, -4], [18, -4.6]], 1.0),
];
const meadow: BiomeSpec = {
  id: 'meadow',
  terrain: {
    seed: 87,
    waterLevel: null,
    paths: meadowPaths,
    colors: { base: '#78a14e', over: '#97b760', dry: '#a3bb62', path: '#dcbd8a', wet: '#7d7046', rock: '#a5a294' },
    height: (x, z, n) => n.fbm(x * 0.018, z * 0.018, 3) * 2.4 * smoothstep(4, 40, Math.hypot(x, z + 6)) + n.fbm(x * 0.09, z * 0.09, 2) * 0.16 + hills(x, z, n, 52, 122, 15),
    over: (x, z, n) => smoothstep(0.1, 0.7, n.fbm(x * 0.05, z * 0.05, 3)) * 0.5,
  },
  sky: {
    zenith: '#3c94dc', horizon: '#d8eef0', sun: '#fff3d0', sunIntensity: 3.7, azimuth: 236, elevation: 44, skyLight: '#d3e8f7', bounceLight: '#a3a45a', ambient: 1.75,
    fog: '#c3e0e4', fogSun: '#fff0bd', fogDensity: 0.007, fogBase: 0, fogFalloff: 0.045, clouds: 0.62, ridge: '#78a865',
  },
  grass: {
    height: [0.3, 0.6], tip: '#b9cc68', dryTip: '#b7cf66', dryScale: 0.24, dryCover: 1,
    density: () => 1,
  },
  water: null,
  trees: [
    { kind: 'oak', count: 11, spacing: 11, scale: [0.95, 1.4], inner: 36, outer: 58 },
    { kind: 'birch', count: 16, spacing: 4, scale: [0.8, 1.15], inner: 38, outer: 58, where: (x) => (x < -8 ? 1 : 0.15) },
    { kind: 'oak', count: 60, spacing: 7, scale: [0.9, 1.4], inner: 62, outer: 112, backdrop: true, where: (x, z, n) => smoothstep(-0.1, 0.3, n.n2(x * 0.03, z * 0.03)) },
    { kind: 'alder', count: 60, spacing: 6, scale: [1, 1.5], inner: 62, outer: 116, backdrop: true, where: (x, z, n) => smoothstep(0.1, 0.5, n.n2(x * 0.03 + 5, z * 0.03)) },
  ],
  scatter: [
    { what: 'flower:daisy', count: 2600, scale: [1.2, 1.9], persist: 0.02, where: (x, z, _h, p, n) => (p > 0.15 ? smoothstep(-0.15, 0.4, n.n2(x * 0.08, z * 0.08)) : 0) },
    { what: 'flower:knapweed', count: 1900, scale: [1.2, 1.9], persist: 0.02, where: (x, z, _h, p, n) => (p > 0.15 ? smoothstep(-0.1, 0.45, n.n2(x * 0.07 + 12, z * 0.07)) : 0) },
    { what: 'flower:poppy', count: 1500, scale: [1.2, 1.85], persist: 0, where: (x, z, _h, p, n) => (p > 0.15 ? smoothstep(0.1, 0.5, n.n2(x * 0.06 + 40, z * 0.06 + 7)) : 0) },
    { what: 'flower:buttercup', count: 1500, scale: [1.3, 2], persist: 0.06, where: (_x, _z, _h, p) => (p > 0.1 ? 0.7 : 0) },
    { what: 'flower:clover', count: 700, scale: [0.9, 1.4], persist: 0.3, where: (_x, _z, _h, p) => (p > 0 ? 0.7 : 0) },
    { what: 'flower:cowparsley', count: 420, scale: [0.85, 1.35], persist: 0, where: (x, z, _h, p) => (p > 0.4 ? smoothstep(22, 34, Math.hypot(x, z)) : 0) },
    { what: 'shrub', count: 60, scale: [0.8, 1.7], persist: 0.4, where: (x, z) => smoothstep(36, 44, Math.hypot(x, z)) },
    { what: 'rock', count: 40, scale: [0.08, 0.3], where: (_x, _z, _h, p) => (p > -0.2 ? 0.6 : 0), sink: 0.35 },
    { what: 'boulder', count: 8, scale: [0.5, 1.1], where: (x, z, _h, p) => (p > 2 && Math.hypot(x, z) > 24 ? 1 : 0), sink: 0.35 },
  ],
  life: { motes: 360, moteColor: '#fff3c9', leaves: 0, leafColor: '#c39a4e', butterflies: 26, birds: 12, dragonflies: 0, mist: 5 },
  grade: { exposure: 1 },
  stone: ['#b3ab98', '#8fae4c'],
  sound: 'meadow',
  outside: 1,
};

/* Root Valley: steep oak slopes in low, golden light. */
const brook = (z: number) => -31 + Math.sin(z * 0.06 + 2) * 3.4;
const valleyPaths: PathDef[] = [
  smoothPath([[0, 50], [0, 38], [-3, 28], [-6, 18], [-3, 8], [0, 0], [1, -9], [5, -15], [2, -24], [-3, -34], [-2, -48]], 1.8),
  smoothPath([[1, -9], [-4, -14], [-7.5, -17]], 1.1),
  smoothPath([[0, 0], [-10, 2], [-20, 4.5]], 1.1),
  smoothPath([[42, 22], [33, 10], [25, 0], [18, -8], [12, -14], [5, -15]], 2.2),
];
const valley: BiomeSpec = {
  id: 'valley',
  terrain: {
    seed: 133,
    waterLevel: -0.9,
    paths: valleyPaths,
    colors: { base: '#a8a558', over: '#cba257', dry: '#c39e68', path: '#d9b283', wet: '#77623e', rock: '#a0948a' },
    height: (x, z, n) => {
      const d = Math.abs(x - brook(z));
      const side = smoothstep(20, 62, Math.abs(x + 2)) * 17 * (0.8 + 0.4 * n.n2(z * 0.02, x * 0.01)) * smoothstep(3, 22, d);
      const floor = n.fbm(x * 0.035, z * 0.035, 3) * 1.1 + n.fbm(x * 0.14, z * 0.14, 3) * 0.24 + 0.35;
      const pit = -0.85 * smoothstep(2.15, 1.5, Math.hypot(x - 8, z + 17));
      const back = smoothstep(46, 110, Math.abs(z)) * 11 * (0.7 + 0.5 * n.n2(x * 0.02, z * 0.02)) * smoothstep(3, 26, d);
      return lerp(-0.35, floor, smoothstep(1.6, 8, d)) + side + back - 1.25 * Math.exp(-((d / 2.2) ** 2)) + pit;
    },
    over: (x, z, n) => smoothstep(-0.15, 0.55, n.fbm(x * 0.05 + 3, z * 0.05, 3)),
  },
  sky: {
    zenith: '#5a9cc4', horizon: '#ffe3b0', sun: '#ffe0a6', sunIntensity: 3.6, azimuth: 246, elevation: 38, skyLight: '#e6e2dc', bounceLight: '#b08f58', ambient: 2.1,
    fog: '#ecd3a4', fogSun: '#ffd88c', fogDensity: 0.0115, fogBase: 0, fogFalloff: 0.04, clouds: 0.4, ridge: '#a3834f',
  },
  grass: {
    height: [0.2, 0.46], tip: '#e6c862', dryTip: '#dcb566', dryScale: 0.75, dryCover: 0.5,
    density: () => 0.85,
  },
  water: { shallow: '#7fbcae', deep: '#357a86', foulShallow: '#7fbcae', foulDeep: '#357a86', flow: [0.03, 0.4], followsHealth: 0 },
  trees: [
    { kind: 'oak', count: 40, spacing: 6.6, scale: [0.95, 1.5], inner: 5, outer: 54 },
    { kind: 'birch', count: 14, spacing: 3.6, scale: [0.7, 1], inner: 16, outer: 50, where: (x) => (x < -12 ? 1 : 0.1) },
    { kind: 'oak', count: 90, spacing: 6, scale: [1, 1.6], inner: 56, outer: 104, backdrop: true },
    { kind: 'pine', count: 50, spacing: 5, scale: [0.9, 1.5], inner: 58, outer: 108, backdrop: true, where: (_x, z) => smoothstep(-20, -50, z) },
  ],
  scatter: [
    { what: 'fern', count: 520, scale: [0.7, 1.5], persist: 0.35, where: (x, z, _h, p, n) => (p > 0.5 ? 0.25 + 0.75 * smoothstep(-0.1, 0.5, n.n2(x * 0.08, z * 0.08)) : 0) },
    { what: 'shrub', count: 60, scale: [0.6, 1.3], persist: 0.4, where: (x, z, _h, p) => (p > 1.6 && Math.hypot(x, z) > 14 ? 0.8 : 0) },
    { what: 'flower:buttercup', count: 260, scale: [0.8, 1.2], persist: 0.1, where: (_x, _z, _h, p) => (p > 0.1 ? 0.6 : 0) },
    { what: 'flower:bell', count: 200, scale: [0.7, 1.1], persist: 0, where: (x, z, _h, p, n) => (p > 0.3 ? smoothstep(0.2, 0.5, n.n2(x * 0.08, z * 0.08 + 9)) : 0) },
    { what: 'mushroom', count: 70, scale: [0.9, 1.7], persist: 0.2, where: (_x, _z, _h, p) => (p > 0.4 ? 0.8 : 0) },
    { what: 'boulder', count: 44, scale: [0.55, 1.9], where: (x, _z, _h, p) => (p > 1.8 ? 0.25 + 0.75 * smoothstep(14, 26, Math.abs(x)) : 0), sink: 0.34 },
    { what: 'rock', count: 190, scale: [0.08, 0.34], where: (x, z, _h, p) => (p > -0.3 ? 0.25 + 0.75 * smoothstep(5, 1, Math.abs(x - brook(z))) : 0), sink: 0.3 },
    { what: 'log', count: 8, scale: [0.9, 1.4], where: (_x, _z, h, p) => (p > 2 && h > -0.2 ? 1 : 0) },
  ],
  life: { motes: 420, moteColor: '#ffdf9c', leaves: 110, leafColor: '#d0a047', butterflies: 5, birds: 8, dragonflies: 0, mist: 16 },
  grade: { exposure: 1 },
  stone: ['#a99c90', '#8f9a45'],
  sound: 'valley',
  outside: 1,
};

/* Forgotten Wetlands: causeways through open pools. */
const wetPaths: PathDef[] = [
  smoothPath([[-4, 52], [-4, 38], [-5, 28], [-6, 18], [-5, 8], [-3, 0], [0, -6], [3, -10.5]], 2),
  smoothPath([[-3, 0], [-6, -4], [-11, -8], [-16, -10.5]], 1.6),
  smoothPath([[-5, 8], [-14, 8], [-22, 6], [-28, 5]], 1.5),
  smoothPath([[0, -6], [8, -5], [15, -8], [20.5, -10.5], [30, -10], [46, -4]], 1.7),
  smoothPath([[-16, -10.5], [-20, -18], [-18, -30], [-12, -46]], 1.5),
];
const wetland: BiomeSpec = {
  id: 'wetland',
  terrain: {
    seed: 211,
    waterLevel: 0,
    paths: wetPaths,
    colors: { base: '#5f9a5c', over: '#86b45a', dry: '#a29a5c', path: '#c0a274', wet: '#6d6844', rock: '#93998f' },
    height: (x, z, n) => {
      const r = Math.hypot(x, z);
      const p = pathDistance(wetPaths, x, z);
      const wobble = n.fbm(x * 0.07, z * 0.07, 3);
      const isle = smoothstep(0.34, 0.62, n.n2(x * 0.055 + 20, z * 0.055)) * 0.9;
      const shore = smoothstep(37, 50, r + wobble * 7) + smoothstep(17, 27, z + wobble * 5) * 0.95;
      const land = clamp(Math.max(smoothstep(4.4, 0.3, p + wobble * 1.4), isle, shore));
      const ground = lerp(-1.35 + wobble * 0.35, 0.42 + wobble * 0.22 + n.fbm(x * 0.2, z * 0.2, 2) * 0.08, land) + hills(x, z, n, 58, 120, 12);
      // The ditch that brings field water in, and the basin of the spring on the west side.
      const t = clamp(((x - 22.6) * -0.878 + (z + 11.7) * -0.479) / 9);
      const ditch = Math.hypot(x - 22.6 + 0.878 * 9 * t, z + 11.7 + 0.479 * 9 * t) + n.n2(x * 0.7, z * 0.7) * 0.16;
      const spring = Math.hypot(x + 27, z - 4);
      const cut = Math.min(ground, lerp(-0.78, 1.5, smoothstep(0.6, 2.5, ditch)));
      return lerp(cut, 0.36, smoothstep(3.6, 2.2, spring)) - 0.62 * smoothstep(1.75, 1.2, spring);
    },
    over: (x, z, n) => smoothstep(-0.1, 0.5, n.fbm(x * 0.06, z * 0.06, 3)),
  },
  sky: {
    zenith: '#4c9dbd', horizon: '#e1efdc', sun: '#fff1cf', sunIntensity: 3.3, azimuth: 196, elevation: 35, skyLight: '#d0e8ea', bounceLight: '#83935c', ambient: 1.8,
    fog: '#bfe0d6', fogSun: '#ffeebf', fogDensity: 0.0125, fogBase: 0, fogFalloff: 0.07, clouds: 0.55, ridge: '#5b9b8d',
  },
  grass: {
    height: [0.26, 0.6], tip: '#a4c468', dryTip: '#c9b75c', dryScale: 0.8, dryCover: 0.6,
    density: () => 1,
  },
  water: { shallow: '#69c2b2', deep: '#256f86', foulShallow: '#8d9a3c', foulDeep: '#566a22', flow: [0.03, 0.05], followsHealth: 1 },
  trees: [
    { kind: 'alder', count: 20, spacing: 5, scale: [0.8, 1.25], inner: 26, outer: 54 },
    { kind: 'willow', count: 10, spacing: 7, scale: [0.8, 1.15], inner: 24, outer: 54 },
    { kind: 'snag', count: 9, spacing: 8, scale: [0.8, 1.3], inner: 14, outer: 44, where: any },
    { kind: 'alder', count: 90, spacing: 5, scale: [1, 1.6], inner: 58, outer: 106, backdrop: true },
  ],
  scatter: [
    { what: 'reed', count: 480, scale: [0.75, 1.25], persist: 0.4, where: (x, z, h, p, n) => (h < 0.12 && h > -0.8 && p > 0.7 ? 0.2 + 0.8 * smoothstep(-0.1, 0.35, n.n2(x * 0.1, z * 0.1)) : 0) },
    { what: 'cattail', count: 230, scale: [0.75, 1.15], persist: 0.4, where: (x, z, h, p, n) => (h < 0.1 && h > -0.9 && p > 0.8 ? 0.2 + 0.8 * smoothstep(0, 0.4, n.n2(x * 0.1 + 8, z * 0.1)) : 0) },
    { what: 'lily', count: 150, scale: [0.8, 1.5], persist: 0, where: (_x, _z, h, p) => (h < -0.75 && p > 1 ? 1 : 0) },
    { what: 'fern', count: 160, scale: [0.6, 1.1], persist: 0.3, where: (_x, _z, h, p) => (h > 0.2 && p > 0.5 ? 0.7 : 0) },
    { what: 'flower:buttercup', count: 420, scale: [0.9, 1.4], persist: 0.05, where: (_x, _z, h, p) => (h > 0.1 && p > 0.1 ? 0.8 : 0) },
    { what: 'flower:cowparsley', count: 150, scale: [0.7, 1.1], persist: 0.1, where: (_x, _z, h, p) => (h > 0.15 && p > 0.4 ? 0.8 : 0) },
    { what: 'shrub', count: 40, scale: [0.6, 1.3], persist: 0.4, where: (x, z, h, p) => (h > 0.2 && p > 1.4 && Math.hypot(x, z) > 20 ? 0.8 : 0) },
    { what: 'rock', count: 90, scale: [0.08, 0.3], where: (_x, _z, h, p) => (h > -0.2 && p > -0.2 ? 0.6 : 0), sink: 0.3 },
    { what: 'log', count: 6, scale: [0.8, 1.2], where: (_x, _z, h, p) => (p > 1.6 && h > -0.5 && h < 0.2 ? 1 : 0) },
  ],
  life: { motes: 300, moteColor: '#f3f0c6', leaves: 14, leafColor: '#a89b55', butterflies: 4, birds: 14, dragonflies: 14, mist: 22 },
  grade: { exposure: 1 },
  stone: ['#99a197', '#78a552'],
  sound: 'wetland',
  outside: 0.9,
};

export const BIOMES: Record<string, BiomeSpec> = { woodland, meadow, valley, wetland };
