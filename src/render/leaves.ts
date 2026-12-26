import * as THREE from 'three';
import { Rng } from '../core/rng';

/** Pictures of leafy twigs, four to a sheet: broad leaves, hanging willow, pine and small leaves. */
export type LeafCell = 0 | 1 | 2 | 3;

const CELL = 256;
let sheet: THREE.DataTexture | null = null;

/** Red holds light and dark, alpha holds the outline. The colour comes from the tree. */
export function leafSheet(): THREE.DataTexture {
  if (sheet) return sheet;
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = CELL * 2;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  const mask = make(), tone = make();
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, CELL * 2, CELL * 2);
  tone.fillStyle = '#c4c4c4';
  tone.fillRect(0, 0, CELL * 2, CELL * 2);
  const rng = new Rng(31);
  const leaf = (x: number, y: number, angle: number, length: number, width: number, shade: number) => {
    for (const g of [mask, tone]) {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      const half = (side: number, color: string) => {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(length * 0.25, width * side, length * 0.7, width * side * 0.9, length, 0);
        g.closePath();
        g.fill();
      };
      const v = (k: number) => { const n = Math.round(255 * Math.min(1, k)); return `rgb(${n},${n},${n})`; };
      half(0.62, g === mask ? '#fff' : v(shade));
      half(-0.62, g === mask ? '#fff' : v(shade * 0.86));
      g.restore();
    }
  };
  const stem = (points: [number, number][], width: number, shade: string) => {
    for (const g of [mask, tone]) {
      g.strokeStyle = g === mask ? '#fff' : shade;
      g.lineWidth = width;
      g.lineCap = 'round';
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  };
  // Broad leaves fan out from the middle. The ones drawn last are the brightest.
  const fan = (ox: number, n: number, length: number, width: number, spread: number, oy: number) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + rng.range(-0.3, 0.3), r = spread * Math.sqrt(1 - i / n) * CELL;
      const size = length * rng.range(0.8, 1.15);
      const x = ox + CELL / 2 + Math.cos(a) * r, y = oy + CELL / 2 + Math.sin(a) * r;
      leaf(x - Math.cos(a) * size * 0.35, y - Math.sin(a) * size * 0.35, a + rng.range(-0.6, 0.6), size, size * width, 0.62 + 0.36 * (i / n) + rng.range(-0.06, 0.06));
    }
  };
  fan(0, 30, 74, 0.62, 0.3, 0);
  fan(CELL, 58, 46, 0.7, 0.36, CELL);
  // Willow: thin strands with narrow leaves pointing down.
  for (let s = 0; s < 7; s++) {
    const x0 = CELL + 26 + s * 34, end = CELL * rng.range(0.74, 0.97), bend = rng.range(-12, 12);
    const at = (t: number): [number, number] => [x0 + bend * t * t, 4 + (end - 4) * t];
    stem([0, 0.25, 0.5, 0.75, 1].map(at), 2.4, '#8a8a8a');
    for (let i = 0; i < 24; i++) {
      const [x, y] = at(i / 24), side = i % 2 ? 1 : -1;
      if (y + 30 < CELL - 4) leaf(x, y, Math.PI / 2 - side * rng.range(0.35, 0.75), rng.range(26, 36), 9, 0.68 + rng.next() * 0.32);
    }
  }
  // Pine: a bough from its base at the bottom, needles on both sides.
  stem([[CELL / 2, CELL * 2 - 6], [CELL / 2, CELL + 14]], 5, '#6a6a6a');
  for (let i = 0; i < 70; i++) {
    const t = i / 70, y = CELL * 2 - 14 - t * (CELL - 34), side = i % 2 ? 1 : -1, long = 100 * Math.sin((0.22 + t * 0.74) * Math.PI) + 14;
    leaf(CELL / 2, y, side > 0 ? -0.62 + rng.range(-0.12, 0.12) : Math.PI + 0.62 + rng.range(-0.12, 0.12), long, 9, 0.6 + rng.next() * 0.4);
  }
  const N = CELL * 2, a = mask.getImageData(0, 0, N, N).data, b = tone.getImageData(0, 0, N, N).data;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const from = ((N - 1 - y) * N + x) * 4, to = (y * N + x) * 4;
    data[to] = data[to + 1] = data[to + 2] = b[from];
    data[to + 3] = a[from];
  }
  sheet = new THREE.DataTexture(data, N, N);
  sheet.magFilter = THREE.LinearFilter;
  sheet.minFilter = THREE.LinearMipmapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.anisotropy = 2;
  sheet.needsUpdate = true;
  sheet.userData.shared = true;
  return sheet;
}

/** Corner of a picture on the sheet. Row 0 of the painting is at the top. */
export const cellUv = (cell: LeafCell, u: number, v: number): [number, number] => [((cell === 1 || cell === 3 ? 1 : 0) + u) / 2, ((cell === 0 || cell === 1 ? 1 : 0) + v) / 2];
