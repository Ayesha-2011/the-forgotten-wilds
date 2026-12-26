import * as THREE from 'three';
import type { Rgb } from '../core/color';
import { Rng } from '../core/rng';
import { rgb } from './color';
import { GLSL_SHARE } from './scatter';
import { blend, dim } from './sculpt';
import { wild } from './shared';

export type FlowerKind = 'daisy' | 'knapweed' | 'poppy' | 'bell' | 'buttercup' | 'clover' | 'cowparsley';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Assembles small plants from flat leaves, stars and beads. Colours are painted on the corners. */
class PlantBuilder {
  private readonly pos: number[] = [];
  private readonly tint: number[] = [];
  private readonly idx: number[] = [];

  corner(p: THREE.Vector3, c: Rgb, sway: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.tint.push(...c.map((v) => Math.sqrt(Math.min(1, v)) * 255), Math.min(1, sway) * 255);
    return this.pos.length / 3 - 1;
  }

  face(...corners: number[]): void {
    for (let i = 2; i < corners.length; i++) this.idx.push(corners[0], corners[i - 1], corners[i]);
  }

  /** A blade that bends over. `rise` is its height and `out` how far the tip leans. */
  blade(foot: THREE.Vector3, turn: number, rise: number, out: number, width: number, root: Rgb, tip: Rgb, rows: number, flex = 1): void {
    const dir = V(Math.cos(turn), 0, Math.sin(turn)), side = V(-dir.z, 0, dir.x);
    let last: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, mid = foot.clone().addScaledVector(dir, out * t * t).addScaledVector(UP, rise * (t - 0.28 * t * t * Math.min(1, out / rise)));
      const c = blend(root, tip, t), w = (width / 2) * (i === rows ? 0 : 1 - 0.35 * t), s = t * t * flex;
      const now = i === rows ? [this.corner(mid, c, s)] : [this.corner(mid.clone().addScaledVector(side, w), c, s), this.corner(mid.clone().addScaledVector(side, -w), dim(c, 0.88), s)];
      if (i) this.face(last[0], last[1], ...(now.length === 2 ? [now[1], now[0]] : now));
      last = now;
    }
  }

  /** Petals around a middle, tilted by `cup`. */
  star(at: THREE.Vector3, petals: number, length: number, width: number, cup: number, inner: Rgb, outer: Rgb, sway: number, turn = 0): void {
    const m = this.corner(at, inner, sway);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2 + turn, d = V(Math.cos(a), 0, Math.sin(a)), s = V(-d.z, 0, d.x);
      const p = (k: number, w: number) => at.clone().addScaledVector(d, length * k).addScaledVector(s, width * w).addScaledVector(UP, length * k * cup);
      this.face(m, this.corner(p(0.62, 0.5), outer, sway), this.corner(p(1, 0), blend(outer, [1, 1, 1], 0.25), sway), this.corner(p(0.62, -0.5), dim(outer, 0.86), sway));
    }
  }

  /** An eight-sided bead, lighter on top. */
  bead(at: THREE.Vector3, r: number, h: number, color: Rgb, sway: number): void {
    const top = this.corner(at.clone().addScaledVector(UP, h), blend(color, [1, 1, 1], 0.28), sway), low = this.corner(at.clone().addScaledVector(UP, -h * 0.5), dim(color, 0.6), sway);
    const ring = Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * Math.PI * 2; return this.corner(at.clone().add(V(Math.cos(a) * r, h * 0.15, Math.sin(a) * r)), i % 2 ? color : dim(color, 0.85), sway); });
    ring.forEach((c, i) => { this.face(top, ring[(i + 1) % 5], c); this.face(low, c, ring[(i + 1) % 5]); });
  }

  /** A round-ended rod, for reed heads. */
  spindle(at: THREE.Vector3, r: number, h: number, color: Rgb, sway: number): void {
    const rows = [[0, 0.3], [0.08, 1], [0.92, 1], [1, 0.3]].map(([t, w]) => Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return this.corner(at.clone().add(V(Math.cos(a) * r * w, h * t, Math.sin(a) * r * w)), dim(color, 0.7 + 0.3 * Math.sin(a) + 0.25 * t), sway); }));
    for (let j = 1; j < rows.length; j++) for (let i = 0; i < 6; i++) this.face(rows[j - 1][i], rows[j][i], rows[j][(i + 1) % 6], rows[j - 1][(i + 1) % 6]);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aTint', new THREE.Uint8BufferAttribute(this.tint, 4, true));
    g.setIndex(this.idx);
    return g;
  }
}

