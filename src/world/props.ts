import * as THREE from 'three';
import { renderLeaf } from '../analysis/leaf';
import { smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { EvidenceDef } from '../data/types';
import { fernGeometry, flowerGeometry, plantMaterial, rockGeometry, rockMaterial, scatterMesh, type Place } from '../render/cover';
import type { SurfaceSet } from '../render/surfaces';
import { G } from '../render/shared';
import { earthMaterial, groundMaterial, type Terrain } from '../render/terrain';
import { growTree, leafMaterial, TREES, woodMaterial, type TreeSpec } from '../render/trees';
import { bankGeometry, basinGeometry, pitGeometry, rootGeometry } from './earth';
import { Kit, printed } from './kit';

export interface Prop {
  object: THREE.Group;
  /** Circles to bump into, in the prop's own space. */
  colliders?: { x: number; z: number; r: number }[];
  /** Where to look during a close-up, relative to the prop. */
  look: [number, number, number];
  /** Camera offset for the close-up. */
  eye: [number, number, number];
  /** True when the prop places its own parts at world height. */
  free?: boolean;
  /** Radius kept free of grass. */
  bare?: number;
  /** Damage that sinks out of sight as the site recovers. */
  heals?: boolean;
  update?: (dt: number, time: number) => void;
}

interface Context {
  surfaces: SurfaceSet;
  terrain: Terrain;
  detail: number;
}

type Builder = (e: EvidenceDef, c: Context, k: Kit) => Prop;

const WOOD = '#8a6c4a';
const STEEL = '#aab0ae';
const GREEN = '#3f5648';

function ribbon(k: Kit, y: number, r: number, color: string): THREE.Object3D {
  const m = k.mat(color, { rough: 0.6, double: true, finish: 'cloth' });
  const band = k.mesh(new THREE.CylinderGeometry(r, r, 0.035, 20, 1, true), m, [0, y, 0]);
  const tail = (s: number) => {
    const g = new THREE.PlaneGeometry(0.03, 0.2, 1, 10).translate(0, -0.1, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * 22) * 0.015);
    g.computeVertexNormals();
    return k.mesh(g, m, [r * 0.9, y, 0.01 * s], [0, 0.6 * s, 0.35 * s]);
  };
  return k.group(band, tail(1), tail(-1));
}

/** The shape of a tree in its first years. */
export function youngTree(kind: 'willow' | 'oak' | 'alder'): TreeSpec {
  const base: TreeSpec = TREES[kind];
  return {
    ...base, height: 2.9, radius: 0.052, children: [13, 5, 0], angle: [0.8, 0.7, 0.4], ratio: [0.44, 0.5, 0.4], clear: 0.24, flare: 0.6, roots: 0, lean: 0.03,
    leafSize: kind === 'willow' ? 0.72 : 0.44, leavesPerTwig: 5, lift: 0.05, stress: { ...base.stress, loss: 0.42 },
  };
}

function sapling(kind: 'willow' | 'oak', seed: number, tag: string): Builder {
  return (_e, c, k) => {
    const spec = youngTree(kind);
    const tree = growTree(spec, seed, Math.max(0.7, c.detail));
    const wood = new THREE.Mesh(tree.wood, woodMaterial(c.surfaces, 'bark', '#c9b79a'));
    const g = k.group(wood, ribbon(k, 0.62, 0.062, tag));
    const leaf = leafMaterial(spec);
    const leaves = new THREE.Mesh(tree.leaves!, leaf.material);
    leaves.customDepthMaterial = leaf.depth as THREE.MeshDepthMaterial;
    g.add(leaves);
    // A stake shows this tree is being watched.
    const stake = k.mat(WOOD, { finish: 'wood', rough: 0.9 });
    g.add(k.box(0.04, 1.3, 0.04, stake, [0.2, 0.55, 0.06], [0, 0, 0.05]), k.box(0.11, 0.07, 0.008, k.mat('#e8e2d0', { rough: 0.6 }), [0.2, 1.12, 0.09]));
    return { object: g, colliders: [{ x: 0, z: 0, r: 0.22 }], look: [0, 1.25, 0], eye: [0.85, 1.5, 1.35] };
  };
}

/** The sample's own leaf as a cut-out, so the plant matches what is collected. */
function leafPicture(k: Kit, e: EvidenceDef, tint = '#dfe6c8'): THREE.MeshStandardMaterial {
  const n = 192;
  const picture = new THREE.DataTexture(renderLeaf(e.leaf!, n), n, n);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.flipY = true;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = 8;
  picture.needsUpdate = true;
  const m = k.mat(tint, { map: picture, rough: 0.7, double: true });
  m.alphaTest = 0.5;
  return m;
}

const quadratFrame = (k: Kit, size: number, y: number) => {
  const g = new THREE.Group();
  const white = k.mat('#e9e6da', { finish: 'paint', rough: 0.55 });
  const cord = k.mat('#d8cfae', { rough: 0.9 });
  const h = size / 2;
  for (const s of [-1, 1]) g.add(k.box(size + 0.04, 0.03, 0.03, white, [0, y, s * h]), k.box(0.03, 0.03, size + 0.04, white, [s * h, y, 0]));
  for (let i = 1; i < 5; i++) {
    const o = -h + (i * size) / 5;
    g.add(k.cyl(0.0022, 0.0022, size, cord, [o, y + 0.012, 0], [Math.PI / 2, 0, 0], 6), k.cyl(0.0022, 0.0022, size, cord, [0, y + 0.012, o], [0, 0, Math.PI / 2], 6));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(k.cyl(0.008, 0.008, 0.34, k.mat(STEEL, { metal: 0.9, rough: 0.35, finish: 'metal' }), [sx * h, y - 0.02, sz * h]), k.ball(0.02, k.mat('#c8562f', { rough: 0.5 }), [sx * h, y + 0.15, sz * h]));
  return g;
};

function sprinkle(rng: Rng, n: number, radius: number, scale: [number, number], y = 0): Place[] {
  return Array.from({ length: n }, () => {
    const a = rng.range(0, 6.28), r = Math.sqrt(rng.next()) * radius;
    return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, scale: rng.range(scale[0], scale[1]), turn: rng.range(0, 6.28) };
  });
}

const bucketOfTools = (k: Kit): THREE.Group => {
  const g = k.group(k.lathe([[0.001, 0], [0.1, 0], [0.125, 0.24], [0.13, 0.245], [0.12, 0.24], [0.097, 0.012], [0.001, 0.012]], k.mat('#5c7f86', { rough: 0.45, metal: 0.4, finish: 'paint', double: true })));
  g.add(k.cyl(0.012, 0.012, 0.42, k.mat(WOOD, { finish: 'wood' }), [0.03, 0.22, 0], [0, 0, -0.25]), k.box(0.05, 0.13, 0.012, k.mat(STEEL, { metal: 0.9, rough: 0.3 }), [0.09, 0.45, 0], [0, 0, -0.25]));
  return g;
};

