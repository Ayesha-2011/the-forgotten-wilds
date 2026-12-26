import * as THREE from 'three';
import type { Rgb } from '../core/color';
import { Rng } from '../core/rng';
import { cellUv, leafSheet, type LeafCell } from './leaves';
import { wild, wildDepth } from './shared';

export interface Place {
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
  tilt?: number;
}

type P3 = [number, number, number];

interface Look {
  /** Colour where the site is unhealthy. Defaults to the healthy one. */
  dry?: Rgb;
  /** 0..1 share lost to stress. */
  loss?: number;
  /** How far the wind moves it, in metres. */
  sway?: number;
  rnd?: number;
  /** Direction the surface faces. Defaults to away from the middle. */
  facing?: P3;
}

const unit = new Map<number, { pos: Float32Array; idx: number[] }>();
/** A round starting shape with shared corners. */
function sphere(detail: number) {
  let s = unit.get(detail);
  if (!s) {
    const raw = new THREE.IcosahedronGeometry(1, detail).attributes.position;
    const seen = new Map<string, number>(), pos: number[] = [], idx: number[] = [];
    for (let i = 0; i < raw.count; i++) {
      const key = [raw.getX(i), raw.getY(i), raw.getZ(i)].map((v) => Math.round(v * 1e4)).join();
      let at = seen.get(key);
      if (at === undefined) {
        seen.set(key, (at = pos.length / 3));
        pos.push(raw.getX(i), raw.getY(i), raw.getZ(i));
      }
      idx.push(at);
    }
    unit.set(detail, (s = { pos: Float32Array.from(pos), idx }));
  }
  return s;
}

export const blend = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
export const dim = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Shapes something solid out of lumps, limbs and cones. Every corner carries its colour. */
export class Sculpt {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly dry: number[] = [];
  readonly ctr: number[] = [];
  readonly sway: number[] = [];
  readonly nor: number[] = [];
  /** Set for leaf pictures only. */
  readonly uv: number[] = [];
  /** Leafy twigs that dress the solid shape. */
  foliage: Sculpt | null = null;
  readonly idx: number[] = [];