/** A tuft of grass. Colour comes from the ground, so only the height is painted. */
export function tuftGeometry(blades: number): THREE.BufferGeometry {
  const rng = new Rng(4), b = new PlantBuilder();
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rng.range(-0.5, 0.5), r = rng.range(0.03, 0.1);
    b.blade(V(Math.cos(a) * r, -0.04, Math.sin(a) * r), a + rng.range(-0.6, 0.6), rng.range(0.75, 1.1), rng.range(0.16, 0.5), 0.12, [0, 0, 0], [1, 1, 1], blades > 3 ? 2 : 1);
  }
  return b.build();
}

export function fernGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed), b = new PlantBuilder(), root = rgb('#2f6a35'), tip = rgb('#86c04f');
  const fronds = 8;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rng.range(-0.2, 0.2), L = rng.range(0.55, 0.75), rise = rng.range(0.38, 0.55);
    const d = V(Math.cos(a), 0, Math.sin(a)), s = V(-d.z, 0, d.x);
    const mid = (t: number) => d.clone().multiplyScalar(L * t).addScaledVector(UP, rise * (1.9 * t - 1.55 * t * t));
    // Leaflets are paired triangles that shrink toward the tip.
    for (let q = 0; q < 6; q++) {
      const t = 0.14 + q * 0.145, w = 0.2 * Math.sin((0.3 + t * 0.7) * Math.PI) + 0.03, c = blend(root, tip, t), sw = t * 0.5;
      for (const k of [-1, 1]) b.face(b.corner(mid(t - 0.03), dim(c, 0.8), sw), b.corner(mid(t + 0.02).addScaledVector(s, w * k).addScaledVector(UP, -0.03), c, sw), b.corner(mid(Math.min(1, t + 0.15)), c, sw));
    }
  }
  return b.build();
}

export function reedGeometry(seed: number, cattail: boolean): THREE.BufferGeometry {
  const rng = new Rng(seed), b = new PlantBuilder(), root = rgb('#46703a'), tip = rgb('#b6c667');
  for (let i = 0; i < 8; i++) {
    const a = rng.range(0, 6.28), r = rng.range(0.02, 0.2);
    b.blade(V(Math.cos(a) * r, -0.1, Math.sin(a) * r), rng.range(0, 6.28), rng.range(1.2, 1.9), rng.range(0.15, 0.6), 0.055, root, tip, 3, 0.5);
  }
  for (let i = 0; i < (cattail ? 3 : 0); i++) {
    const a = i * 2.1, x = Math.cos(a) * 0.1, z = Math.sin(a) * 0.1, h = rng.range(1.5, 1.9);
    b.blade(V(x, -0.1, z), a, h + 0.35, 0.02, 0.03, root, rgb('#c9b06a'), 2, 0.4);
    b.spindle(V(x, h - 0.12, z), 0.04, 0.26, rgb('#8a5632'), 0.35);
  }
  return b.build();
}

export function lilyGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed), b = new PlantBuilder(), green = rgb('#4f9a4a'), rim = rgb('#8dc65a');
  const pads: [number, number, number][] = [[0, 0, 0.3], [0.42, 0.16, 0.2], [-0.2, 0.42, 0.23]];
  for (const [x, z, r] of pads) {
    const m = b.corner(V(x, 0.012, z), green, 0), turn = rng.range(0, 6.28), n = 9;
    const ring = Array.from({ length: n }, (_, i) => { const a = turn + 0.25 + (i / (n - 1)) * (Math.PI * 2 - 0.5); return b.corner(V(x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r), i % 2 ? rim : green, 0); });
    for (let i = 1; i < n; i++) b.face(m, ring[i], ring[i - 1]);
  }
  if (seed % 2) {
    b.star(V(0.02, 0.05, 0.02), 7, 0.15, 0.07, 0.35, rgb('#f7c948'), rgb('#f5a8c6'), 0);
    b.star(V(0.02, 0.07, 0.02), 6, 0.1, 0.055, 0.9, rgb('#f7c948'), rgb('#fbd3e1'), 0, 0.4);
  }
  return b.build();
}

export function mushroomGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed), b = new PlantBuilder(), cap = rgb(seed % 2 ? '#d9512f' : '#c98a4a');
  for (let i = 0; i < 3; i++) {
    const a = i * 2.2, x = Math.cos(a) * 0.09 * i, z = Math.sin(a) * 0.09 * i, h = rng.range(0.09, 0.15) * (1 - i * 0.2);
    b.blade(V(x, -0.02, z), a, h + 0.03, 0.001, 0.05, rgb('#f0e6d0'), rgb('#f0e6d0'), 1, 0);
    b.blade(V(x, -0.02, z), a + 1.57, h + 0.03, 0.001, 0.05, rgb('#e2d5ba'), rgb('#e2d5ba'), 1, 0);
    b.bead(V(x, h, z), 0.07 * (1 - i * 0.18), 0.05, cap, 0);
  }
  return b.build();
}

