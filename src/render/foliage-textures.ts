import * as THREE from 'three';
import { Rng } from '../core/rng';

/** Paints sprigs of leaves onto transparent cards. Trees are built from hundreds of these. */
type Painter = (g: CanvasRenderingContext2D, rng: Rng, size: number) => void;

function leafPath(g: CanvasRenderingContext2D, len: number, wid: number) {
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wid, -len * 0.25, wid * 0.9, -len * 0.7, 0, -len);
  g.bezierCurveTo(-wid * 0.9, -len * 0.7, -wid, -len * 0.25, 0, 0);
  g.closePath();
}

function leaf(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, angle: number, len: number, wid: number, hue: number, lobes = false) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  const light = rng.range(-7, 9);
  const grad = g.createLinearGradient(-wid, 0, wid, -len * 0.4);
  // Grey-green on purpose: the material multiplies the season's colour over it.
  grad.addColorStop(0, `hsl(${hue + rng.range(-5, 5)} 30% ${58 + light}%)`);
  grad.addColorStop(0.5, `hsl(${hue} 34% ${70 + light}%)`);
  grad.addColorStop(1, `hsl(${hue + 6} 28% ${50 + light}%)`);
  g.fillStyle = grad;
  if (lobes) {
    g.beginPath();
    g.moveTo(0, 0);
    const n = 4;
    for (const side of [1, -1]) {
      for (let k = 0; k <= n * 4; k++) {
        const t = side > 0 ? k / (n * 4) : 1 - k / (n * 4);
        const w = wid * Math.sin(Math.PI * Math.pow(t, 0.8)) * (0.78 + 0.22 * Math.cos(t * Math.PI * 2 * n));
        g.lineTo(side * w, -len * t);
      }
    }
    g.closePath();
  } else leafPath(g, len, wid);
  g.fill();
  g.strokeStyle = `hsl(${hue - 6} 34% 84% / .75)`;
  g.lineWidth = Math.max(1, wid * 0.09);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, -len * 0.94);
  g.stroke();
  g.lineWidth *= 0.45;
  for (let i = 1; i < 6; i++) {
    const t = i / 7;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(0, -len * t);
      g.lineTo(s * wid * 0.62 * Math.sin(Math.PI * t), -len * (t + 0.13));
      g.stroke();
    }
  }
  g.restore();
}

const twig = (g: CanvasRenderingContext2D, pts: number[][], width: number) => {
  g.strokeStyle = 'hsl(34 22% 40%)';
  g.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) {
    g.lineWidth = width * (1 - (i / pts.length) * 0.7);
    g.beginPath();
    g.moveTo(pts[i - 1][0], pts[i - 1][1]);
    g.lineTo(pts[i][0], pts[i][1]);
    g.stroke();
  }
};

function sprig(count: number, len: [number, number], ratio: number, hue: number, lobes: boolean): Painter {
  return (g, rng, S) => {
    const pts: number[][] = [];
    for (let i = 0; i <= 10; i++) pts.push([S / 2 + Math.sin(i * 0.5) * S * 0.03, S * 0.98 - (i / 10) * S * 0.72]);
    twig(g, pts, S * 0.014);
    for (const s of [-1, 1]) for (const f of [0.3, 0.55]) twig(g, [[S / 2, S * (0.98 - f)], [S / 2 + s * S * 0.17, S * (0.98 - f - 0.13)], [S / 2 + s * S * 0.27, S * (0.98 - f - 0.2)]], S * 0.009);
    for (let i = 0; i < count; i++) {
      const a = rng.range(-Math.PI, Math.PI);
      const r = Math.sqrt(rng.next()) * 0.36;
      const x = S * (0.5 + Math.cos(a) * r);
      const y = S * (0.5 + Math.sin(a) * r * 0.98 + 0.03);
      const l = S * rng.range(len[0], len[1]);
      leaf(g, rng, x, y, Math.atan2(x - S / 2, -(y - S * 0.85)) + rng.range(-0.6, 0.6), l, l * ratio, hue + rng.range(-8, 8), lobes);
    }
  };
}

