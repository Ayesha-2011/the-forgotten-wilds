import * as THREE from 'three';

/** Signed distance shapes and a mesher that turns them into smooth, dense surfaces. */
export type Sdf = (x: number, y: number, z: number) => number;
export type V3 = [number, number, number];

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const ball = (c: V3, r: number): Sdf => (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;

/** Ellipsoid, close enough to a true distance for meshing. */
export const egg = (c: V3, r: V3): Sdf => (x, y, z) => {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};

/** Cone with round ends between two points. */
export const limb = (a: V3, b: V3, ra: number, rb: number, squash = 1): Sdf => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const len = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len));
    return Math.hypot(px - bx * t, py - by * t, (pz - bz * t) / squash) - (ra + (rb - ra) * t);
  };
};

export const block = (c: V3, h: V3, r: number): Sdf => (x, y, z) => {
  const qx = Math.abs(x - c[0]) - h[0] + r, qy = Math.abs(y - c[1]) - h[1] + r, qz = Math.abs(z - c[2]) - h[2] + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};

export const blend = (k: number, ...parts: Sdf[]): Sdf => (x, y, z) => {
  let d = parts[0](x, y, z);
  for (let i = 1; i < parts.length; i++) d = smin(d, parts[i](x, y, z), k);
  return d;
};
export const cut = (a: Sdf, b: Sdf, k = 0.01): Sdf => (x, y, z) => smax(a(x, y, z), -b(x, y, z), k);
export const both = (a: Sdf, b: Sdf, k = 0.01): Sdf => (x, y, z) => smax(a(x, y, z), b(x, y, z), k);
export const mirror = (a: Sdf): Sdf => (x, y, z) => a(Math.abs(x), y, z);
export const grow = (a: Sdf, r: number): Sdf => (x, y, z) => a(x, y, z) - r;

/** Surface nets: one vertex per cell the surface crosses, joined into quads. */
export function meshSdf(f: Sdf, min: V3, max: V3, step: number): THREE.BufferGeometry {
  const nx = Math.ceil((max[0] - min[0]) / step) + 1;
  const ny = Math.ceil((max[1] - min[1]) / step) + 1;
  const nz = Math.ceil((max[2] - min[2]) / step) + 1;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const d = new Float32Array(nx * ny * nz).fill(1);
  // Coarse pass first: skip blocks that are far from the surface.
  const B = 4;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(min[0] + (i + B / 2) * step, min[1] + (j + B / 2) * step, min[2] + (k + B / 2) * step);
    const far = Math.abs(c) > step * B * 1.35;
    for (let kk = k; kk < Math.min(nz, k + B); kk++) for (let jj = j; jj < Math.min(ny, j + B); jj++) for (let ii = i; ii < Math.min(nx, i + B); ii++) {
      d[at(ii, jj, kk)] = far ? c : f(min[0] + ii * step, min[1] + jj * step, min[2] + kk * step);
    }
  }
  const index = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      v[c] = d[at(i + CORNERS[c][0], j + CORNERS[c][1], k + CORNERS[c][2])];
      if (v[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * t;
      sy += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * t;
      sz += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * t;
      n++;
    }
    index[at(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + sx / n) * step, min[1] + (j + sy / n) * step, min[2] + (k + sz / n) * step);
  }
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) idx.push(a, c, b, a, e, c);
    else idx.push(a, b, c, a, c, e);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = d[at(i, j, k)] < 0;
    if (s !== d[at(i + 1, j, k)] < 0) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], !s);
    if (s !== d[at(i, j + 1, k)] < 0) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], !s);
    if (s !== d[at(i, j, k + 1)] < 0) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], !s);
  }
  const g = new THREE.BufferGeometry();
  // Slide vertices onto the exact surface and read smooth normals from the field.
  const nor = new Float32Array(pos.length);
  const e = step * 0.5;
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i], y = pos[i + 1], z = pos[i + 2];
    // Four samples at the corners of a tetrahedron give the gradient and the value.
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), h = f(x + e, y + e, z + e);
    let gx = a - b - c + h, gy = -a - b + c + h, gz = -a + b - c + h;
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    const q = Math.max(-step, Math.min(step, (a + b + c + h) / 4)) * 0.8;
    x -= gx * q; y -= gy * q; z -= gz * q;
    pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
    nor[i] = gx; nor[i + 1] = gy; nor[i + 2] = gz;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
