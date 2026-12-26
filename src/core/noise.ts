import { Rng } from './rng';

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent smoothing. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));

/** Seeded simplex noise in 2D and 3D, output about -1..1. */
export class Noise {
  private p = new Uint8Array(512);
  constructor(seed: number) {
    const rng = new Rng(seed);
    const base = rng.shuffle(Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 512; i++) this.p[i] = base[i & 255];
  }

  n2(x: number, y: number): number {
    const F = 0.3660254037844386;
    const G = 0.21132486540518713;
    const s = (x + y) * F;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G;
    const x0 = x - i + t;
    const y0 = y - j + t;
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const p = this.p;
    const ii = i & 255;
    const jj = j & 255;
    return (
      70 *
      (corner2(p[ii + p[jj]], x0, y0) +
        corner2(p[ii + i1 + p[jj + j1]], x0 - i1 + G, y0 - j1 + G) +
        corner2(p[ii + 1 + p[jj + 1]], x0 - 1 + 2 * G, y0 - 1 + 2 * G))
    );
  }

  n3(x: number, y: number, z: number): number {
    const s = (x + y + z) / 3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const t = (i + j + k) / 6;
    const x0 = x - i + t;
    const y0 = y - j + t;
    const z0 = z - k + t;
    let i1 = 0, j1 = 0, k1 = 0, i2 = 0, j2 = 0, k2 = 0;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; i2 = 1; j2 = 1; }
      else if (x0 >= z0) { i1 = 1; i2 = 1; k2 = 1; }
      else { k1 = 1; i2 = 1; k2 = 1; }
    } else if (y0 < z0) { k1 = 1; j2 = 1; k2 = 1; }
    else if (x0 < z0) { j1 = 1; j2 = 1; k2 = 1; }
    else { j1 = 1; i2 = 1; j2 = 1; }
    const p = this.p;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    const G = 1 / 6;
    return (
      32 *
      (corner3(p[ii + p[jj + p[kk]]], x0, y0, z0) +
        corner3(p[ii + i1 + p[jj + j1 + p[kk + k1]]], x0 - i1 + G, y0 - j1 + G, z0 - k1 + G) +
        corner3(p[ii + i2 + p[jj + j2 + p[kk + k2]]], x0 - i2 + 2 * G, y0 - j2 + 2 * G, z0 - k2 + 2 * G) +
        corner3(p[ii + 1 + p[jj + 1 + p[kk + 1]]], x0 - 0.5, y0 - 0.5, z0 - 0.5))
    );
  }

  fbm(x: number, y: number, octaves = 4, gain = 0.5, lacunarity = 2.03): number {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += this.n2(x + o * 17.3, y - o * 9.1) * amp;
      norm += amp;
      amp *= gain;
      x *= lacunarity;
      y *= lacunarity;
    }
    return sum / norm;
  }

  fbm3(x: number, y: number, z: number, octaves = 4): number {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += this.n3(x, y, z) * amp;
      norm += amp;
      amp *= 0.5;
      x *= 2.03; y *= 2.03; z *= 2.03;
    }
    return sum / norm;
  }
}

const GX = Float64Array.from({ length: 8 }, (_, i) => Math.cos((i * Math.PI) / 4) * 1.42);
const GY = Float64Array.from({ length: 8 }, (_, i) => Math.sin((i * Math.PI) / 4) * 1.42);
function corner2(h: number, x: number, y: number): number {
  let t = 0.5 - x * x - y * y;
  if (t < 0) return 0;
  t *= t;
  return t * t * (GX[h & 7] * x + GY[h & 7] * y);
}

const G3 = [1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1];
function corner3(h: number, x: number, y: number, z: number): number {
  let t = 0.6 - x * x - y * y - z * z;
  if (t < 0) return 0;
  t *= t;
  const g = (h % 12) * 3;
  return t * t * (G3[g] * x + G3[g + 1] * y + G3[g + 2] * z);
}