const PAINTERS: Record<string, Painter> = {
  oak: sprig(54, [0.13, 0.2], 0.3, 92, true),
  birch: sprig(78, [0.08, 0.125], 0.42, 86, false),
  alder: sprig(56, [0.11, 0.16], 0.42, 104, false),
  shrub: sprig(92, [0.07, 0.12], 0.36, 98, false),
  willow: (g, rng, S) => {
    // A hanging strand: long narrow leaves down both sides.
    for (const cx of [0.3, 0.52, 0.72]) {
      const pts: number[][] = [];
      for (let i = 0; i <= 16; i++) pts.push([S * (cx + Math.sin(i * 0.35 + cx * 9) * 0.02), (i / 16) * S * 0.95]);
      twig(g, pts, S * 0.008);
      for (let i = 0; i < 46; i++) {
        const p = pts[Math.min(16, Math.floor((i / 46) * 17))];
        const s = i % 2 ? 1 : -1;
        const l = S * rng.range(0.1, 0.155) * (1 - (i / 46) * 0.35);
        leaf(g, rng, p[0], (i / 46) * S * 0.88 + rng.range(-3, 3), Math.PI - s * rng.range(0.22, 0.62), l, l * 0.125, 80 + rng.range(-6, 8));
      }
    }
  },
  pine: (g, rng, S) => {
    const pts: number[][] = [];
    for (let i = 0; i <= 8; i++) pts.push([S / 2, S * 0.98 - (i / 8) * S * 0.86]);
    twig(g, pts, S * 0.018);
    const branch = (x: number, y: number, a: number, L: number) => {
      const ex = x + Math.sin(a) * L;
      const ey = y - Math.cos(a) * L;
      twig(g, [[x, y], [ex, ey]], S * 0.008);
      for (let i = 0; i < 34; i++) {
        const t = i / 34;
        for (const s of [-1, 1]) {
          const na = a + s * rng.range(0.45, 0.85);
          const nl = S * rng.range(0.045, 0.07);
          g.strokeStyle = `hsl(${112 + rng.range(-10, 12)} 24% ${rng.range(38, 66)}%)`;
          g.lineWidth = S * 0.0045;
          g.beginPath();
          g.moveTo(x + (ex - x) * t, y + (ey - y) * t);
          g.lineTo(x + (ex - x) * t + Math.sin(na) * nl, y + (ey - y) * t - Math.cos(na) * nl);
          g.stroke();
        }
      }
    };
    branch(S / 2, S * 0.96, 0, S * 0.9);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) branch(S / 2, S * (0.92 - i * 0.115), s * rng.range(0.7, 0.95), S * (0.37 - i * 0.038));
  },
};

const cache = new Map<string, THREE.DataTexture>();

export function foliageTexture(kind: string, size = 512): THREE.DataTexture {
  const key = `${kind}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  PAINTERS[kind](g, new Rng(kind.length * 991 + kind.charCodeAt(0)), size);
  const image = g.getImageData(0, 0, size, size);
  const tex = fromPixels(image.data, size);
  cache.set(key, tex);
  return tex;
}

/** Spreads leaf colour under the transparent parts so edges do not turn dark at a distance. */
function fromPixels(px: Uint8ClampedArray, size: number): THREE.DataTexture {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] > 200) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
  }
  const data = new Uint8Array(px.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const d = ((size - 1 - y) * size + x) * 4;
      const a = px[s + 3] / 255;
      data[d] = px[s] * a + (r / n) * (1 - a);
      data[d + 1] = px[s + 1] * a + (g / n) * (1 - a);
      data[d + 2] = px[s + 2] * a + (b / n) * (1 - a);
      data[d + 3] = px[s + 3];
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}
