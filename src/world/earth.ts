import * as THREE from 'three';
import { lerp, smoothstep, type Noise } from '../core/noise';
import { Rng } from '../core/rng';
import type { Terrain } from '../render/terrain';

/** Cut and eroded ground, modelled finely enough to look at up close. */

type Colour = [number, number, number];
const rgb = (hex: string): Colour => new THREE.Color(hex).toArray() as Colour;
const blend = (a: Colour, b: Colour, t: number): Colour => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Builds a grid from a function of two shares. The function returns a point and its colour. */
function sheet(nu: number, nv: number, at: (u: number, v: number) => [THREE.Vector3, Colour]): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv);
  const p = g.attributes.position;
  const color = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [q, c] = at(p.getX(i) + 0.5, p.getY(i) + 0.5);
    p.setXYZ(i, q.x, q.y, q.z);
    color.set(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

const TOP = rgb('#5d4e3d'), BROWN = rgb('#978368'), DEEP = rgb('#7f6d57'), LIME = rgb('#f4e9cb'), TURF = rgb('#8d9a58');

/** The walls and floor of a square pit. Pale lime bands sit near the top of the brown soil. */
export function pitGeometry(terrain: Terrain, px: number, pz: number, turn: number): { walls: THREE.BufferGeometry; floor: number; rim: number; onWall: (u: number, depth: number) => THREE.Vector3 } {
  const n = terrain.noise;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const here = terrain.height(px, pz);
  const ground = (x: number, z: number) => terrain.height(px + x * cos + z * sin, pz - x * sin + z * cos) - here;
  const W = 1.05, D = 0.95, R = 0.28;
  // The outline runs along the left wall, the back wall and the right wall.
  const legs = [2 * D - R, 2 * W - 2 * R, 2 * D - R], bend = (Math.PI / 2) * R;
  const total = legs[0] + legs[1] + legs[2] + bend * 2;
  const outline = (u: number): { x: number; z: number; nx: number; nz: number } => {
    let s = u * total;
    if (s < legs[0]) return { x: -W, z: D - s, nx: -1, nz: 0 };
    s -= legs[0];
    if (s < bend) { const a = s / R; return { x: -W + R - Math.cos(a) * R, z: -D + R - Math.sin(a) * R, nx: -Math.cos(a), nz: -Math.sin(a) }; }
    s -= bend;
    if (s < legs[1]) return { x: -W + R + s, z: -D, nx: 0, nz: -1 };
    s -= legs[1];
    if (s < bend) { const a = s / R; return { x: W - R + Math.sin(a) * R, z: -D + R - Math.cos(a) * R, nx: Math.sin(a), nz: -Math.cos(a) }; }
    s -= bend;
    return { x: W, z: -D + R + s, nx: 1, nz: 0 };
  };
  const rim = Math.max(ground(-W - 0.9, -D), ground(W + 0.9, -D), ground(0, -D - 0.9)) + 0.03;
  const rough = (o: ReturnType<typeof outline>, y: number, amount: number) => amount * (n.n3(o.x * 3.2, y * 4.2, o.z * 3.2) * 0.07 + n.n3(o.x * 11, y * 16, o.z * 11) * 0.022 + n.n3(o.x * 38, y * 44, o.z * 38) * 0.007);
  const wall = (u: number, depth: number): THREE.Vector3 => {
    const o = outline(u), y = rim - depth;
    const lean = -0.1 * smoothstep(0, 1.1, depth) + rough(o, y, 1);
    return new THREE.Vector3(o.x + o.nx * lean, y, o.z + o.nz * lean);
  };
  const deepest = rim + 0.12;
  const colour = (u: number, d: number): Colour => {
    const o = outline(u);
    const w = d + n.n3(o.x * 2.3, 4, o.z * 2.3) * 0.045 + n.n3(o.x * 9, 9, o.z * 9) * 0.014;
    let c = blend(TOP, BROWN, smoothstep(0.1, 0.18, w));
    c = blend(c, DEEP, smoothstep(0.55, 0.95, w));
    const grit = 0.72 + 0.5 * n.n3(o.x * 24, d * 30, o.z * 24);
    const band = Math.max(smoothstep(0.045, 0.02, Math.abs(w - 0.25)), smoothstep(0.03, 0.012, Math.abs(w - 0.4)) * 0.85, smoothstep(0.02, 0.008, Math.abs(w - 0.5)) * 0.5);
    return blend(c, LIME, Math.min(1, band * grit));
  };
  const walls = sheet(260, 120, (u, v) => {
    if (v < 0.72) {
      const depth = (1 - v / 0.72) * deepest;
      return [wall(u, depth), colour(u, depth)];
    }
    // Trampled turf folds over the edge and meets the ground outside.
    const s = (v - 0.72) / 0.28, o = outline(u), top = wall(u, 0);
    const out = s * 1.55;
    const x = top.x + o.nx * out, z = top.z + o.nz * out;
    const y = lerp(rim, Math.max(ground(x, z), rim - 0.35), smoothstep(0, 0.75, s)) + 0.035 * Math.sin(Math.min(1, s * 1.5) * Math.PI) - 0.09 * smoothstep(0.7, 1, s) + 0.02 * n.n2(x * 7, z * 7);
    return [new THREE.Vector3(x, y, z), blend(TOP, TURF, smoothstep(0.05, 0.4, s + n.n2(x * 6, z * 6) * 0.2))];
  });
  return { walls, floor: -0.06, rim, onWall: wall };
}

export interface Bank {
  geometry: THREE.BufferGeometry;
  /** A point on the open face. `along` is metres from the middle and `up` runs from foot to lip. */
  face: (along: number, up: number, out?: number) => THREE.Vector3;
  height: number;
}

/** A bank the stream has cut away, with an overhanging lip. */
export function bankGeometry(n: Noise): Bank {
  const HALF = 3.1, H = 1.5;
  const size = (x: number) => smoothstep(HALF, 1.25, Math.abs(x)) * (0.94 + 0.1 * n.n2(x * 0.9, 2));
  const face = (x: number, up: number, out = 0): THREE.Vector3 => {
    const e = size(x);
    const y = -0.5 + (H * e + 0.5) * up;
    const hollow = -0.36 * Math.sin(Math.min(1, up * 1.06) * Math.PI) + 0.12 * smoothstep(0.82, 1, up);
    const z = 0.35 - 0.62 * up * e + hollow * e + n.n3(x * 1.4, y * 1.7, 1) * 0.16 + n.n3(x * 5, y * 6, 5) * 0.05 + n.n3(x * 19, y * 23, 9) * 0.014 - (1 - e) * 0.3;
    return new THREE.Vector3(x, y, z + out);
  };
  const geometry = sheet(300, 170, (u, v) => {
    const x = (u - 0.5) * 2 * HALF;
    if (v < 0.56) {
      const up = v / 0.56, q = face(x, up);
      const w = up + n.n2(x * 2.2, 7) * 0.06;
      let c = blend(DEEP, BROWN, smoothstep(0.1, 0.55, w));
      c = blend(c, TOP, smoothstep(0.74, 0.86, w));
      const seep = smoothstep(0.55, 0.8, 0.5 + n.n3(x * 3, q.y * 1.1, 3)) * smoothstep(0.85, 0.5, up);
      return [q, blend(blend(c, LIME, seep * 0.55), TURF, smoothstep(0.955, 1, w))];
    }
    const s = (v - 0.56) / 0.44, lip = face(x, 1);
    const back = s * 4.6;
    const y = lip.y * (1 - smoothstep(0.12, 1, s)) - 0.55 * smoothstep(0.55, 1, s) + 0.05 * Math.sin(Math.min(1, s * 6) * Math.PI) + 0.07 * n.n2(x * 1.4, back * 1.4) * smoothstep(0, 0.15, s);
    return [new THREE.Vector3(x, y, lip.z - back), TURF];
  });
  return { geometry, face, height: H };
}

/** A shallow spring basin that blends into the ground around it. Returns its floor height at a distance from the middle. */
export function basinGeometry(terrain: Terrain, px: number, pz: number): { geometry: THREE.BufferGeometry; lip: number; floor: (r: number) => number } {
  const n = terrain.noise;
  const here = terrain.height(px, pz);
  const lip = terrain.height(px + 1.95, pz) - here;
  const floor = (r: number) => 0.06 + (lip - 0.05) * smoothstep(0.28, 1.12, r) ** 1.35;
  const SAND = rgb('#c9bb98');
  const geometry = sheet(140, 60, (u, v) => {
    const a = u * Math.PI * 2, r = v * 2.1;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const inside = floor(Math.min(r, 1.3)) + 0.02 * n.n2(x * 3, z * 3);
    const y = lerp(inside, terrain.height(px + x, pz + z) - here - 0.05 * smoothstep(1.9, 2.1, r) + 0.03 * smoothstep(2.1, 1.7, r), smoothstep(1.2, 1.85, r));
    return [new THREE.Vector3(x, y, z), blend(SAND, rgb('#a08d6c'), smoothstep(0.9, 1.3, r))];
  });
  return { geometry, lip, floor };
}

/** A root that tapers and twists along a list of points. */
export function rootGeometry(points: THREE.Vector3[], radius: number, seed: number, taper = 0.86): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const rng = new Rng(seed);
  const phase = rng.range(0, 6);
  const g = new THREE.TubeGeometry(curve, Math.max(14, points.length * 12), radius, radius > 0.02 ? 16 : 7);
  const p = g.attributes.position, uv = g.attributes.uv;
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = uv.getX(i), around = uv.getY(i) * Math.PI * 2;
    curve.getPointAt(t, c);
    const s = (1 - taper * t ** 1.25) * (1 + 0.13 * Math.sin(around * 3 + t * 9 + phase) + 0.1 * Math.sin(t * 26 + phase));
    p.setXYZ(i, c.x + (p.getX(i) - c.x) * s, c.y + (p.getY(i) - c.y) * s, c.z + (p.getZ(i) - c.z) * s);
    uv.setXY(i, uv.getY(i) * 1.2, t * 1.6);
  }
  g.computeVertexNormals();
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(new Float32Array(p.count), 1));
  return g;
}