const HEAD = { daisy: 0.42, knapweed: 0.5, poppy: 0.46, bell: 0.42, buttercup: 0.33, clover: 0.2, cowparsley: 0.82 };

/** Flowers are a little larger than life, so a meadow reads as colour from a distance. */
export function flowerGeometry(kind: FlowerKind, seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed), b = new PlantBuilder(), green = rgb('#5f8f3c'), pale = rgb('#9cc158');
  const stems = kind === 'cowparsley' ? 1 : kind === 'clover' ? 4 : 3;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * 6.28 + rng.range(-0.5, 0.5), r = stems > 1 ? rng.range(0.06, 0.15) : 0, h = HEAD[kind] * rng.range(0.78, 1.12);
    const foot = V(Math.cos(a) * r, -0.03, Math.sin(a) * r), lean = rng.range(0.02, 0.09);
    b.blade(foot, a, h + 0.03, lean, 0.022, green, pale, 1, 0.5);
    b.blade(foot, a + 1.9, h * 0.45, h * 0.34, 0.045, green, pale, 1, 0.25);
    b.blade(foot, a - 1.7, h * 0.36, h * 0.4, 0.045, green, pale, 1, 0.25);
    const top = foot.clone().add(V(Math.cos(a) * lean, h * (1 - 0.28 * Math.min(1, lean / h)), Math.sin(a) * lean)), w = 0.5;
    if (kind === 'daisy') {
      b.star(top, 8, 0.075, 0.042, 0.12, rgb('#f3ead2'), rgb('#fffaf0'), w);
      b.bead(top.clone().add(V(0, 0.004, 0)), 0.024, 0.016, rgb('#f2b21f'), w);
    } else if (kind === 'knapweed') {
      b.bead(top.clone().add(V(0, -0.02, 0)), 0.024, 0.03, rgb('#56603a'), w);
      b.star(top, 7, 0.062, 0.032, 0.75, rgb('#8c3f9a'), rgb('#c868c4'), w);
      b.star(top.clone().add(V(0, 0.008, 0)), 5, 0.04, 0.026, 1.5, rgb('#7b3590'), rgb('#b557b6'), w, 0.5);
    } else if (kind === 'poppy') {
      b.star(top, 5, 0.085, 0.1, 0.62, rgb('#7e1712'), rgb('#ee4b2b'), w);
      b.bead(top.clone().add(V(0, 0.012, 0)), 0.02, 0.018, rgb('#2b2330'), w);
    } else if (kind === 'buttercup') {
      b.star(top, 5, 0.052, 0.052, 0.5, rgb('#dd9a10'), rgb('#ffd838'), w);
    } else if (kind === 'clover') {
      b.bead(top, 0.032, 0.034, rgb('#e389ab'), w);
    } else if (kind === 'bell') {
      for (let i = 0; i < 4; i++) {
        const q = top.clone().lerp(foot, i * 0.13), t = a + i * 2.3;
        b.star(q.add(V(Math.cos(t) * 0.035, 0.012, Math.sin(t) * 0.035)), 4, 0.046, 0.04, -0.9, rgb('#4a55b8'), rgb('#7f8cf0'), w, t);
      }
    } else {
      for (let i = 0; i < 7; i++) {
        const t = i * 2.4, d = i ? 0.13 : 0, hub = top.clone().add(V(Math.cos(t) * d, i ? 0.03 : 0.06, Math.sin(t) * d));
        b.star(hub, 5, 0.062, 0.06, 0.1, rgb('#dfe6c0'), rgb('#ffffff'), w, t);
      }
    }
  }
  return b.build();
}

export interface PlantLook {
  /** Share that survives where the ground is unhealthy. */
  persist?: number;
  sway?: number;
  /** Colour of a failing plant, and how strongly it shows. */
  dry?: string;
  /** Reach compared with other plants. Must match the layer. */
  reach?: number;
}

const HEAD_GLSL = /* glsl */ `
  attribute vec4 aPlace; attribute vec4 aSpin; attribute vec4 aTint;
  uniform vec4 uPlant; uniform vec3 uDryLeaf; varying vec3 vTint;
  ${GLSL_SHARE}`;