  corner(p: [number, number, number], c: Rgb, middle: [number, number, number], o: Look = {}): number {
    this.pos.push(...p);
    this.col.push(...c, o.loss ?? 0);
    this.dry.push(...(o.dry ?? c), o.rnd ?? 0.5);
    this.ctr.push(...middle);
    this.sway.push(o.sway ?? 0);
    const f = o.facing ?? [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]], l = Math.hypot(...f) || 1;
    this.nor.push(f[0] / l, l === 1 && !f[1] && !f[0] && !f[2] ? 1 : f[1] / l, f[2] / l);
    return this.pos.length / 3 - 1;
  }

  /** A lump. The colour comes from the direction each corner faces. */
  blob(at: [number, number, number], size: [number, number, number], detail: number, seed: number, rough: number, color: (up: number, y: number) => Rgb, o: Look = {}): this {
    const s = sphere(detail), rng = new Rng(seed), base = this.pos.length / 3;
    const a = rng.range(0, 6), b = rng.range(0, 6), c = rng.range(0, 6);
    for (let i = 0; i < s.pos.length; i += 3) {
      // Soft lumps instead of random corners, so the surface stays round.
      const k = 1 + rough * (Math.sin(s.pos[i] * 3.1 + a) + Math.sin(s.pos[i + 1] * 3.7 + b) + Math.sin(s.pos[i + 2] * 3.3 + c)) * 0.6;
      const x = s.pos[i] * k, y = s.pos[i + 1] * k, z = s.pos[i + 2] * k;
      const py = at[1] + y * size[1];
      this.corner([at[0] + x * size[0], py, at[2] + z * size[2]], color(s.pos[i + 1], py), at, o);
    }
    for (const i of s.idx) this.idx.push(base + i);
    return this;
  }

  /** A limb along points. */
  limb(points: [number, number, number][], radii: number[], sides: number, color: (i: number, j: number) => Rgb, look: (i: number) => Look & { middle?: [number, number, number] } = () => ({})): this {
    const base = this.pos.length / 3;
    const dir = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      u.set(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize();
      v.crossVectors(dir, u);
      const { middle, ...o } = look(i);
      for (let j = 0; j < sides; j++) {
        const t = (j / sides) * Math.PI * 2 + i * 0.35, c = Math.cos(t), s = Math.sin(t), r = radii[i];
        const out: P3 = [u.x * c + v.x * s, u.y * c + v.y * s, u.z * c + v.z * s];
        this.corner([p[0] + out[0] * r, p[1] + out[1] * r, p[2] + out[2] * r], color(i, j), middle ?? p, { ...o, facing: out });
      }
      if (i) for (let j = 0; j < sides; j++) {
        const q = base + i * sides, n = (j + 1) % sides;
        this.idx.push(q + j, q - sides + j, q - sides + n, q + j, q - sides + n, q + n);
      }
    });
    // Close the ends.
    for (const [i, flip] of [[0, true], [points.length - 1, false]] as const) {
      if (radii[i] < 0.012) continue;
      const { middle, ...o } = look(i);
      const q0 = points[flip ? 1 : i - 1], m = this.corner(points[i], color(i, 0), middle ?? points[i], { ...o, facing: [points[i][0] - q0[0], points[i][1] - q0[1], points[i][2] - q0[2]] }), q = base + i * sides;
      for (let j = 0; j < sides; j++) this.idx.push(...(flip ? [m, q + ((j + 1) % sides), q + j] : [m, q + j, q + ((j + 1) % sides)]));
    }
    return this;
  }

  /** A skirt of needles: a cone with a jagged hem. */
  tier(y: number, height: number, radius: number, sides: number, turn: number, top: Rgb, hem: Rgb, under: Rgb, o: Look): this {
    const middle: [number, number, number] = [0, y + height * 0.4, 0];
    const tip = this.corner([0, y + height, 0], top, middle, { ...o, facing: [0, 1, 0] }), low = this.corner([0, y + height * 0.22, 0], under, middle, { ...o, facing: [0, -1, 0] });
    const base = this.pos.length / 3;
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2 + turn, r = radius * (j % 2 ? 0.76 : 1);
      this.corner([Math.cos(a) * r, y + (j % 2 ? height * 0.12 : 0), Math.sin(a) * r], hem, middle, { ...o, facing: [Math.cos(a), radius / height, Math.sin(a)] });
    }
    for (let j = 0; j < sides; j++) this.idx.push(tip, base + ((j + 1) % sides), base + j, low, base + j, base + ((j + 1) % sides));
    return this;
  }

  /** A single leaf, folded along its middle. */
  leaf(at: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, length: number, width: number, color: Rgb, o: Look): this {
    const m: [number, number, number] = [at.x, at.y, at.z];
    const p = (k: number, w: number, lift: number): [number, number, number] => [at.x + dir.x * length * k + side.x * width * w, at.y + dir.y * length * k + side.y * width * w + lift, at.z + dir.z * length * k + side.z * width * w];
    const pale = blend(color, [1, 1, 0.8], 0.12);
    // Leaves share an upward light, which keeps a small tree soft instead of glittery.
    const l: Look = { ...o, facing: [dir.x * 0.5, 1, dir.z * 0.5] };
    const a = this.corner(m, dim(color, 0.8), m, l), b = this.corner(p(0.5, 0.5, width * 0.22), pale, m, l), c = this.corner(p(1, 0, -length * 0.12), color, m, l), d = this.corner(p(0.5, -0.5, width * 0.22), color, m, l);
    this.idx.push(a, b, c, a, c, d);
    return this;
  }

  /** A picture of a leafy twig, from its foot along `up` and spread along `side`. `low` colours the foot. */
  card(foot: P3, side: P3, up: P3, cell: LeafCell, middle: P3, low: Rgb, high: Rgb, o: Look & { tip?: number }): void {
    const f = (this.foliage ??= new Sculpt()), base = f.pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      f.corner([foot[0] + side[0] * (u - 0.5) + up[0] * v, foot[1] + side[1] * (u - 0.5) + up[1] * v, foot[2] + side[2] * (u - 0.5) + up[2] * v], v ? high : low, middle, { ...o, sway: v ? (o.tip ?? o.sway) : o.sway });
      f.uv.push(...cellUv(cell, u, v));
    }
    f.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** The finished shape as a drawable of its own. */
  geometry(): THREE.BufferGeometry {
    return bake([{ model: this, place: { x: 0, y: 0, z: 0, scale: 1, turn: 0 } }]);
  }
}

