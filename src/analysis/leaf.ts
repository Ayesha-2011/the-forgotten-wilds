import { clamp, lerp, Noise, smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { LeafClass, LeafSpec, LeafSpecies } from '../data/types';

/**
 * Draws a leaf pixel by pixel from a short description.
 *
 * The same function paints the specimen the player examines and the synthetic
 * images LeafNet was trained on, so it stays free of any browser API.
 */
export interface LeafRenderOptions {
  /** Rotation in radians, position offset and scale, as fractions of the image. */
  angle?: number;
  dx?: number;
  dy?: number;
  zoom?: number;
  /** Background colour 0..255, or null for transparent. */
  background?: [number, number, number] | null;
  /** Light multiplier per channel. */
  light?: [number, number, number];
}

type RGB = [number, number, number];

interface Shape {
  length: number;
  width: (t: number) => number;
  veins: number;
  veinSlope: number;
  parallel: boolean;
  base: RGB;
  deep: RGB;
  rib: RGB;
  bend: number;
}

const SHAPES: Record<LeafSpecies, Shape> = {
  willow: {
    length: 0.9,
    width: (t) => 0.105 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.82)), 0.8) * (1.12 - 0.3 * t),
    veins: 15, veinSlope: 0.09, parallel: false,
    base: [104, 142, 66], deep: [58, 98, 46], rib: [178, 196, 124], bend: 0.16,
  },
  knapweed: {
    length: 0.84,
    width: (t) => 0.13 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.75) * (0.86 + 0.16 * Math.cos(t * 26)),
    veins: 9, veinSlope: 0.13, parallel: false,
    base: [98, 134, 78], deep: [58, 92, 58], rib: [176, 192, 140], bend: 0.1,
  },
  oak: {
    length: 0.86,
    width: (t) => {
      const body = Math.pow(Math.sin(Math.PI * Math.pow(t, 1.25)), 0.62) * 0.235;
      return body * (0.76 + 0.24 * Math.cos((t - 0.1) * Math.PI * 2 * 4.6));
    },
    veins: 5, veinSlope: 0.19, parallel: false,
    base: [92, 128, 54], deep: [48, 86, 38], rib: [172, 184, 108], bend: 0.05,
  },
  pondweed: {
    length: 0.86,
    width: (t) => 0.19 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.92)), 0.6),
    veins: 5, veinSlope: 0, parallel: true,
    base: [112, 132, 62], deep: [70, 94, 44], rib: [160, 166, 94], bend: 0.07,
  },
};

