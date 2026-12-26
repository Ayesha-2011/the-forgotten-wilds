import { clamp, lerp, Noise, smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { MicroscopeView } from '../data/types';

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css = (c: RGB, a = 1) => `rgba(${c.map((v) => Math.round(v)).join()},${a})`;

/** Distance to the nearest cell wall and the id of the cell, from a jittered grid. */
function cells(noise: Noise, x: number, y: number, warp: number): { wall: number; id: number } {
  const wx = x + noise.fbm(x * 1.7, y * 1.7) * warp, wy = y + noise.fbm(x * 1.7 + 31, y * 1.7 + 17) * warp;
  const ix = Math.floor(wx), iy = Math.floor(wy);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j;
    const s = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453, r1 = s - Math.floor(s);
    const s2 = Math.sin(cx * 269.5 + cy * 183.3) * 43758.5453, r2 = s2 - Math.floor(s2);
    const d = Math.hypot(cx + 0.2 + r1 * 0.6 - wx, cy + 0.2 + r2 * 0.6 - wy);
    if (d < d1) { d2 = d1; d1 = d; id = r1 * 7 + r2; } else if (d < d2) d2 = d;
  }
  return { wall: d2 - d1, id };
}

function paint(g: CanvasRenderingContext2D, size: number, f: (x: number, y: number) => RGB): void {
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = f(x / size, y / size);
    const i = (y * size + x) * 4;
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

function tissue(g: CanvasRenderingContext2D, size: number, noise: Noise, fill: RGB, wall: RGB, scale: number, warp: number): void {
  paint(g, size, (x, y) => {
    const c = cells(noise, x * scale, y * scale, warp);
    const shade = 0.93 + 0.12 * Math.sin(c.id * 9) + 0.08 * noise.fbm(x * 18, y * 18);
    const edge = smoothstep(0.02, 0.1, c.wall);
    const rim = smoothstep(0.1, 0.3, c.wall);
    return mix(wall, mix(mix(fill, wall, 0.3), fill, rim), edge).map((v) => v * shade) as RGB;
  });
}

function chloroplast(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, r: number, color: RGB): void {
  g.save();
  g.translate(x, y);
  g.rotate(rng.range(0, 3.14));
  const grad = g.createRadialGradient(-r * 0.3, -r * 0.2, r * 0.1, 0, 0, r * 1.1);
  grad.addColorStop(0, css(mix(color, [255, 255, 235], 0.35), 0.95));
  grad.addColorStop(1, css(mix(color, [20, 40, 10], 0.25), 0.9));
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.68, 0, 0, 7);
  g.fill();
  g.restore();
}

function stoma(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, s: number, open: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(rng.range(-0.7, 0.7));
  const half = s * 0.62, gap = s * 0.24 * open;
  g.shadowColor = 'rgba(30,50,20,.45)';
  g.shadowBlur = s * 0.16;
  for (const side of [-1, 1]) {
    const grad = g.createLinearGradient(0, 0, side * half, 0);
    grad.addColorStop(0, '#a9c878');
    grad.addColorStop(0.6, '#7fa652');
    grad.addColorStop(1, '#567a35');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, -s);
    g.bezierCurveTo(side * half * 1.5, -s * 1.02, side * half * 1.6, s * 1.02, 0, s);
    g.bezierCurveTo(side * gap * 2, s * 0.5, side * gap * 2, -s * 0.5, 0, -s);
    g.fill();
    g.shadowBlur = 0;
    for (let i = 0; i < 9; i++) chloroplast(g, rng, side * (half * 0.72 + rng.range(-0.1, 0.12) * s) , rng.range(-0.72, 0.72) * s, s * 0.085, [74, 122, 44]);
  }
  g.fillStyle = open > 0.3 ? '#15200f' : '#38491f';
  g.beginPath();
  g.ellipse(0, 0, Math.max(s * 0.026, gap * 0.95), s * 0.58, 0, 0, 7);
  g.fill();
  g.strokeStyle = 'rgba(232,242,190,.75)';
  g.lineWidth = s * 0.04;
  g.stroke();
  g.restore();
}

