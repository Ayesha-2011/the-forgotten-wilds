import type { Noise } from '../core/noise';
import { clamp, lerp, smoothstep } from '../core/noise';
import type { FlowerKind } from '../render/cover';
import type { Grade } from '../render/effects';
import type { GrassSpec } from '../render/grass';
import type { SkySpec } from '../render/sky';
import type { TerrainSpec } from '../render/terrain';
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
  shafts: number;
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
    layers: { base: 'litter', over: 'moss', path: 'path', wet: 'mud' },
    height: (x, z, n) => {
      const d = Math.abs(x - stream(z));
      const bank = smoothstep(1.6, 9, d);
      const base = n.fbm(x * 0.03, z * 0.03, 3) * 0.95 + n.fbm(x * 0.13, z * 0.13, 3) * 0.2 + 0.55;
      const ground = lerp(-0.18, base, bank) + hills(x, z, n, 46, 104, 17) * smoothstep(3, 30, d);
      return ground - 1.15 * Math.exp(-((d / 2.5) ** 2));
    },
    over: (x, z, n) => smoothstep(-0.35, 0.5, n.fbm(x * 0.06 + 9, z * 0.06, 3) + smoothstep(14, 3, Math.abs(x - stream(z))) * 0.6),
    tint: '#f2f4dc',
    dryTint: '#ead9bd',
  },
  sky: {
    zenith: '#5596b8', horizon: '#dbe2c8', ground: '#4c5a40', sun: '#ffe2ae', sunIntensity: 4.6, azimuth: 212, elevation: 27, skyLight: '#c3d0c0', bounceLight: '#7d7450', ambient: 1.9,
    fog: '#a8bfae', fogSun: '#ffdf9f', fogDensity: 0.0115, fogBase: 0, fogFalloff: 0.085, clouds: 0.42, ridge: '#5f7d68',
  },
  grass: {
    count: 185000, height: [0.26, 0.6], width: 0.0125, root: '#4a5a2c', tip: '#94a158', dryRoot: '#6a5a35', dryTip: '#b39c5f', dryScale: 0.55, dryCover: 0.24,
    density: (x, z) => 0.85 - 0.35 * smoothstep(2.6, 0.6, Math.abs(x - stream(z))),
  },
  water: { shallow: '#5b7360', deep: '#17332f', foulShallow: '#5b7360', foulDeep: '#17332f', flow: [0.05, 0.42], ripple: 0.045, followsHealth: 0 },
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
  grade: { exposure: 1.16, saturation: 0.98, contrast: 1.13, shadows: '#7d8584', highlights: '#8b847a', vignette: 0.3 },
  shafts: 0.4,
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
    layers: { base: 'meadow', over: 'moss', path: 'path', wet: 'mud' },
    height: (x, z, n) => n.fbm(x * 0.018, z * 0.018, 3) * 2.4 * smoothstep(4, 40, Math.hypot(x, z + 6)) + n.fbm(x * 0.09, z * 0.09, 2) * 0.16 + hills(x, z, n, 52, 122, 15),
    over: (x, z, n) => smoothstep(0.1, 0.7, n.fbm(x * 0.05, z * 0.05, 3)) * 0.5,
    tint: '#f6f3d2',
    dryTint: '#eee6bd',
  },
  sky: {
    zenith: '#4f8dbb', horizon: '#dfe3cf', ground: '#6b7044', sun: '#ffe9bf', sunIntensity: 5, azimuth: 236, elevation: 38, skyLight: '#c2d6da', bounceLight: '#8d864f', ambient: 1.9,
    fog: '#c3d0c0', fogSun: '#ffe7ae', fogDensity: 0.0075, fogBase: 0, fogFalloff: 0.06, clouds: 0.56, ridge: '#7c9670',
  },
  grass: {
    count: 230000, height: [0.32, 0.66], width: 0.0125, root: '#455426', tip: '#b2b369', dryRoot: '#3e5a22', dryTip: '#8eb052', dryScale: 0.2, dryCover: 1, density: () => 1,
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
  grade: { exposure: 1.06, saturation: 1.05, contrast: 1.05, shadows: '#7b8488', highlights: '#8c867a', vignette: 0.34 },
  shafts: 0.18,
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
    layers: { base: 'litter', over: 'moss', path: 'path', wet: 'mud' },
    height: (x, z, n) => {
      const d = Math.abs(x - brook(z));
      const side = smoothstep(20, 62, Math.abs(x + 2)) * 17 * (0.8 + 0.4 * n.n2(z * 0.02, x * 0.01)) * smoothstep(3, 22, d);
      const floor = n.fbm(x * 0.035, z * 0.035, 3) * 1.1 + n.fbm(x * 0.14, z * 0.14, 3) * 0.24 + 0.35;
      const pit = -0.85 * smoothstep(2.15, 1.5, Math.hypot(x - 8, z + 17));
      const back = smoothstep(46, 110, Math.abs(z)) * 11 * (0.7 + 0.5 * n.n2(x * 0.02, z * 0.02)) * smoothstep(3, 26, d);
      return lerp(-0.35, floor, smoothstep(1.6, 8, d)) + side + back - 1.25 * Math.exp(-((d / 2.2) ** 2)) + pit;
    },
    over: (x, z, n) => smoothstep(-0.15, 0.55, n.fbm(x * 0.05 + 3, z * 0.05, 3)),
    tint: '#f3ecd0',
    dryTint: '#eddfbf',
  },
  sky: {
    zenith: '#7295a6', horizon: '#e6d3ae', ground: '#5c5133', sun: '#ffcf8a', sunIntensity: 5, azimuth: 246, elevation: 24, skyLight: '#cfcfb8', bounceLight: '#8a6d40', ambient: 1.8,
    fog: '#c0bd9f', fogSun: '#ffcb7d', fogDensity: 0.0135, fogBase: 0, fogFalloff: 0.055, clouds: 0.4, ridge: '#7d7f5c',
  },
  grass: {
    count: 150000, height: [0.2, 0.5], width: 0.012, root: '#38391a', tip: '#b9ab55', dryRoot: '#4c4726', dryTip: '#c4b661', dryScale: 0.75, dryCover: 0.5, density: () => 0.85,
  },
  water: { shallow: '#6b7257', deep: '#23372f', foulShallow: '#6b7257', foulDeep: '#23372f', flow: [0.03, 0.4], ripple: 0.05, followsHealth: 0 },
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
  grade: { exposure: 1.14, saturation: 1.07, contrast: 1.07, shadows: '#7e8080', highlights: '#918573', vignette: 0.32 },
  shafts: 0.46,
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
    layers: { base: 'moss', over: 'meadow', path: 'path', wet: 'mud' },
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
    tint: '#ecf2dc',
    dryTint: '#e6e2c4',
  },
  sky: {
    zenith: '#6b8d9c', horizon: '#cfd8cd', ground: '#4d5b4a', sun: '#ffe6bd', sunIntensity: 4.2, azimuth: 196, elevation: 27, skyLight: '#c4d4d0', bounceLight: '#70754f', ambient: 2.0,
    fog: '#b7c9c4', fogSun: '#ffe5b0', fogDensity: 0.0155, fogBase: 0, fogFalloff: 0.12, clouds: 0.55, ridge: '#6c8881',
  },
  grass: {
    count: 190000, height: [0.3, 0.72], width: 0.012, root: '#2c3b1d', tip: '#9cab58', dryRoot: '#454524', dryTip: '#a39b56', dryScale: 0.8, dryCover: 0.6, density: () => 1,
  },
  water: { shallow: '#5f7f78', deep: '#143236', foulShallow: '#6e7a35', foulDeep: '#39461a', flow: [0.03, 0.05], ripple: 0.028, followsHealth: 1 },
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
  grade: { exposure: 1.14, saturation: 1.05, contrast: 1.05, shadows: '#79878a', highlights: '#88857c', vignette: 0.3 },
  shafts: 0.3,
  sound: 'wetland',
  outside: 0.9,
};

export const BIOMES: Record<string, BiomeSpec> = { woodland, meadow, valley, wetland };