const enc = (v: number) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255);

/** Joins many shapes into one, already standing in their places. */
export function bake(items: { model: Sculpt; place: Place }[]): THREE.BufferGeometry {
  let verts = 0, corners = 0;
  for (const { model } of items) { verts += model.pos.length / 3; corners += model.idx.length; }
  const pos = new Float32Array(verts * 3), ctr = new Float32Array(verts * 3), root = new Float32Array(verts * 3);
  const nor = new Int8Array(verts * 4), leafy = items[0].model.uv.length > 0, uv = new Float32Array(leafy ? verts * 2 : 0);
  const col = new Uint8Array(verts * 4), dry = new Uint8Array(verts * 4), idx = new Uint32Array(corners);
  let v = 0, k = 0;
  for (const { model: m, place: p } of items) {
    const c = Math.cos(p.turn) * p.scale, s = Math.sin(p.turn) * p.scale, ct = Math.cos(p.tilt ?? 0), st = Math.sin(p.tilt ?? 0);
    const from = v;
    const put = (src: number[], i: number, out: Float32Array) => {
      const x = src[i] * ct - src[i + 1] * st, y = src[i] * st + src[i + 1] * ct, z = src[i + 2];
      out[v * 3] = p.x + x * c + z * s;
      out[v * 3 + 1] = p.y + y * p.scale;
      out[v * 3 + 2] = p.z - x * s + z * c;
    };
    for (let i = 0; i < m.pos.length / 3; i++, v++) {
      put(m.pos, i * 3, pos);
      put(m.ctr, i * 3, ctr);
      const nx = m.nor[i * 3] * ct - m.nor[i * 3 + 1] * st, ny = m.nor[i * 3] * st + m.nor[i * 3 + 1] * ct, nz = m.nor[i * 3 + 2];
      nor[v * 4] = ((nx * c + nz * s) / p.scale) * 127;
      nor[v * 4 + 1] = ny * 127;
      nor[v * 4 + 2] = ((nz * c - nx * s) / p.scale) * 127;
      if (leafy) { uv[v * 2] = m.uv[i * 2]; uv[v * 2 + 1] = m.uv[i * 2 + 1]; }
      root[v * 3] = p.x;
      root[v * 3 + 1] = p.z;
      root[v * 3 + 2] = m.sway[i] * p.scale;
      for (let q = 0; q < 3; q++) { col[v * 4 + q] = enc(m.col[i * 4 + q]); dry[v * 4 + q] = enc(m.dry[i * 4 + q]); }
      col[v * 4 + 3] = m.col[i * 4 + 3] * 255;
      dry[v * 4 + 3] = m.dry[i * 4 + 3] * 255;
    }
    for (const i of m.idx) idx[k++] = from + i;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  if (leafy) g.setAttribute('aLeaf', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aCenter', new THREE.BufferAttribute(ctr, 3));
  g.setAttribute('aRoot', new THREE.BufferAttribute(root, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('aDry', new THREE.BufferAttribute(dry, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

const MOVE = {
  vertexHead: 'attribute vec3 aCenter; attribute vec3 aRoot; attribute vec4 aCol; attribute vec4 aDry; varying vec3 vTint;',
  world: /* glsl */ `
    vec3 middle = (modelMatrix * vec4(aCenter, 1.0)).xyz;
    vec2 rootAt = (modelMatrix * vec4(aRoot.x, 0.0, aRoot.y, 1.0)).xz;
    float ill = 1.0 - healthAt(rootAt);
    wPos.xyz = middle + (wPos.xyz - middle) * max(0.0, 1.0 - aCol.a * ill * (0.55 + 0.9 * aDry.a));
    wPos.xz += uWind.xy * uWind.z * aRoot.z * (gust(rootAt) * 0.7 + 0.25 * sin(uTime * 1.8 + middle.x * 1.3 + middle.z + middle.y * 0.7));
    vTint = mix(aCol.rgb, aDry.rgb, min(1.0, ill * 1.1));
    vTint *= vTint;`,
};

const LEAF = {
  ...MOVE,
  vertexHead: `${MOVE.vertexHead} attribute vec2 aLeaf; varying vec2 vLeaf;`,
  vertex: 'vLeaf = aLeaf;',
  fragmentHead: 'varying vec3 vTint; varying vec2 vLeaf; uniform sampler2D uLeaves;',
  /* Distant pictures are blurred, which thins them out. The outline is widened to make up for it. */
  color: /* glsl */ `
    vec4 twig = texture2D(uLeaves, vLeaf);
    vec2 px = fwidth(vLeaf) * 512.0;
    diffuseColor = vec4(vTint * (0.45 + 0.72 * twig.r), twig.a * (1.0 + 0.3 * max(0.0, log2(max(px.x, px.y)))));`,
};

export interface SculptLook {
  material: THREE.Material;
  depth: THREE.Material;
  leaves: THREE.Material;
  leavesDepth: THREE.Material;
}

/** The materials behind trees, bushes, boulders and logs: one for solid parts and one for leaves. */
export function sculptMaterial(double = false): SculptLook {
  const uniforms = { uLeaves: { value: leafSheet() } };
  return {
    material: wild(new THREE.MeshLambertMaterial({ side: double ? THREE.DoubleSide : THREE.FrontSide }), {
      ...MOVE, fragmentHead: 'varying vec3 vTint;', keepNormal: double,
      // Fine grain for bark, stone and moss.
      color: 'diffuseColor.rgb = vTint * (0.8 + 0.4 * texture2D(uNoise, vec2(vWild.x + vWild.z * 0.8, vWild.y * 0.35 + vWild.z * 0.3) * 0.75).g);',
    }),
    depth: wildDepth(MOVE),
    leaves: wild(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true }), {
      ...LEAF, uniforms, keepNormal: true,
      // Sunlight glows through leaves that stand between the sun and the eye.
      light: 'float glow = max(dot(normalize(vWild - cameraPosition), uSunDir), 0.0); outgoingLight += diffuseColor.rgb * uSunColor * (0.03 + 0.34 * glow * glow * glow);',
    }),
    leavesDepth: wild(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, alphaTest: 0.5 }), { ...LEAF, uniforms, fog: false }),
  };
}

/** Joins shapes into at most two drawings: the solid parts and the leaves. */
export function raise(items: { model: Sculpt; place: Place }[], look: SculptLook, shadow: boolean): THREE.Mesh[] {
  const leafy = items.filter((i) => i.model.foliage).map((i) => ({ model: i.model.foliage!, place: i.place }));
  return [items, leafy].filter((l) => l.length).map((list, i) => {
    const mesh = new THREE.Mesh(bake(list), i ? look.leaves : look.material);
    mesh.customDepthMaterial = i ? look.leavesDepth : look.depth;
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.userData.live = true;
    return mesh;
  });
}

/** Collects everything that stands still, then joins it square by square so only squares in view are drawn. */
export class Batch {
  private readonly cells = new Map<string, { model: Sculpt; place: Place }[]>();
  constructor(private readonly size: number) {}

  add(model: Sculpt, place: Place): void {
    const key = `${Math.floor(place.x / this.size)},${Math.floor(place.z / this.size)}`;
    const list = this.cells.get(key);
    if (list) list.push({ model, place });
    else this.cells.set(key, [{ model, place }]);
  }

  build(look: SculptLook, shadow: boolean): THREE.Group {
    const group = new THREE.Group();
    for (const items of this.cells.values()) {
      for (const mesh of raise(items, look, shadow)) {
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
      }
    }
    return group;
  }
}