const PAINTERS: Record<MicroscopeView, (g: CanvasRenderingContext2D, size: number, rng: Rng, noise: Noise) => void> = {
  'stomata-closed': (g, n, rng, noise) => {
    tissue(g, n, noise, [206, 214, 150], [116, 122, 62], 7, 0.75);
    grid(rng, 4, (x, y) => stoma(g, rng, x * n, y * n, n * 0.055, 0.05));
  },
  'stomata-open': (g, n, rng, noise) => {
    tissue(g, n, noise, [178, 210, 142], [84, 122, 62], 7, 0.75);
    grid(rng, 4, (x, y) => stoma(g, rng, x * n, y * n, n * 0.06, 1));
  },
  'pale-chloroplasts': (g, n, rng, noise) => {
    tissue(g, n, noise, [236, 236, 190], [150, 152, 88], 4.6, 0.4);
    for (let i = 0; i < 420; i++) {
      const x = rng.next(), y = rng.next();
      if (cells(noise, x * 4.6, y * 4.6, 0.4).wall < 0.2) continue;
      chloroplast(g, rng, x * n, y * n, n * rng.range(0.012, 0.017), mix([205, 205, 110], [168, 186, 92], rng.next()));
    }
  },
  'torn-tissue': (g, n, rng, noise) => {
    const edge = (y: number) => 0.6 + 0.09 * noise.fbm(y * 4, 3) + 0.045 * noise.fbm(y * 17, 9) + 0.02 * noise.fbm(y * 60, 2);
    paint(g, n, (x, y) => {
      const c = cells(noise, x * 7, y * 7, 0.6);
      const d = edge(y) - x;
      const live = mix([92, 128, 62], [172, 202, 130], smoothstep(0.02, 0.12, c.wall));
      const hurt = mix([88, 58, 30], [176, 140, 82], smoothstep(0.02, 0.16, c.wall));
      const inside = mix(hurt, live, smoothstep(0.03, 0.13, d));
      const field: RGB = [238 + 6 * noise.fbm(x * 9, y * 9), 236, 222];
      return mix(field, inside, smoothstep(-0.004, 0.006, d));
    });
    g.lineCap = 'round';
    for (let i = 0; i < 34; i++) {
      const y = rng.next();
      const x = edge(y);
      g.strokeStyle = css(mix([122, 86, 44], [180, 160, 110], rng.next()), 0.8);
      g.lineWidth = n * rng.range(0.002, 0.006);
      g.beginPath();
      g.moveTo((x - 0.02) * n, y * n);
      g.quadraticCurveTo((x + rng.range(0.03, 0.08)) * n, (y + rng.range(-0.05, 0.05)) * n, (x + rng.range(0.04, 0.17)) * n, (y + rng.range(-0.09, 0.09)) * n);
      g.stroke();
    }
    for (let i = 0; i < 130; i++) {
      const y = rng.next(), x = rng.next() * (edge(y) - 0.12);
      if (x > 0) chloroplast(g, rng, x * n, y * n, n * 0.0085, [70, 116, 44]);
    }
  },
  'algae-cells': (g, n, rng, noise) => {
    paint(g, n, (x, y) => mix([198, 216, 178], [150, 186, 142], clamp(0.5 + noise.fbm(x * 5, y * 5) * 0.9)));
    for (let k = 0; k < 17; k++) {
      let x = rng.range(-0.1, 1.1), y = rng.range(-0.1, 1.1), a = rng.range(0, 6.28);
      const bend = rng.range(-0.05, 0.05), w = rng.range(0.017, 0.028);
      for (let i = 0; i < 38; i++) {
        g.save();
        g.translate(x * n, y * n);
        g.rotate(a);
        g.fillStyle = 'rgba(208,232,160,.82)';
        g.strokeStyle = 'rgba(52,88,34,.85)';
        g.lineWidth = n * 0.002;
        g.beginPath();
        g.roundRect(-w * 0.95 * n, (-w / 2) * n, w * 1.9 * n, w * n, w * 0.24 * n);
        g.fill();
        g.stroke();
        chloroplast(g, rng, -w * 0.4 * n, 0, w * 0.43 * n, [68, 134, 42]);
        chloroplast(g, rng, w * 0.42 * n, 0, w * 0.4 * n, [84, 148, 46]);
        g.restore();
        x += Math.cos(a) * w * 1.94;
        y += Math.sin(a) * w * 1.94;
        a += bend + rng.range(-0.07, 0.07);
      }
    }
    for (let k = 0; k < 85; k++) {
      const x = rng.next() * n, y = rng.next() * n, r = n * rng.range(0.008, 0.02);
      g.fillStyle = 'rgba(214,236,170,.75)';
      g.strokeStyle = 'rgba(58,96,38,.8)';
      g.lineWidth = n * 0.0017;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
      g.stroke();
      chloroplast(g, rng, x, y, r * 0.74, [62, 138, 48]);
    }
  },
  'root-stunted': (g, n, rng, noise) => {
    const mid = (y: number) => 0.47 + 0.05 * Math.sin(y * 3.1 + 0.6);
    paint(g, n, (x, y) => {
      const d = Math.abs(x - mid(y)) / 0.21;
      const field: RGB = [232, 228, 212];
      if (d > 1.02) return field;
      const c = cells(noise, x * 17, y * 5, 0.18);
      const core = smoothstep(0.36, 0.24, d);
      const flesh = mix([236, 218, 176], [196, 158, 108], core);
      const lit = mix(mix(flesh, [120, 84, 48], 0.5), flesh, smoothstep(0.02, 0.16, c.wall));
      return mix(mix(lit, [106, 76, 46], smoothstep(0.86, 1, d) * 0.8), field, smoothstep(1, 1.02, d));
    });
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const y = rng.next(), side = i % 2 ? 1 : -1, x = mid(y) + side * 0.2, len = rng.range(0.03, 0.085);
      g.strokeStyle = 'rgba(214,190,140,.95)';
      g.lineWidth = n * 0.011;
      g.beginPath();
      g.moveTo(x * n, y * n);
      g.quadraticCurveTo((x + side * len * 0.6) * n, (y + 0.01) * n, (x + side * len) * n, (y + rng.range(-0.03, 0.04)) * n);
      g.stroke();
    }
    for (let i = 0; i < 150; i++) {
      const y = rng.next(), side = rng.next() < 0.5 ? -1 : 1;
      grain(g, rng, (mid(y) + side * (0.2 + rng.gauss() * 0.012)) * n, y * n, n * rng.range(0.006, 0.018), mix([206, 206, 198], [250, 248, 238], rng.next()));
    }
  },
  'soil-crust': (g, n, rng, noise) => {
    paint(g, n, (x, y) => mix([92, 76, 56], [58, 46, 34], clamp(0.5 + noise.fbm(x * 8, y * 22) * 1.1)));
    for (let i = 0; i < 2300; i++) {
      const x = rng.next(), y = rng.next();
      const c = mix([124, 104, 76], [178, 160, 128], rng.next() ** 2);
      grain(g, rng, x * n, y * n, n * rng.range(0.007, 0.019), rng.next() < 0.06 ? [214, 206, 188] : c, 0.42);
    }
    g.strokeStyle = 'rgba(24,18,12,.75)';
    for (let i = 0; i < 5; i++) {
      let x = rng.range(-0.1, 0.8), y = rng.next();
      g.lineWidth = n * rng.range(0.003, 0.006);
      g.beginPath();
      g.moveTo(x * n, y * n);
      for (let k = 0; k < 9; k++) g.lineTo((x += rng.range(0.02, 0.06)) * n, (y += rng.range(-0.02, 0.02)) * n);
      g.stroke();
    }
  },
};