const noise = new Noise(20261220);
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function renderLeaf(spec: LeafSpec, size: number, opts: LeafRenderOptions = {}): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const shape = SHAPES[spec.species];
  const rng = new Rng(spec.seed);
  const ox = rng.range(0, 400);
  const oy = rng.range(0, 400);
  const bendAmount = shape.bend * rng.range(0.4, 1.5) * (rng.next() < 0.5 ? -1 : 1);
  const widthScale = rng.range(0.88, 1.14);
  const tone = rng.range(-0.12, 0.12);
  const warm = rng.range(-8, 8);
  const sev = clamp(spec.severity);
  const symptom = spec.symptom;

  // Tears for mechanical damage: straight cuts, bites and creases.
  const cuts = Array.from({ length: 2 + Math.round(sev * 5) }, () => ({
    t: rng.range(0.16, 0.95), side: rng.next() < 0.5 ? -1 : 1, depth: rng.range(0.3, 1.0) * (0.5 + sev * 0.5),
    half: rng.range(0.012, 0.06), slant: rng.range(-0.12, 0.12),
  }));
  const tipCut = symptom === 'mechanical-damage' && rng.next() < 0.7 ? rng.range(0.72, 0.92) : 2;
  const tipSlant = rng.range(-0.05, 0.05);

  const angle = opts.angle ?? 0;
  const ca = Math.cos(-angle);
  const sa = Math.sin(-angle);
  const zoom = opts.zoom ?? 1;
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  const bg = opts.background ?? null;
  const light = opts.light ?? [1, 1, 1];
  const px = 1 / size;

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const k = (j * size + i) * 4;
      const u0 = ((i + 0.5) / size - 0.5 - dx) / zoom;
      const v0 = ((j + 0.5) / size - 0.5 - dy) / zoom;
      const u = u0 * ca - v0 * sa;
      const v = u0 * sa + v0 * ca;

      // t runs from stalk (0) to tip (1); s is the signed distance from the midrib.
      const t = (0.5 * shape.length - v) / shape.length;
      const centre = bendAmount * (t - 0.5) * (t - 0.5) * 1.2 - bendAmount * 0.1;
      const d = u - centre;
      let alpha = 0;
      let color: RGB = [0, 0, 0];

      if (t > -0.09 && t <= 0.0) {
        const stalk = Math.abs(d) - 0.007;
        alpha = clamp(0.5 - stalk / px / 1.2);
        color = [130, 126, 78];
      } else if (t > 0 && t < 1) {
        const w = shape.width(t) * widthScale;
        const edge = w - Math.abs(d);
        alpha = clamp(0.5 + edge / px / 1.1);
        if (alpha > 0) {
          const s = clamp(d / Math.max(w, 1e-4), -1, 1);
          const as = Math.abs(s);
          const nA = noise.fbm(u * 9 + ox, v * 9 + oy, 3);
          const nB = noise.fbm(u * 34 + oy, v * 34 + ox, 3);
          const nC = noise.n2(u * 130 + ox, v * 130 + oy);

          let vein: number;
          if (shape.parallel) {
            const f = (as * shape.veins * 0.5) % 1;
            vein = Math.min(f, 1 - f) * 2;
            const cross = Math.abs((((t * 22 + nB * 0.4) % 1) + 1) % 1 - 0.5) * 2;
            vein = Math.min(vein, 0.35 + cross);
          } else {
            const f = (((t - as * shape.veinSlope * 2.2 + (s > 0 ? 0.02 : 0)) * shape.veins) % 1 + 1) % 1;
            vein = Math.min(f, 1 - f) * 2;
          }
          const rib = smoothstep(0.016, 0.004, Math.abs(d) * (1 + t * 0.9));
          const veinLine = smoothstep(0.17, 0.03, vein) * (1 - as * 0.35);
          const between = smoothstep(0.12, 0.62, vein);

          color = mix(shape.base, shape.deep, clamp(0.42 + nA * 0.35 - tone + as * 0.12));
          color = [color[0] + warm, color[1] + warm * 0.4, color[2]];
          // Quilted relief between the veins.
          const relief = 1 + (between - 0.5) * 0.13 + nB * 0.07 + nC * 0.025 + (s < 0 ? 0.06 : -0.05);
          color = [color[0] * relief, color[1] * relief, color[2] * relief];

          let ribColor = shape.rib;
          let veinStrength = 0.5;

          if (symptom === 'marginal-scorch') {
            const reach = lerp(0.95, 0.4, sev) - smoothstep(0.55, 1, t) * 0.42 * (0.4 + sev);
            const burn = smoothstep(reach - 0.05, reach + 0.06, as + nA * 0.2 + nB * 0.09);
            const halo = smoothstep(reach - 0.32, reach, as + nA * 0.2) * (1 - burn);
            color = mix(color, [176, 160, 74], halo * 0.72);
            const crisp: RGB = mix([140, 92, 50], [92, 58, 36], clamp(0.5 + nB));
            color = mix(color, crisp, burn);
            veinStrength *= 1 - burn * 0.75;
          } else if (symptom === 'interveinal-chlorosis') {
            const y = between * (0.55 + 0.45 * sev) * smoothstep(0.02, 0.11, Math.abs(d)) * (0.9 + nA * 0.25);
            color = mix(color, mix([214, 204, 92], [232, 222, 140], sev), clamp(y * (0.65 + sev * 0.4)));
            ribColor = [70, 112, 50];
            veinStrength = 0.85;
          } else if (symptom === 'uniform-yellowing') {
            const y = clamp(0.45 + sev * 0.5 + nA * 0.14);
            color = mix(color, [204, 190, 86], y);
            ribColor = [218, 206, 130];
            veinStrength = 0.38;
          } else if (symptom === 'purpling') {
            const p = smoothstep(0.95 - sev * 0.85, 1.15 - sev * 0.45, as * 0.75 + t * 0.32 + nA * 0.3);
            color = mix(color, mix([108, 48, 84], [70, 34, 66], clamp(0.5 + nB)), clamp(p * 0.92));
            ribColor = mix(shape.rib, [150, 72, 104], 0.5 * sev);
          } else if (symptom === 'algal-film') {
            const film = smoothstep(0.62 - sev * 0.62, 0.86 - sev * 0.36, 0.5 + nA * 0.75 + nB * 0.35);
            const slime: RGB = mix([62, 74, 30], [98, 92, 40], clamp(0.5 + nB * 1.2));
            color = mix(color, slime, film * 0.9);
            const fleck = smoothstep(0.35, 0.7, nC) * film;
            color = mix(color, [44, 58, 24], fleck * 0.7);
            veinStrength *= 1 - film * 0.85;
          } else if (symptom === 'mechanical-damage') {
            let bruise = 0;
            for (const c of cuts) {
              if (Math.sign(d || 1) !== c.side) continue;
              const along = Math.abs(t - c.t - (as - 0.5) * c.slant) - c.half * smoothstep(1 - c.depth - 0.1, 1, as);
              const inside = as > 1 - c.depth ? -along : -1;
              if (inside > 0) alpha *= 1 - clamp(inside / px / 0.8 / shape.length);
              bruise = Math.max(bruise, smoothstep(0.05, 0, Math.max(along, 1 - c.depth - as)));
            }
            const tip = t - tipCut - s * tipSlant - nB * 0.012;
            if (tip > 0) alpha = 0;
            bruise = Math.max(bruise, smoothstep(-0.05, 0, tip));
            color = mix(color, [112, 88, 52], clamp(bruise * 0.85));
          } else {
            color = [color[0], color[1] + 3, color[2]];
          }

          color = mix(color, ribColor, veinLine * veinStrength * 0.6);
          color = mix(color, ribColor, rib * 0.85);
          const rim = smoothstep(0.02, 0, edge);
          color = [color[0] * (1 - rim * 0.18), color[1] * (1 - rim * 0.18), color[2] * (1 - rim * 0.18)];
        }
      }

      if (bg) {
        // A soft contact shadow keeps the leaf on the tray.
        out[k] = lerp(bg[0], color[0], alpha) * light[0];
        out[k + 1] = lerp(bg[1], color[1], alpha) * light[1];
        out[k + 2] = lerp(bg[2], color[2], alpha) * light[2];
        out[k + 3] = 255;
      } else {
        out[k] = color[0] * light[0];
        out[k + 1] = color[1] * light[1];
        out[k + 2] = color[2] * light[2];
        out[k + 3] = alpha * 255;
      }
    }
  }
  return out;
}

