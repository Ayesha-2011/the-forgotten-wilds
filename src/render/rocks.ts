import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rgb } from '../core/color';
import { Noise } from '../core/noise';
import { Rng } from '../core/rng';
import { rgb } from './color';
import { blend, dim, Sculpt } from './sculpt';

/** Cuts a ball with a few random planes, which leaves broad faces like broken stone. */
function chipped(seed: number, detail: number, flat: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const planes = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(rng.gauss(), rng.gauss() * 0.7, rng.gauss()).normalize(), d: rng.range(0.6, 0.9) }));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const q of planes) {
      const over = v.dot(q.n) - q.d;
      if (over > 0) v.addScaledVector(q.n, -over);
    }
    p.setXYZ(i, v.x, v.y * flat, v.z);
  }
  return g;
}

/** Shares corners between faces, so light rolls over the edges. */
function softened(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const soft = mergeVertices(g, 1e-3);
  soft.computeVertexNormals();
  g.dispose();
  return soft;
}

/** A stone as a plain geometry, for scattering in numbers. */
export function rockGeometry(seed: number, detail: number, flat = 0.72): THREE.BufferGeometry {
  return softened(chipped(seed, detail, flat));
}

/** A stone for the landscape, with moss on the parts that face up. */
export function rockModel(seed: number, detail: number, stone: string, moss: number, mossColor: string): Sculpt {
  const s = new Sculpt(), g = softened(chipped(seed, detail, 0.78)), p = g.attributes.position, q = g.attributes.normal, base = rgb(stone), green = rgb(mossColor), n = new Noise(seed);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = q.getY(i);
    const patch = up * 0.8 + n.n3(x * 1.3, y, z * 1.3) * 0.45, edge = 1.05 - moss * 0.7;
    const color: Rgb = blend(dim(base, 0.84 + 0.2 * up + n.n3(x * 3, y * 3, z * 3) * 0.08), green, (patch - edge) * 5 + 0.5);
    s.corner([x, y, z], color, [0, 0, 0], { facing: [q.getX(i), up, q.getZ(i)] });
  }
  s.idx.push(...Array.from(g.index!.array));
  g.dispose();
  return s;
}

/** A fallen trunk with pale cut ends. */
export function logModel(seed: number, length: number, radius: number, mossColor: string): Sculpt {
  const s = new Sculpt(), n = new Noise(seed), rows = 9, sides = 14;
  const bark = rgb('#7d6148'), pale = rgb('#d9b98a'), green = rgb(mossColor);
  const at = (i: number): [number, number, number] => [(i / rows - 0.5) * length, Math.sin((i / rows) * 3) * 0.06, 0];
  const size = (i: number) => radius * (1 - (i / rows) * 0.25) * (1 + 0.12 * n.n2(i * 0.9, 3));
  s.limb(Array.from({ length: rows + 1 }, (_, i) => at(i)), Array.from({ length: rows + 1 }, (_, i) => size(i)), sides, (i, j) => {
    const up = Math.sin((j / sides) * Math.PI * 2 + i * 0.35 + 1.57);
    return up > 0.3 && n.n2(i * 0.7, j) > -0.2 ? green : blend(bark, dim(bark, 0.7), ((i * 3 + j * 5) % 4) / 4);
  });
  for (const i of [0, rows]) {
    const m = at(i), out = i ? 0.004 : -0.004, first = s.pos.length / 3;
    const face: [number, number, number] = [out, 0, 0];
    s.corner([m[0] + out, m[1], m[2]], pale, m, { facing: face });
    for (let j = 0; j < sides; j++) { const a = (j / sides) * Math.PI * 2; s.corner([m[0] + out, m[1] + Math.cos(a) * size(i) * 0.9, Math.sin(a) * size(i) * 0.9], dim(pale, 0.82), m, { facing: face }); }
    for (let j = 0; j < sides; j++) s.idx.push(first, first + 1 + j, first + 1 + ((j + 1) % sides));
  }
  return s;
}