/** Stands a plant in its place: smaller when far away, in thin company or on sick ground. */
const stand = (shrink: string, wide: string) => /* glsl */ `
  vec2 at = (modelMatrix * vec4(aPlace.xyz, 1.0)).xz;
  float hp = healthAt(at);
  float away = distance(at, uEye.xy) / (uEye.z * uPlant.w);
  float left = shareAt(away);
  float grow = smoothstep(1.0, 0.86, away) * (1.0 - smoothstep(left - 0.12, left, aSpin.z));
  ${shrink}
  vec3 q = position * aPlace.w * grow;
  q.xz *= ${wide};
  q.x += q.y * aSpin.w;
  float ct = cos(aSpin.x), st = sin(aSpin.x);
  transformed = vec3(q.x * ct + q.z * st, q.y, q.z * ct - q.x * st) + aPlace.xyz;`;

const SWAY = /* glsl */ `
  float bend = aTint.a * aPlace.w * uPlant.y;
  wPos.xz += uWind.xy * uWind.z * bend * (gust(at) * 0.42 - 0.08 + 0.07 * sin(uTime * 2.4 + aSpin.y * 40.0));
  vec2 off = wPos.xz - uPlayer.xz;
  float near = length(off), push = smoothstep(0.8, 0.1, near) * step(abs(wPos.y - uPlayer.y), 1.6) * aTint.a;
  wPos.xz += off / max(near, 0.05) * push * 0.34;
  wPos.y -= push * 0.16;`;

export function plantMaterial(o: PlantLook = {}): THREE.Material {
  return wild(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
    normal: 'vec3(0.0, 1.0, 0.0)',
    uniforms: { uPlant: { value: new THREE.Vector4(o.persist ?? 0.4, o.sway ?? 1, 0.85, o.reach ?? 1) }, uDryLeaf: { value: new THREE.Color(o.dry ?? '#b9994f') } },
    vertexHead: HEAD_GLSL,
    vertex: `${stand('grow *= smoothstep(aSpin.y, aSpin.y + 0.1, mix(uPlant.x, 1.0, hp) * 1.1);', '1.0')}
      vec3 own = aTint.rgb * aTint.rgb;
      vTint = mix(own, uDryLeaf * (0.35 + dot(own, vec3(0.5, 0.9, 0.3))), (1.0 - hp) * uPlant.z);`,
    world: SWAY,
    fragmentHead: 'varying vec3 vTint;',
    // Up-facing light on both sides keeps thin leaves clean and bright.
    color: 'diffuseColor.rgb = vTint;',
  });
}

/** Grass takes its colour from the ground it stands on. */
export function grassMaterial(ground: Record<string, THREE.IUniform>, world: number, look: { tip: string; dryTip: string; dryScale: number; dryCover: number; overPaths: boolean }): THREE.Material {
  return wild(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
    normal: 'vec3(0.0, 1.0, 0.0)',
    uniforms: { ...ground, uPlant: { value: new THREE.Vector4(look.dryCover, 0.75, look.dryScale, 1) }, uDryLeaf: { value: new THREE.Color(look.dryTip) }, uTip: { value: new THREE.Color(look.tip) } },
    vertexHead: `${HEAD_GLSL} uniform sampler2D uControl; uniform vec3 uBase; uniform vec3 uOver; uniform vec3 uDry; uniform vec3 uTip;`,
    vertex: `${stand(
      `vec4 ctl = texture2D(uControl, at / ${world.toFixed(1)} + 0.5);
      grow *= smoothstep(aSpin.y, aSpin.y + 0.12, mix(uPlant.x, 1.0, ${look.overPaths ? 'smoothstep(0.35, 0.95, hp)' : 'hp'}) * 1.12) * mix(uPlant.z, 1.0, smoothstep(0.1, 0.9, hp));`,
      '(1.0 + 0.7 * smoothstep(0.2, 1.0, away)) * uEye.w * mix(1.5, 1.0, hp)',
    )}
      vec3 soil = mix(mix(uDry, uOver, 0.0), mix(uBase, uOver, smoothstep(0.36, 0.64, ctl.g)), smoothstep(0.1, 0.85, hp));
      vec3 tip = mix(uDryLeaf, uTip, hp) * (0.86 + 0.28 * aSpin.y);
      vTint = mix(soil * 0.94, mix(soil * 1.16, tip, 0.62), aTint.r * aTint.r) * mix(0.62, 1.0, ctl.a);`,
    world: SWAY,
    fragmentHead: 'varying vec3 vTint;',
    color: 'diffuseColor.rgb = vTint;',
  });
}