export const TRAY: RGB = [226, 222, 208];
export const NET_SIZE = 64;

/** Box-filter a square RGBA image down to the size LeafNet reads, as 0..1 RGB. */
export function toNetInput(rgba: Uint8ClampedArray, size: number): Float32Array {
  const step = size / NET_SIZE;
  if (!Number.isInteger(step)) throw new Error(`Image size must be a multiple of ${NET_SIZE}`);
  const input = new Float32Array(NET_SIZE * NET_SIZE * 3);
  const area = step * step * 255;
  for (let y = 0; y < NET_SIZE; y++) {
    for (let x = 0; x < NET_SIZE; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < step; j++) {
        for (let i = 0; i < step; i++) {
          const k = ((y * step + j) * size + x * step + i) * 4;
          r += rgba[k];
          g += rgba[k + 1];
          b += rgba[k + 2];
        }
      }
      const o = (y * NET_SIZE + x) * 3;
      input[o] = r / area;
      input[o + 1] = g / area;
      input[o + 2] = b / area;
    }
  }
  return input;
}

export const LEAF_CLASS_LABEL: Record<LeafClass, string> = {
  healthy: 'Healthy leaf',
  'marginal-scorch': 'Dry, scorched edges',
  'interveinal-chlorosis': 'Yellow between green veins',
  'uniform-yellowing': 'Even yellowing',
  purpling: 'Purple staining',
  'mechanical-damage': 'Torn or cut tissue',
  'algal-film': 'Film coating the surface',
};