const BUILD: Record<string, Builder> = {
  station(_e, _c, k) {
    const g = new THREE.Group();
    const steel = k.mat(STEEL, { metal: 0.85, rough: 0.36, finish: 'metal' });
    const white = k.mat('#ecebe2', { finish: 'paint', rough: 0.5 });
    const green = k.mat(GREEN, { finish: 'paint', rough: 0.55 });
    const wood = k.mat(WOOD, { finish: 'wood', rough: 0.9 });
    const dark = k.mat('#1c211f', { rough: 0.4 });
    g.add(k.lathe([[0.001, 0.16], [0.2, 0.16], [0.25, 0.1], [0.3, 0], [0.3, -0.3]], k.mat('#9b978b', { finish: 'stone', rough: 0.95 }), [0, 0, 0]));
    g.add(k.cyl(0.045, 0.038, 3.1, steel, [0, 1.6, 0]));
    for (const a of [0.4, 2.5, 4.6]) g.add(k.tube([[0, 2.25, 0], [Math.cos(a) * 0.7, 1.1, Math.sin(a) * 0.7], [Math.cos(a) * 1.35, 0.02, Math.sin(a) * 1.35]], 0.005, steel, 12, 6), k.cyl(0.018, 0.012, 0.3, wood, [Math.cos(a) * 1.37, 0.05, Math.sin(a) * 1.37], [0, 0, 0], 10));
    // Logger cabinet with a small screen.
    g.add(k.box(0.42, 0.56, 0.2, green, [0, 1.32, 0.13], undefined, 0.03), k.box(0.36, 0.5, 0.02, k.mat('#4d6857', { finish: 'paint', rough: 0.5 }), [0, 1.32, 0.235], undefined, 0.012));
    const screen = printed(256, 160, (c, w, h) => {
      c.fillStyle = '#0e1d18';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#8fd0a4';
      c.lineWidth = 3;
      c.beginPath();
      for (let x = 14; x < w - 14; x += 4) c.lineTo(x, 104 + Math.sin(x * 0.06) * 16 - (x > 150 ? (x - 150) * 0.35 : 0) + Math.sin(x * 0.5) * 3);
      c.stroke();
      c.fillStyle = '#d8efdc';
      c.font = '600 24px monospace';
      c.fillText('WRN  LOG 0713', 14, 34);
      c.fillRect(14, 46, w - 28, 2);
    });
    g.add(k.box(0.25, 0.15, 0.012, k.mat('#ffffff', { map: screen, emissive: '#223a30', rough: 0.25 }), [0, 1.42, 0.248], undefined, 0.004));
    for (let i = 0; i < 4; i++) g.add(k.cyl(0.014, 0.014, 0.018, dark, [-0.09 + i * 0.06, 1.25, 0.25], [Math.PI / 2, 0, 0], 16));
    const led = k.mat('#77ff9c', { emissive: '#43ff7c', glow: 3 });
    g.add(k.ball(0.009, led, [0.14, 1.52, 0.25]));
    // Solar panel, radiation shield, rain gauge and anemometer.
    const cells = printed(256, 192, (c, w, h) => {
      c.fillStyle = '#101c33';
      c.fillRect(0, 0, w, h);
      for (let x = 0; x < 6; x++) for (let y = 0; y < 4; y++) { c.fillStyle = `hsl(218 48% ${17 + ((x * 3 + y * 5) % 4) * 2}%)`; c.fillRect(x * 42.6 + 2, y * 48 + 2, 39, 44); c.fillStyle = '#9fb0c2'; c.fillRect(x * 42.6 + 14, y * 48 + 2, 1, 44); c.fillRect(x * 42.6 + 28, y * 48 + 2, 1, 44); }
    });
    const panel = k.group(k.box(0.74, 0.03, 0.54, steel), k.box(0.69, 0.012, 0.49, k.mat('#ffffff', { map: cells, rough: 0.12, metal: 0.3 }), [0, 0.016, 0], undefined, 0.002));
    panel.position.set(0, 2.15, 0.36);
    panel.rotation.x = 0.72;
    g.add(panel, k.cyl(0.018, 0.018, 0.36, steel, [0, 2.1, 0.18], [Math.PI / 2 - 0.2, 0, 0], 12));
    g.add(k.cyl(0.02, 0.02, 1.3, steel, [0, 2.7, 0], [0, 0, Math.PI / 2], 12));
    for (let i = 0; i < 8; i++) g.add(k.lathe([[0.045, 0], [0.1, -0.014], [0.108, -0.032], [0.1, -0.02], [0.045, -0.006]], white, [-0.58, 2.62 - i * 0.04, 0], undefined, 28));
    g.add(k.cyl(0.075, 0.045, 0.02, white, [-0.58, 2.65, 0]));
    g.add(k.lathe([[0.001, 0], [0.085, 0], [0.085, 0.3], [0.1, 0.34], [0.094, 0.34], [0.03, 0.26]], k.mat('#d9d6c8', { rough: 0.35, metal: 0.4, double: true }), [0.6, 2.7, 0]));
    const cups = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      cups.add(k.cyl(0.006, 0.006, 0.2, steel, [Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1], [0, -a, Math.PI / 2], 8));
      cups.add(k.mesh(new THREE.SphereGeometry(0.045, 20, 12, 0, Math.PI), k.mat('#22282a', { rough: 0.4, double: true }), [Math.cos(a) * 0.21, 0, Math.sin(a) * 0.21], [0, -a - Math.PI / 2, 0]));
    }
    cups.position.set(0, 3.24, 0);
    g.add(cups, k.cyl(0.016, 0.016, 0.1, steel, [0, 3.18, 0]));
    const vane = k.group(k.cyl(0.006, 0.006, 0.5, steel, [0, 0, 0], [0, 0, Math.PI / 2], 8), k.box(0.15, 0.12, 0.004, white, [-0.27, 0.02, 0]), k.lathe([[0.001, 0], [0.014, 0.06], [0.001, 0.08]], steel, [0.24, 0, 0], [0, 0, -Math.PI / 2], 12));
    vane.position.set(0, 3.06, 0);
    g.add(vane);
    return {
      object: g, colliders: [{ x: 0, z: 0, r: 0.42 }], look: [0, 1.4, 0.2], eye: [0.55, 1.62, 1.45],
      update: (dt, t) => {
        cups.rotation.y += dt * (3.4 + Math.sin(t * 0.5) * 1.8);
        vane.rotation.y = 0.5 + Math.sin(t * 0.7) * 0.25 + Math.sin(t * 1.9) * 0.1;
        led.emissiveIntensity = Math.sin(t * 3) > 0.75 ? 5 : 0.4;
      },
    };
  },

  'sapling-stressed': sapling('willow', 71, '#d97a2b'),
  'sapling-chlorotic': sapling('oak', 88, '#d97a2b'),
  'sapling-healthy': (e, c, k) => sapling(e.leaf?.species === 'oak' ? 'oak' : 'willow', 52, '#5a8fb0')(e, c, k),

  'soil-core'(e, _c, k) {
    const steel = k.mat(STEEL, { metal: 0.92, rough: 0.28, finish: 'metal' });
    const wood = k.mat(WOOD, { finish: 'wood' });
    const g = k.group(
      k.cyl(0.022, 0.022, 1.0, steel, [0, 0.45, 0], [0.09, 0, 0.05]),
      k.mesh(new THREE.CapsuleGeometry(0.022, 0.42, 6, 16), k.mat('#c2602c', { rough: 0.55 }), [-0.025, 0.96, 0.045], [0, 0, Math.PI / 2 + 0.05]),
      k.cyl(0.05, 0.085, 0.05, k.mat('#5b4a35', { finish: 'soil', rough: 1 }), [0, 0.02, 0]),
    );
    // The core lies in a split tray, open side up, showing its layers.
    const core = new THREE.Group();
    const half = new THREE.CylinderGeometry(0.066, 0.066, 0.9, 32, 1, true, 0, Math.PI).rotateZ(-Math.PI / 2);
    core.add(k.mesh(half, k.mat('#cfccbf', { rough: 0.4, double: true })));
    const healthy = e.id.startsWith('sm');
    const layers: [string, number][] = healthy ? [['#3f3022', 0.34], ['#4e3b29', 0.24], ['#6b5138', 0.2]] : [['#8d867c', 0.14], ['#7d6c58', 0.18], ['#96754c', 0.24], ['#a98656', 0.22]];
    const mud = new Rng(e.position[0] + 60);
    let at = -0.4;
    for (const [color, len] of layers) {
      const geo = new THREE.CylinderGeometry(0.054, 0.054, len - 0.008, 30, 14).rotateZ(Math.PI / 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const n = 1 + _c.terrain.noise.n3(p.getX(i) * 26 + at * 40, p.getY(i) * 34, p.getZ(i) * 34) * (healthy ? 0.22 : 0.07);
        p.setY(i, p.getY(i) * n);
        p.setZ(i, p.getZ(i) * n);
      }
      geo.computeVertexNormals();
      core.add(k.mesh(geo, k.mat(color, { finish: 'soil', rough: 1 }), [at + len / 2, 0.008, 0]));
      at += len;
    }
    if (healthy) {
      const root = k.mat('#cdb890', { rough: 0.9 });
      for (let i = 0; i < 26; i++) {
        const x = mud.range(-0.38, 0.1), z = mud.range(-0.035, 0.035);
        core.add(k.tube([[x, 0.055, z], [x + mud.gauss() * 0.02, 0.07, z + mud.gauss() * 0.02], [x + mud.range(0.02, 0.07), 0.056, z + mud.gauss() * 0.025]], 0.0014, root, 8, 5));
      }
    }
    core.position.set(0.44, 0.09, 0.34);
    core.rotation.y = 0.42;
    g.add(core);
    g.add(k.box(1.02, 0.012, 0.36, k.mat('#46655b', { finish: 'cloth', rough: 0.95 }), [0.44, 0.016, 0.34], [0, 0.42, 0]));
    const b = bucketOfTools(k);
    b.position.set(-0.5, 0, 0.2);
    g.add(b, k.box(0.16, 0.012, 0.24, wood, [-0.2, 0.02, 0.5], [0, 0.5, 0]));
    return { object: g, colliders: [{ x: 0, z: 0, r: 0.2 }], look: [0.24, 0.12, 0.2], eye: [0.62, 1.1, 1.18] };
  },

  'track-ruts'(_e, c, k) {
    const g = new THREE.Group();
    const [px, pz] = _e.position;
    // The ground mesh is too coarse for tyre marks, so this stretch gets a finer one.
    const L = 7.4, W = 3.3, NL = 300, NW = 150;
    const n = c.terrain.noise;
    const [dx, dz] = [-0.682, -0.731];
    const spot = (u: number, v: number): [number, number] => [px + dx * u - dz * v, pz + dz * u + dx * v];
    const RUTS = [[-0.72, 0.115], [0.74, 0.095]] as const;
    const bow = (u: number) => Math.sin(u * 0.55) * 0.07;
    const inRut = (u: number, v: number) => Math.max(...RUTS.map(([s]) => smoothstep(0.23, 0.12, Math.abs(v - bow(u) - s))));
    const rut = (u: number, v: number) => {
      let y = 0;
      for (const [s, depth] of RUTS) {
        const a = Math.abs(v - bow(u) - s);
        y -= depth * (0.8 + 0.4 * n.n2(u * 0.5 + s * 9, 3)) * smoothstep(0.23, 0.13, a);
        // Mud squeezed up along both edges, broken here and there.
        y += 0.028 * Math.exp(-(((a - 0.285) / 0.055) ** 2)) * Math.max(0, 0.75 + 0.9 * n.n2(u * 3.1, s * 7 + v));
        // Chevron tread left in the floor of the rut.
        if (a < 0.15) y += 0.017 * smoothstep(-0.2, 0.3, Math.sin((u + a * 0.75) * 34)) * smoothstep(0.15, 0.11, a);
      }
      return y;
    };
    const base = (u: number, v: number) => { const [x, z] = spot(u, v); return c.terrain.height(x, z); };
    const mudGeo = new THREE.PlaneGeometry(L, W, NL, NW).rotateX(-Math.PI / 2);
    const mp = mudGeo.attributes.position;
    const shade = new Float32Array(mp.count * 3);
    for (let i = 0; i < mp.count; i++) {
      const u = mp.getX(i), v = mp.getZ(i);
      const edge = Math.min(smoothstep(L / 2, L / 2 - 1.5, Math.abs(u)), smoothstep(W / 2, W / 2 - 0.75, Math.abs(v) + 0.3 * n.n2(u * 1.3, v)));
      const [x, z] = spot(u, v);
      const wet = inRut(u, v) * edge;
      mp.setXYZ(i, x - px, base(u, v) + 0.15 * edge - 0.05 * (1 - edge) + rut(u, v) * edge + 0.01 * n.fbm(x * 4, z * 4), z - pz);
      shade.set([1 - wet * 0.52, 1 - wet * 0.56, 1 - wet * 0.6], i * 3);
    }
    mudGeo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    mudGeo.computeVertexNormals();
    // The strip is turned as it is laid out, which can flip its faces.
    if (mudGeo.attributes.normal.getY(0) < 0) mudGeo.index!.array.reverse(), mudGeo.computeVertexNormals();
    g.add(k.mesh(mudGeo, groundMaterial(c.surfaces, 'path', '#ead9bd')));
    // Rain still lying in the ruts.
    const water = k.mat('#4a5046', { rough: 0.04, metal: 0.35 });
    for (const [u, s, len] of [[0.35, -0.72, 1.5], [-1.7, 0.74, 1.15], [1.95, 0.74, 0.9]]) {
      const level = base(u, s) + 0.082;
      const pool = new THREE.PlaneGeometry(len, 0.5, 30, 10).rotateX(-Math.PI / 2);
      const pp = pool.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const [x, z] = spot(u + pp.getX(i), s + Math.sin((u + pp.getX(i)) * 0.55) * 0.07 + pp.getZ(i));
        pp.setXYZ(i, x - px, level, z - pz);
      }
      pool.computeVertexNormals();
      const m = k.mesh(pool, water);
      m.userData.flat = true;
      g.add(m);
    }
    const cone = k.mat('#cf5f28', { finish: 'paint', rough: 0.6 });
    const flag = (u: number, v: number) => {
      const [x, z] = spot(u, v);
      const y = c.terrain.height(x, z);
      g.add(k.cyl(0.006, 0.006, 0.7, k.mat(STEEL, { metal: 0.8 }), [x - px, y + 0.33, z - pz], [0, 0, 0.06], 8), k.mesh(new THREE.PlaneGeometry(0.17, 0.11), k.mat('#e0672c', { double: true, rough: 0.7 }), [x - px + 0.07, y + 0.62, z - pz], [0, 0.4, 0]));
    };
    flag(-1.9, 1.45);
    flag(1.8, -1.5);
    // A scale bar lies between the ruts for the photograph.
    const y = c.terrain.height(px, pz);
    for (let i = 0; i < 5; i++) g.add(k.box(0.1, 0.012, 0.045, i % 2 ? k.mat('#f0ede2') : cone, [-0.2 + i * 0.1, y + 0.16, 0.05]));
    return { object: g, free: true, heals: true, look: [-0.1, 0.06, -0.05], eye: [1.5, 1.45, 1.75] };
  },

  'litter-frame'(_e, c, k) {
    const g = k.group(quadratFrame(k, 0.62, 0.06));
    const rng = new Rng(17);
    const tones = ['#a5672c', '#8a5226', '#c08c3e', '#7a5a2d'];
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.05);
    shape.bezierCurveTo(0.035, -0.02, 0.03, 0.03, 0, 0.055);
    shape.bezierCurveTo(-0.03, 0.03, -0.035, -0.02, 0, -0.05);
    const leaf = new THREE.ShapeGeometry(shape, 8);
    for (let i = 0; i < 80; i++) g.add(k.mesh(leaf, k.mat(tones[i % 4], { double: true, rough: 0.9 }), [rng.range(-0.29, 0.29), 0.025 + rng.next() * 0.03, rng.range(-0.29, 0.29)], [-Math.PI / 2 + rng.gauss() * 0.25, rng.gauss() * 0.25, rng.range(0, 6.28)]));
    const worm = k.mat('#b5705f', { rough: 0.35 });
    for (let i = 0; i < 5; i++) {
      const x = rng.range(-0.22, 0.22), z = rng.range(-0.22, 0.22);
      g.add(k.tube([[x, 0.05, z], [x + 0.03, 0.062, z + 0.02], [x + 0.05, 0.058, z - 0.01], [x + 0.09, 0.052, z + 0.015]], 0.005, worm, 24, 8));
    }
    const b = bucketOfTools(k);
    b.position.set(0.62, 0, -0.1);
    g.add(b);
    void c;
    return { object: g, look: [0, 0.05, 0], eye: [0.25, 1.0, 0.85] };
  },

  'notice-post'(_e, c, k) {
    const wood = k.mat('#7d6245', { finish: 'wood', rough: 0.92 });
    const g = new THREE.Group();
    for (const s of [-1, 1]) g.add(k.box(0.09, 1.95, 0.09, wood, [s * 0.52, 0.92, 0]));
    g.add(k.box(1.02, 0.78, 0.04, k.mat('#94785a', { finish: 'wood' }), [0, 1.3, 0]));
    for (const s of [-1, 1]) g.add(k.box(1.4, 0.03, 0.34, k.mat('#5f4c38', { finish: 'wood' }), [0, 1.9, s * 0.13], [s * 0.6, 0, 0]));
    const sheet = printed(420, 560, (p, w, h) => {
      p.fillStyle = '#efe8d4';
      p.fillRect(0, 0, w, h);
      p.fillStyle = '#2c3a30';
      p.font = '700 38px Georgia';
      p.fillText('Mowing record', 30, 62);
      p.fillRect(30, 80, w - 60, 3);
      p.font = 'italic 25px Georgia';
      const line = (text: string, note: string, y: number) => {
        p.fillStyle = '#4b5348';
        p.fillText(text, 34, y);
        p.fillText(note, text.length > 9 ? 234 : 178, y);
        p.strokeStyle = '#2f5a86';
        p.lineWidth = 3;
        p.beginPath();
        p.moveTo(350, y - 7);
        p.lineTo(360, y + 1);
        p.lineTo(382, y - 24);
        p.stroke();
      };
      ['9 April', '2 May', '25 May', '17 June', '10 July'].forEach((d, i) => line(d, 'cut, 4 cm', 128 + i * 42));
      p.fillStyle = '#2c3a30';
      p.fillRect(30, 324, w - 60, 2);
      p.font = '700 25px Georgia';
      p.fillText('Three years ago and before', 34, 366);
      p.font = 'italic 25px Georgia';
      ['Early September', 'Early September', 'Early September'].forEach((d, i) => line(d, 'one cut', 410 + i * 42));
    });
    g.add(k.box(0.42, 0.56, 0.006, k.mat('#ffffff', { map: sheet, rough: 0.85 }), [-0.2, 1.3, 0.024], [0, 0, 0.015], 0.002));
    const plan = printed(300, 380, (p, w, h) => {
      p.fillStyle = '#e4e6cf';
      p.fillRect(0, 0, w, h);
      p.fillStyle = '#a9bd72';
      p.beginPath();
      p.ellipse(w / 2, h / 2, 118, 140, 0.2, 0, 7);
      p.fill();
      p.fillStyle = '#cfdc9e';
      p.beginPath();
      p.ellipse(w / 2, h / 2, 70, 84, 0.2, 0, 7);
      p.fill();
      p.strokeStyle = '#6b5a3a';
      p.setLineDash([9, 7]);
      p.lineWidth = 4;
      p.strokeRect(16, 16, w - 32, h - 32);
    });
    g.add(k.box(0.3, 0.38, 0.006, k.mat('#ffffff', { map: plan, rough: 0.85 }), [0.27, 1.38, 0.024], [0, 0, -0.02], 0.002));
    for (const [x, y] of [[-0.39, 1.56], [-0.01, 1.56], [0.14, 1.55], [0.4, 1.55]]) g.add(k.ball(0.011, k.mat('#b7452c', { rough: 0.3 }), [x, y, 0.032]));
    // Split-rail fence with an open gate, set on the real ground.
    const [px, pz] = _e.position;
    const turn = _e.turn ?? 0;
    const ground = (x: number) => c.terrain.height(px + Math.cos(turn) * x, pz - Math.sin(turn) * x) - c.terrain.height(px, pz);
    const rail = k.mat('#8b7557', { finish: 'wood', rough: 0.95 });
    for (let i = 0; i < 6; i++) {
      const x0 = 1.2 + i * 1.9, x1 = x0 + 1.9;
      g.add(k.cyl(0.06, 0.05, 1.3, rail, [x0, ground(x0) + 0.5, -0.05], [0.02 * (i % 3), 0, 0.03 * ((i % 2) - 0.5)], 12));
      for (const h of [0.4, 0.82]) {
        const a: [number, number, number] = [x0 - 0.1, ground(x0) + h, -0.05];
        const b: [number, number, number] = [x1 + 0.1, ground(x1) + h, -0.05];
        g.add(k.tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.015, -0.04], b], 0.036, rail, 10, 9));
      }
    }
    return { object: g, colliders: [{ x: -0.5, z: 0, r: 0.25 }, { x: 0, z: 0, r: 0.25 }, { x: 0.5, z: 0, r: 0.25 }, ...Array.from({ length: 22 }, (_, i) => ({ x: 1.2 + i * 0.5, z: -0.05, r: 0.22 }))], look: [0, 1.35, 0], eye: [0.1, 1.5, 1.7] };
  },

  quadrat(e, _c, k) {
    const g = k.group(quadratFrame(k, 1, 0.13));
    const rng = new Rng(e.position[0] * 7 + 90);
    const rich = !!e.id.includes('margin');
    const m = plantMaterial({ bloom: true, persist: 1 });
    const add = (kind: Parameters<typeof flowerGeometry>[0], n: number, scale: [number, number]) => g.add(scatterMesh(flowerGeometry(kind, 3), m.material, m.depth, sprinkle(rng, n, 0.46, scale), true));
    if (rich) {
      add('daisy', 5, [0.8, 1.1]);
      add('knapweed', 5, [0.8, 1.1]);
      add('buttercup', 6, [0.8, 1.2]);
      add('clover', 9, [0.8, 1.3]);
      add('poppy', 3, [0.8, 1]);
    } else add('clover', 4, [0.45, 0.6]);
    const board = printed(200, 260, (p, w, h) => {
      p.fillStyle = '#f1ecda';
      p.fillRect(0, 0, w, h);
      p.fillStyle = '#39463c';
      p.font = '700 24px Georgia';
      p.fillText('Quadrat', 16, 36);
      for (let i = 0; i < (rich ? 9 : 3); i++) p.fillRect(16, 56 + i * 20, 60 + ((i * 37) % 90), 5);
    });
    g.add(k.box(0.24, 0.012, 0.32, k.mat('#6d5237', { finish: 'wood' }), [0.78, 0.05, 0.2], [0, -0.4, 0]), k.box(0.2, 0.004, 0.26, k.mat('#ffffff', { map: board }), [0.78, 0.06, 0.2], [0, -0.4, 0], 0.001));
    return { object: g, look: [0, 0.12, 0], eye: [0.3, 1.35, 1.25] };
  },

  'cut-knapweed'(e, _c, k) {
    const g = new THREE.Group();
    const rng = new Rng(12);
    // Cut again and again, the plant keeps its leaves pressed flat to the ground.
    const green = leafPicture(k, e);
    for (let i = 0; i < 12; i++) {
      const len = (i > 7 ? 0.17 : 0.27) * rng.range(0.85, 1.15);
      const leaf = new THREE.PlaneGeometry(len, len, 6, 14).translate(0, len * 0.46, 0).rotateX(-Math.PI / 2);
      const p = leaf.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const t = -p.getZ(v) / len;
        p.setY(v, 0.016 + (i > 7 ? 0.07 : 0.035) * Math.sin(Math.max(0, Math.min(1, t)) * 2.5) + Math.abs(p.getX(v)) * 0.35);
      }
      leaf.computeVertexNormals();
      g.add(k.mesh(leaf, green, [0, i * 0.0012, 0], [0, i * 2.399 + rng.gauss() * 0.15, 0]));
    }
    const stalk = k.mat('#8c9a58', { rough: 0.8 });
    const cut = k.mat('#d9d3a4', { rough: 0.9 });
    for (let i = 0; i < 34; i++) {
      const a = rng.range(0, 6.28), r = 0.1 + Math.sqrt(rng.next()) * 0.5, h = rng.range(0.05, 0.1);
      g.add(k.cyl(0.006, 0.0055, h, stalk, [Math.cos(a) * r, h / 2, Math.sin(a) * r], [rng.gauss() * 0.1, 0, rng.gauss() * 0.1], 8), k.cyl(0.0055, 0.0055, 0.003, cut, [Math.cos(a) * r, h + 0.001, Math.sin(a) * r], [0, 0, 0], 8));
    }
    g.add(k.cyl(0.006, 0.006, 0.8, k.mat(STEEL, { metal: 0.8 }), [0.36, 0.38, -0.1], [0, 0, 0.04], 8), k.mesh(new THREE.PlaneGeometry(0.17, 0.11), k.mat('#e0672c', { double: true }), [0.43, 0.7, -0.1], [0, 0.3, 0]));
    return { object: g, look: [0.04, 0.06, 0], eye: [0.2, 0.78, 0.62] };
  },

  'transect-camera'(e, c, k) {
    const g = new THREE.Group();
    const dark = k.mat('#2a302c', { rough: 0.55 });
    for (const a of [0.5, 2.6, 4.7]) g.add(k.cyl(0.014, 0.011, 1.25, dark, [Math.cos(a) * 0.2, 0.58, Math.sin(a) * 0.2], [Math.sin(a) * 0.33, 0, -Math.cos(a) * 0.33], 12));
    g.add(k.cyl(0.03, 0.03, 0.16, dark, [0, 1.2, 0]), k.box(0.17, 0.23, 0.1, k.mat('#56613f', { finish: 'paint' }), [0, 1.38, 0], undefined, 0.02));
    g.add(k.cyl(0.03, 0.034, 0.03, dark, [0, 1.42, 0.06], [Math.PI / 2, 0, 0]), k.ball(0.022, k.mat('#0a1418', { rough: 0.05, metal: 0.4 }), [0, 1.42, 0.07]), k.box(0.11, 0.05, 0.01, k.mat('#11100f', { rough: 0.2 }), [0, 1.33, 0.05]));
    const lamp = k.mat('#ff7755', { emissive: '#ff4422', glow: 2 });
    g.add(k.ball(0.006, lamp, [0.05, 1.47, 0.052]));
    // A tape runs between two pegs across the cut line.
    const tape = k.mat('#e8c13a', { rough: 0.6, double: true });
    const [px, pz] = e.position;
    const turn = e.turn ?? 0;
    const ground = (z: number) => c.terrain.height(px + Math.sin(turn) * z, pz + Math.cos(turn) * z) - c.terrain.height(px, pz);
    const pts: [number, number, number][] = Array.from({ length: 9 }, (_, i) => [0.4, ground(0.8 + i * 0.6) + 0.09, 0.8 + i * 0.6]);
    g.add(k.tube(pts, 0.012, tape, 50, 5));
    for (const p of [pts[0], pts[8]]) g.add(k.cyl(0.014, 0.01, 0.4, k.mat(WOOD, { finish: 'wood' }), [p[0], p[1] + 0.05, p[2]], [0, 0, 0], 10));
    return { object: g, colliders: [{ x: 0, z: 0, r: 0.3 }], look: [0, 1.3, 0.05], eye: [0.6, 1.5, 1.2], update: (_dt, t) => { lamp.emissiveIntensity = Math.sin(t * 2) > 0.9 ? 6 : 0.2; } };
  },

  'seed-tray'(_e, _c, k) {
    const g = new THREE.Group();
    const tray = k.mat('#3a4a42', { rough: 0.6, double: true });
    const rng = new Rng(31);
    for (let i = 0; i < 3; i++) {
      const x = i * 0.46 - 0.46;
      g.add(k.box(0.4, 0.012, 0.3, tray, [x, 0.03, 0]));
      for (const s of [-1, 1]) g.add(k.box(0.4, 0.06, 0.012, tray, [x, 0.06, s * 0.15]), k.box(0.012, 0.06, 0.3, tray, [x + s * 0.2, 0.06, 0]));
      g.add(k.box(0.37, 0.006, 0.27, k.mat('#cfc7ac', { finish: 'cloth' }), [x, 0.04, 0]));
      for (let q = 0; q < (i === 1 ? 3 : 1); q++) g.add(k.ball(0.007, k.mat('#4b3a26'), [x + rng.range(-0.15, 0.15), 0.05, rng.range(-0.1, 0.1)], 0.7));
    }
    for (const x of [-0.72, 0.72]) g.add(k.cyl(0.012, 0.009, 0.5, k.mat(WOOD, { finish: 'wood' }), [x, 0.2, 0.1], [0, 0, 0], 10));
    g.add(k.tube([[-0.72, 0.42, 0.1], [0, 0.38, 0.1], [0.72, 0.42, 0.1]], 0.004, k.mat('#d8cfae'), 20, 6));
    return { object: g, look: [0, 0.05, 0], eye: [0.2, 1.05, 1.05] };
  },

  'soil-pit'(e, c, k) {
    // The hollow is part of the terrain. This adds finely cut walls that show the layers.
    const pit = pitGeometry(c.terrain, e.position[0], e.position[1], e.turn ?? 0);
    const { rim } = pit;
    const g = k.group(k.mesh(pit.walls, earthMaterial(c.surfaces, 'moss')));
    const rng = new Rng(44);
    const bark = woodMaterial(c.surfaces, 'bark', '#c4a67c', 0);
    for (let i = 0; i < 46; i++) {
      const big = i < 9;
      const u = rng.range(0.12, 0.88), d0 = big ? rng.range(0.04, 0.3) : rng.range(0.02, 0.42);
      const drift = rng.gauss() * 0.05, len = big ? rng.range(0.25, 0.5) : rng.range(0.06, 0.2);
      const pts = Array.from({ length: 6 }, (_, q) => {
        const t = q / 5, at = pit.onWall(Math.min(0.99, Math.max(0.01, u + drift * t + rng.gauss() * 0.004)), d0 + len * t);
        const away = new THREE.Vector3(-at.x, 0, 0.35 - at.z).normalize();
        return at.addScaledVector(away, 0.012 + Math.sin(t * Math.PI) * (big ? 0.05 : 0.035) - (t === 0 ? 0.04 : 0));
      });
      g.add(k.mesh(rootGeometry(pts, big ? rng.range(0.009, 0.018) : rng.range(0.0018, 0.004), i), bark));
    }
    // Lime grit works loose from the pale bands and collects at the foot.
    const chalk = k.mat('#f1ead6', { finish: 'stone', rough: 0.95 });
    for (let i = 0; i < 90; i++) {
      const loose = i > 55, u = rng.range(0.16, 0.84);
      const at = loose ? new THREE.Vector3(rng.range(-0.85, 0.85), 0.012, rng.range(-0.75, 0.3)) : pit.onWall(u, [0.25, 0.4, 0.5][i % 3] + rng.gauss() * 0.012);
      const m = k.mesh(rockGeometry(i % 5, 2), chalk, [at.x, at.y, at.z], [rng.next() * 3, rng.next() * 3, 0]);
      m.scale.setScalar(rng.range(0.007, loose ? 0.028 : 0.019));
      g.add(m);
    }
    // Measuring staff, trowel and the drop bottle for the acid test.
    const back = pit.onWall(0.62, 0.5);
    for (let i = 0; i < 10; i++) g.add(k.box(0.042, 0.1, 0.011, i % 2 ? k.mat('#ece8db') : k.mat('#b7402c'), [back.x, rim - 0.93 + i * 0.1, back.z + 0.1], [-0.06, 0, 0]));
    const steel = k.mat(STEEL, { metal: 0.9, rough: 0.35, finish: 'metal' });
    const blade = new THREE.ConeGeometry(0.045, 0.17, 4, 1).scale(1, 1, 0.14);
    g.add(k.mesh(blade, steel, [-0.42, 0.03, 0.02], [-Math.PI / 2, 0, 0.7]), k.cyl(0.013, 0.015, 0.12, k.mat(WOOD, { finish: 'wood' }), [-0.53, 0.035, 0.11], [Math.PI / 2, 0, 0.75], 14));
    g.add(k.lathe([[0, 0], [0.032, 0], [0.034, 0.01], [0.034, 0.08], [0.014, 0.1], [0.013, 0.115]], k.mat('#7b4a22', { rough: 0.12 }), [0.42, 0.012, -0.1]), k.cyl(0.014, 0.01, 0.035, k.mat('#26312c', { rough: 0.6 }), [0.42, 0.142, -0.1], [0, 0, 0], 16));
    return { object: g, colliders: [{ x: -1.25, z: -0.3, r: 0.35 }, { x: 1.25, z: -0.3, r: 0.35 }, { x: 0, z: -1.2, r: 0.4 }], look: [0.12, rim * 0.46, -0.9], eye: [0.34, rim + 0.5, 1.15] };
  },

  'root-bank'(e, c, k) {
    const bank = bankGeometry(c.terrain.noise);
    const g = k.group(k.mesh(bank.geometry, earthMaterial(c.surfaces, 'moss')));
    const bark = woodMaterial(c.surfaces, 'bark', '#d9bd94', 0);
    const crust = k.mat('#c9b691', { finish: 'stone', rough: 0.95 });
    const rng = new Rng(63);
    for (let i = 0; i < 17; i++) {
      const big = i < 7;
      let x = (i / 16 - 0.5) * 3.7 + rng.gauss() * 0.12;
      if (big) x = (i / 6 - 0.5) * 2.7 + rng.gauss() * 0.1;
      const swing = rng.gauss() * 0.16, foot = big ? rng.range(0.08, 0.32) : rng.range(0.25, 0.6);
      const pts: THREE.Vector3[] = [];
      for (let q = 0; q <= 8; q++) {
        const t = q / 8;
        // Each root leaves the soil under the lip, hangs clear of the hollow and goes back in lower down.
        pts.push(bank.face(x, 0.965 - t * (0.965 - foot), (t < 0.05 ? -0.12 : 0.03) + Math.sin(t * Math.PI) * (big ? 0.15 : 0.09) - (t > 0.95 ? 0.1 : 0)));
        x += swing * 0.55 + rng.gauss() * 0.05;
      }
      g.add(k.mesh(rootGeometry(pts, big ? rng.range(0.045, 0.085) : rng.range(0.014, 0.028), i), bark));
      // The fine feeding roots are short and stubby, with a pale crust.
      for (let f = 0; f < (big ? 26 : 15); f++) {
        const from = pts[1 + (f % 7)].clone().lerp(pts[2 + (f % 7)], rng.next());
        const dir = new THREE.Vector3(rng.gauss(), -0.5 + rng.gauss() * 0.4, 0.45 + rng.next() * 0.5).normalize();
        const len = rng.range(0.05, 0.13);
        const fine: THREE.Vector3[] = [from];
        for (let q = 1; q <= 4; q++) {
          dir.add(new THREE.Vector3(rng.gauss() * 0.42, -0.22 + rng.gauss() * 0.22, rng.gauss() * 0.22 - 0.1)).normalize();
          fine.push(fine[q - 1].clone().addScaledVector(dir, len / 4));
        }
        g.add(k.mesh(rootGeometry(fine, rng.range(0.0028, 0.0052), f, 0.2), crust));
      }
    }
    const top = bank.face(0.1, 1);
    const oak = growTree(TREES.oak, 519, c.detail);
    const leaf = leafMaterial(TREES.oak);
    const crown = new THREE.Mesh(oak.leaves!, leaf.material);
    crown.customDepthMaterial = leaf.depth as THREE.MeshDepthMaterial;
    const trunk = new THREE.Mesh(oak.wood, woodMaterial(c.surfaces, 'bark'));
    for (const m of [trunk, crown]) m.position.set(0.1, top.y - 0.16, top.z - 0.92);
    g.add(trunk, crown);
    const fern = plantMaterial({ persist: 0.8 });
    const places: Place[] = Array.from({ length: 13 }, (_, i) => {
      const x = (i / 12 - 0.5) * 4.2 + rng.gauss() * 0.12, lip = bank.face(x, 1);
      return { x, y: lip.y - 0.02, z: lip.z - 0.22 - rng.next() * 0.5, turn: rng.range(0, 6.28), scale: rng.range(0.4, 0.75) };
    }).filter((p) => Math.abs(p.x - 0.1) > 0.7);
    g.add(scatterMesh(fernGeometry(4), fern.material, fern.depth, places, true));
    return { object: g, colliders: [-2.1, -1.4, -0.7, 0, 0.7, 1.4, 2.1].map((x) => ({ x, z: -0.75, r: 0.85 })), look: [0.05, 0.72, -0.05], eye: [0.45, 1.02, 1.75] };
  },

  'limestone-wash'(_e, c, k) {
    const g = new THREE.Group();
    const [px, pz] = _e.position;
    const rng = new Rng(77);
    const places: Place[] = [];
    for (let i = 0; i < 900; i++) {
      const t = rng.next();
      const x = px + (t - 0.42) * 9 + rng.gauss() * 0.4, z = pz + (t - 0.42) * 5.5 + rng.gauss() * (0.35 + t * 0.7);
      places.push({ x, y: c.terrain.height(x, z) - 0.005, z, scale: rng.range(0.02, 0.075) * (rng.next() < 0.05 ? 2.2 : 1), turn: rng.range(0, 6.28) });
    }
    const pale = rockMaterial(c.surfaces, 0, '#fff6df');
    pale.color.multiplyScalar(2.1);
    [0, 1, 2].forEach((v) => g.add(scatterMesh(rockGeometry(v + 60, 2), pale, null, places.filter((_, i) => i % 3 === v), true)));
    // Quarry sign and marker posts along the road.
    const post = k.mat('#8b7557', { finish: 'wood', rough: 0.95 });
    const sign = printed(360, 200, (p, w, h) => {
      p.fillStyle = '#ddd5bd';
      p.fillRect(0, 0, w, h);
      p.fillStyle = '#3a3f36';
      p.font = '700 40px Georgia';
      p.fillText('Quarry road', 58, 84);
      p.font = '26px Georgia';
      p.fillText('Limestone, resurfaced', 52, 132);
    });
    const sx = px + 2.3, sz = pz - 1.6, sy = c.terrain.height(sx, sz);
    g.add(k.box(0.08, 1.4, 0.08, post, [sx, sy + 0.62, sz]), k.box(0.72, 0.4, 0.03, k.mat('#ffffff', { map: sign, finish: 'paint' }), [sx, sy + 1.2, sz + 0.05], [0, -0.5, 0.02]));
    // Everything above is placed in world space.
    g.position.set(-px, 0, -pz);
    return { object: k.group(g), free: true, heals: true, look: [0, 0.05, 0], eye: [-0.9, 1.45, 1.6] };
  },

  'water-sampler'(_e, c, k) {
    const g = new THREE.Group();
    const plank = k.mat('#8f7a5c', { finish: 'wood', rough: 0.92 });
    const level = (c.terrain.spec.waterLevel ?? 0) - c.terrain.height(..._e.position);
    for (let i = 0; i < 9; i++) g.add(k.box(1.3, 0.045, 0.19, plank, [0, level + 0.42, -1.1 + i * 0.205], [0, 0.01 * ((i % 3) - 1), 0]));
    for (const x of [-0.55, 0.55]) for (const z of [-1.05, 0.5]) g.add(k.cyl(0.055, 0.055, 2.2, plank, [x, level - 0.3, z], [0, 0, 0], 14));
    const clear = k.mat('#dbe9e6', { rough: 0.06, opacity: 0.42 });
    const rack = k.box(0.5, 0.05, 0.16, k.mat(WOOD, { finish: 'wood' }), [-0.3, level + 0.47, -0.35]);
    g.add(rack);
    ['#8b9a3f', '#7f8f3a', '#a4ad5b'].forEach((color, i) => {
      const x = -0.46 + i * 0.16;
      g.add(k.lathe([[0.001, 0], [0.042, 0], [0.045, 0.01], [0.045, 0.14], [0.026, 0.17], [0.026, 0.2]], clear, [x, level + 0.5, -0.35]), k.cyl(0.04, 0.04, 0.11, k.mat(color, { rough: 0.2, opacity: 0.85 }), [x, level + 0.565, -0.35]), k.cyl(0.03, 0.03, 0.03, k.mat('#c2602c', { rough: 0.5 }), [x, level + 0.71, -0.35]));
    });
    // Secchi disc on its line.
    const disc = k.group();
    for (let i = 0; i < 4; i++) disc.add(k.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.012, 24, 1, false, (i * Math.PI) / 2, Math.PI / 2), i % 2 ? k.mat('#efece0') : k.mat('#1b1f1d')));
    disc.position.set(0.32, level + 0.455, -0.2);
    g.add(disc, k.tube([[0.32, level + 0.46, -0.2], [0.42, level + 0.47, 0], [0.22, level + 0.455, 0.12], [0.4, level + 0.455, 0.22]], 0.005, k.mat('#d8cfae'), 40, 6));
    return { object: g, look: [-0.05, level + 0.55, -0.35], eye: [0.35, level + 1.85, 0.95] };
  },

  pondweed(e, _c, k) {
    const g = new THREE.Group();
    const wood = k.mat(WOOD, { finish: 'wood' });
    const steel = k.mat('#6f7a76', { metal: 0.7, rough: 0.5 });
    g.add(k.cyl(0.016, 0.016, 1.9, wood, [0.5, 0.08, 0.1], [Math.PI / 2, 0, 0.7], 12), k.box(0.42, 0.03, 0.04, steel, [-0.15, 0.08, -0.6], [0, 0.85, 0]));
    for (let i = 0; i < 9; i++) g.add(k.cyl(0.005, 0.003, 0.14, steel, [-0.15 + (i - 4) * 0.03, 0.02, -0.6 + (i - 4) * -0.034], [0.3, 0, 0], 6));
    const rng = new Rng(29);
    const filmed = leafPicture(k, e, '#e2dcc0');
    for (let i = 0; i < 64; i++) {
      const a = rng.range(0, 6.28), r = Math.sqrt(rng.next()) * 0.34, len = rng.range(0.13, 0.2);
      const leaf = new THREE.PlaneGeometry(len, len, 4, 8);
      const p = leaf.attributes.position;
      for (let v = 0; v < p.count; v++) p.setZ(v, Math.sin((p.getY(v) / len + 0.5) * Math.PI) * 0.02 - Math.abs(p.getX(v)) * 0.25);
      leaf.computeVertexNormals();
      g.add(k.mesh(leaf, filmed, [-0.25 + Math.cos(a) * r, 0.045 + (0.34 - r) * 0.32 * rng.next(), -0.45 + Math.sin(a) * r], [-Math.PI / 2 + rng.gauss() * 0.3, rng.gauss() * 0.28, rng.range(0, 6.28)]));
    }
    for (let i = 0; i < 12; i++) g.add(k.tube([[-0.3 + rng.gauss() * 0.1, 0.05, -0.4], [-0.2 + rng.gauss() * 0.2, 0.09, -0.2 + rng.gauss() * 0.1], [rng.gauss() * 0.24, 0.03, -0.1 + rng.gauss() * 0.2]], 0.005, k.mat('#6d6a34', { rough: 0.3 }), 20, 6));
    return { object: g, look: [-0.22, 0.05, -0.4], eye: [0.18, 0.85, 0.42] };
  },

  'inflow-ditch'(e, c, k) {
    const g = new THREE.Group();
    const concrete = k.mat('#aaa595', { finish: 'stone', rough: 0.95, double: true });
    const level = (c.terrain.spec.waterLevel ?? 0) - c.terrain.height(...e.position);
    g.add(k.mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.6, 40, 1, true), concrete, [0, level + 0.16, -1.5], [Math.PI / 2, 0, 0]), k.mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.58, 40, 1, true), k.mat('#4d4a3f', { double: true, rough: 1 }), [0, level + 0.16, -1.5], [Math.PI / 2, 0, 0]), k.mesh(new THREE.RingGeometry(0.34, 0.42, 40), concrete, [0, level + 0.16, -0.7]));
    for (const s of [-1, 1]) g.add(k.box(1.0, 1.3, 0.22, concrete, [s * 0.85, level + 0.02, -0.95], [0, s * -0.35, 0], 0.03));
    g.add(k.box(1.1, 0.24, 0.24, concrete, [0, level + 0.7, -0.95], undefined, 0.03));
    // Brown field water slides out of the pipe and fans into the ditch.
    const streaks = printed(256, 512, (p, w, h) => {
      const rng = new Rng(17);
      p.clearRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const x = rng.range(0, w), y = rng.range(-60, h), len = rng.range(60, 260);
        p.strokeStyle = `rgba(${rng.next() < 0.4 ? '150,122,82' : '72,52,30'},${rng.range(0.03, 0.15)})`;
        p.lineWidth = rng.range(0.6, 9);
        for (const off of [0, -h]) {
          p.beginPath();
          p.moveTo(x, y + off);
          p.bezierCurveTo(x + rng.gauss() * 8, y + off + len * 0.3, x + rng.gauss() * 8, y + off + len * 0.6, x, y + off + len);
          p.stroke();
        }
      }
    });
    streaks.wrapT = THREE.RepeatWrapping;
    const NX = 24, NZ = 90;
    const run = (rise: number): THREE.PlaneGeometry => {
      const strip = new THREE.PlaneGeometry(1, 1, NX, NZ);
      const p = strip.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = 0.5 - p.getY(i), x = p.getX(i), z = -1.35 + t * 8.2;
        const out = Math.max(0, z + 0.7);
        const width = 0.56 + 1.7 * smoothstep(0, 3.4, out);
        const fall = 0.07 * (1 - smoothstep(0, 0.5, out));
        p.setXYZ(i, x * width + Math.sin(z * 1.1) * 0.1 * smoothstep(0, 2, out), level + 0.014 + fall + (fall > 0.01 ? x * x * 0.3 * (1 - out) : 0) + rise + Math.sin(z * 21 + x * 9) * 0.004 * (1 - t), z);
      }
      strip.computeVertexNormals();
      return strip;
    };
    const fade = printed(64, 256, (p, w, h) => {
      const d = p.createLinearGradient(0, 0, 0, h);
      d.addColorStop(0, '#fff');
      d.addColorStop(0.5, '#bbb');
      d.addColorStop(1, '#000');
      p.fillStyle = d;
      p.fillRect(0, 0, w, h);
      const e = p.createLinearGradient(0, 0, w, 0);
      e.addColorStop(0, 'rgba(0,0,0,.9)');
      e.addColorStop(0.25, 'rgba(0,0,0,0)');
      e.addColorStop(0.75, 'rgba(0,0,0,0)');
      e.addColorStop(1, 'rgba(0,0,0,.9)');
      p.fillStyle = e;
      p.fillRect(0, h * 0.1, w, h);
    });
    fade.colorSpace = THREE.NoColorSpace;
    const mud = k.mat('#5f4a2f', { rough: 0.09, opacity: 0.94, double: true });
    mud.alphaMap = fade;
    mud.depthWrite = false;
    const foam = k.mat('#ffffff', { map: streaks, rough: 0.2, opacity: 0.9 });
    foam.alphaMap = fade;
    foam.depthWrite = false;
    const under = k.mesh(run(0), mud), over = k.mesh(run(0.006), foam);
    under.renderOrder = 21;
    over.renderOrder = 22;
    under.userData.flat = over.userData.flat = true;
    g.add(under, over);
    // What is left of the reed belt: rows of cut stumps on both banks.
    const rng = new Rng(9);
    const cos = Math.cos(e.turn ?? 0), sin = Math.sin(e.turn ?? 0);
    const ground = (x: number, z: number) => c.terrain.height(e.position[0] + x * cos + z * sin, e.position[1] - x * sin + z * cos) - c.terrain.height(...e.position);
    const stumps: Place[] = [];
    for (let i = 0; i < 520; i++) {
      const side = i % 2 ? 1 : -1, clump = Math.floor(rng.next() * 9);
      const x = side * (1.05 + rng.next() * 0.75) + rng.gauss() * 0.06, z = -0.4 + clump * 0.75 + rng.gauss() * 0.2;
      const y = ground(x, z);
      if (y < level - 0.18) continue;
      stumps.push({ x, z, y: y - 0.02, turn: rng.range(0, 6.28), tilt: rng.gauss() * 0.12, scale: rng.range(0.7, 1.35) });
    }
    const stem = new THREE.CylinderGeometry(0.0085, 0.0105, 0.17, 9).translate(0, 0.085, 0);
    const cap = new THREE.CylinderGeometry(0.0068, 0.0068, 0.004, 9).translate(0, 0.171, 0);
    g.add(scatterMesh(stem, k.mat('#a4935c', { rough: 0.85, finish: 'wood' }), null, stumps, true), scatterMesh(cap, k.mat('#efe3b8', { rough: 0.8 }), null, stumps));
    // Algae gathers in rafts along the quiet edges.
    const algae = k.mat('#5a6a2a', { rough: 0.85, finish: 'soil' });
    const rafts: THREE.Object3D[] = [];
    for (let i = 0; i < 12; i++) {
      const raft = new THREE.CircleGeometry(1, 46);
      const p = raft.attributes.position;
      for (let v = 1; v < p.count; v++) {
        const s = 0.84 + 0.2 * c.terrain.noise.n2(p.getX(v) * 1.1 + i * 9, p.getY(v) * 1.1);
        p.setXY(v, p.getX(v) * s, p.getY(v) * s);
      }
      const side = i % 2 ? 1 : -1, z = 0.7 + i * 0.52;
      const m = k.mesh(raft, algae, [side * (0.78 + z * 0.13 + rng.next() * 0.25), level + 0.016 + i * 0.0006, z], [-Math.PI / 2, 0, rng.range(0, 6)]);
      m.scale.set(rng.range(0.16, 0.36), rng.range(0.26, 0.55), 1);
      m.userData.flat = true;
      rafts.push(m);
      g.add(m);
    }
    return {
      object: g, bare: 1.1, colliders: [{ x: -0.95, z: -1, r: 0.6 }, { x: 0.95, z: -1, r: 0.6 }, { x: 0, z: -1.4, r: 0.7 }], look: [0, level + 0.12, 0.25], eye: [1.35, level + 1.75, 2.9],
      update: (_dt, t) => {
        streaks.offset.y = (t * 0.32) % 1;
        // Cleaner water runs in once the site recovers.
        const clear = 1 - 0.88 * smoothstep(0.4, 0.9, G.uHealth.value);
        mud.opacity = 0.94 * clear;
        foam.opacity = 0.9 * clear;
        for (const a of rafts) a.visible = clear > 0.45;
      },
    };
  },

  'dip-tray'(_e, _c, k) {
    const g = new THREE.Group();
    const white = k.mat('#edeae0', { rough: 0.35, finish: 'paint' });
    g.add(k.box(0.62, 0.015, 0.42, white, [0, 0.05, 0]));
    for (const s of [-1, 1]) g.add(k.box(0.62, 0.07, 0.015, white, [0, 0.08, s * 0.21]), k.box(0.015, 0.07, 0.42, white, [s * 0.31, 0.08, 0]));
    g.add(k.box(0.59, 0.03, 0.39, k.mat('#93a07a', { rough: 0.05, opacity: 0.55 }), [0, 0.075, 0], undefined, 0.002));
    const rng = new Rng(13);
    const red = k.mat('#a8332a', { rough: 0.35 });
    for (let i = 0; i < 16; i++) {
      const x = rng.range(-0.26, 0.26), z = rng.range(-0.17, 0.17), a = rng.range(0, 6.28);
      g.add(k.tube([[x, 0.066, z], [x + Math.cos(a) * 0.016, 0.068, z + Math.sin(a) * 0.016], [x + Math.cos(a + 1) * 0.03, 0.066, z + Math.sin(a + 1) * 0.03]], 0.0028, red, 12, 6));
    }
    const steel = k.mat(STEEL, { metal: 0.8, rough: 0.35 });
    g.add(k.cyl(0.013, 0.013, 1.5, k.mat(WOOD, { finish: 'wood' }), [0.72, 0.06, 0.2], [Math.PI / 2, 0, -0.35], 12), k.mesh(new THREE.TorusGeometry(0.16, 0.008, 10, 36), steel, [0.42, 0.09, -0.62], [Math.PI / 2 - 0.15, 0, 0]));
    g.add(k.mesh(new THREE.SphereGeometry(0.155, 28, 14, 0, 6.29, Math.PI / 2, Math.PI / 2), k.mat('#cdd2bd', { double: true, opacity: 0.6, finish: 'cloth' }), [0.42, 0.09, -0.62]));
    g.add(k.cyl(0.035, 0.035, 0.09, k.mat('#dbe9e6', { rough: 0.08, opacity: 0.45 }), [-0.45, 0.06, 0.1]), k.cyl(0.036, 0.036, 0.018, k.mat('#46655b'), [-0.45, 0.11, 0.1]));
    return { object: g, look: [0, 0.07, 0], eye: [0.15, 0.95, 0.8] };
  },

  spring(e, c, k) {
    const g = new THREE.Group();
    const [px, pz] = e.position;
    const { geometry, lip, floor } = basinGeometry(c.terrain, px, pz);
    const level = lip - 0.09;
    const rng = new Rng(51);
    g.add(k.mesh(geometry, earthMaterial(c.surfaces, 'path')));
    // Clean gravel on the bottom, every stone in view.
    const tones = ['#d9cfb6', '#a99c85', '#8c8f88', '#c2a37b', '#ece6d6'];
    tones.forEach((tone, v) => {
      const list: Place[] = Array.from({ length: 95 }, () => {
        const a = rng.range(0, 6.283), r = Math.sqrt(rng.next()) * 1.02;
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: floor(r), turn: rng.range(0, 6.28), tilt: rng.gauss() * 0.3, scale: rng.range(0.022, 0.062) * (rng.next() < 0.1 ? 1.6 : 1) };
      });
      const pebble = rockGeometry(v + 200, 3, 0.35).scale(1.15, 0.62, 0.95);
      g.add(scatterMesh(pebble, k.mat(tone, { finish: 'stone', rough: 0.7 }), null, list, true));
    });
    const stone = rockMaterial(c.surfaces, 0.55);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * 6.283 + rng.gauss() * 0.05, r = 1.1 + rng.range(-0.05, 0.12);
      const m = k.mesh(rockGeometry(i + 80, 5), stone, [Math.cos(a) * r, lip - 0.03, Math.sin(a) * r], [0, rng.range(0, 6), 0]);
      const size = rng.range(0.16, 0.3);
      m.scale.set(size * 1.15, size * 0.72, size);
      g.add(m);
    }
    const water = k.mat('#7fb5ad', { rough: 0.02, metal: 0, opacity: 0.26 });
    water.depthWrite = false;
    const surface = k.mesh(new THREE.CircleGeometry(1.06, 64), water, [0, level, 0], [-Math.PI / 2, 0, 0]);
    surface.renderOrder = 21;
    surface.userData.flat = true;
    g.add(surface);
    const line = k.mat('#ffffff', { opacity: 0.2, rough: 0.1 });
    line.depthWrite = false;
    const rings = Array.from({ length: 3 }, () => k.mesh(new THREE.RingGeometry(0.985, 1, 64), line, [0.12, level + 0.004, -0.06], [-Math.PI / 2, 0, 0]));
    rings.forEach((r) => { r.renderOrder = 22; r.userData.flat = true; });
    g.add(...rings);
    return {
      object: g, bare: 1.25, colliders: [{ x: 0, z: 0, r: 1.15 }], look: [0, level - 0.08, 0], eye: [0.35, level + 1.15, 1.3],
      update: (_dt, t) => rings.forEach((r, i) => { const s = (t * 0.22 + i / 3) % 1; r.scale.setScalar(0.05 + s * 0.8); r.visible = s < 0.95; }),
    };
  },
};

export function buildProp(e: EvidenceDef, c: Context): Prop {
  const build = BUILD[e.prop];
  if (!build) throw new Error(`No builder for prop "${e.prop}"`);
  return build(e, c, new Kit());
}