function grid(rng: Rng, k: number, f: (x: number, y: number) => void): void {
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) f((i + 0.5 + (j % 2) * 0.35 - 0.17 + rng.range(-0.14, 0.14)) / k, (j + 0.5 + rng.range(-0.14, 0.14)) / k);
}

function grain(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, r: number, color: RGB, flat = 0.8): void {
  const a = rng.range(-0.3, 0.3);
  const grad = g.createLinearGradient(x, y - r, x, y + r);
  grad.addColorStop(0, css(mix(color, [255, 250, 238], 0.28)));
  grad.addColorStop(1, css(mix(color, [20, 14, 8], 0.45)));
  g.fillStyle = grad;
  g.beginPath();
  for (let i = 0; i < 7; i++) {
    const t = (i / 7) * 6.283 + a, k = r * rng.range(0.75, 1.1);
    g.lineTo(x + Math.cos(t) * k, y + Math.sin(t) * k * flat);
  }
  g.closePath();
  g.fill();
}

const cache = new Map<MicroscopeView, HTMLCanvasElement>();

/** The slide as a sharp picture. The eyepiece adds blur, light and movement. */
export function slide(view: MicroscopeView, size = 560): HTMLCanvasElement {
  let c = cache.get(view);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = size;
    PAINTERS[view](c.getContext('2d')!, size, new Rng(view.length * 977 + 5), new Noise(view.length * 31 + 7));
    cache.set(view, c);
  }
  return c;
}
