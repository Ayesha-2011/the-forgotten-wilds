import * as THREE from 'three';
import { clamp } from '../core/noise';
import { JOINTS } from './body';

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const;
export type BoneName = (typeof BONES)[number];
export const PARENT: Record<BoneName, BoneName | null> = {
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', upperArmL: 'chest', foreArmL: 'upperArmL', handL: 'foreArmL', upperArmR: 'chest', foreArmR: 'upperArmR', handR: 'foreArmR',
  thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR',
};

export const joint = (name: BoneName): THREE.Vector3 => {
  const right = name.endsWith('R');
  const p = JOINTS[(right ? `${name.slice(0, -1)}L` : name) as keyof typeof JOINTS];
  return new THREE.Vector3(right ? -p[0] : p[0], p[1], p[2]);
};

/** Bone segments used for skin weights: start, end and body radius. */
const SEGMENTS: [BoneName, THREE.Vector3, THREE.Vector3, number][] = BONES.map((name) => {
  const a = joint(name);
  const side = name.endsWith('R') ? -1 : 1;
  const ends: Partial<Record<string, [number, number, number]>> = {
    hips: [0, 0.99, 0], spine: [0, 1.17, 0], chest: [0, 1.4, 0], neck: [0, 1.53, -0.005], head: [0, 1.74, 0], hand: [0.44, 0.86, 0.035], foot: [0.116, 0.04, 0.13],
  };
  const base = name.replace(/[LR]$/, '');
  const child: Partial<Record<string, BoneName>> = { upperArm: `foreArm${name.slice(-1)}` as BoneName, foreArm: `hand${name.slice(-1)}` as BoneName, thigh: `shin${name.slice(-1)}` as BoneName, shin: `foot${name.slice(-1)}` as BoneName };
  const e = ends[base];
  const b = e ? new THREE.Vector3(e[0] * side, e[1], e[2]) : joint(child[base]!);
  const radius = { hips: 0.1, spine: 0.11, chest: 0.12, neck: 0.045, head: 0.08, upperArm: 0.05, foreArm: 0.04, hand: 0.02, thigh: 0.075, shin: 0.052, foot: 0.04 }[base]!;
  return [name, a, b, radius];
});

/** Skin weights from the distance to each bone, sharper far from the joints. */
export function weigh(g: THREE.BufferGeometry, rigid?: BoneName): void {
  const p = g.attributes.position;
  const idx = new Uint16Array(p.count * 4);
  const wgt = new Float32Array(p.count * 4);
  const v = new THREE.Vector3(), ab = new THREE.Vector3(), ap = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    if (rigid) {
      idx[i * 4] = BONES.indexOf(rigid);
      wgt[i * 4] = 1;
      continue;
    }
    v.fromBufferAttribute(p, i);
    const list: [number, number][] = [];
    SEGMENTS.forEach(([name, a, b, r], k) => {
      if (/(thigh|shin|foot)[LR]/.test(name) && (name.endsWith('L') ? v.x < -0.03 : v.x > 0.03)) return;
      if (/(Arm|hand)[LR]/.test(name) && (name.endsWith('L') ? v.x < 0.1 : v.x > -0.1)) return;
      ab.subVectors(b, a);
      ap.subVectors(v, a);
      const t = clamp(ap.dot(ab) / ab.lengthSq());
      list.push([k, Math.max(0, ap.addScaledVector(ab, -t).length() - r)]);
    });
    list.sort((a, b) => a[1] - b[1]);
    let sum = 0;
    const top = list.slice(0, 4).map(([k, d]) => { const w = Math.exp(-(d - list[0][1]) / 0.021); sum += w; return [k, w] as const; });
    top.forEach(([k, w], j) => { idx[i * 4 + j] = k; wgt[i * 4 + j] = w / sum; });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4));
}
