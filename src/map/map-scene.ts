import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mix, type Rgb } from '../core/color';
import { rgb } from '../render/color';
import { clamp, damp, lerp, Noise, smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import { INVESTIGATIONS } from '../data/investigations';
import { WORLDS } from '../data/worlds';
import type { Engine, View } from '../render/engine';
import { disposeTree, G, wild } from '../render/shared';
import type { Grade } from '../render/tone';
import type { LocationStatus } from '../systems/progression';
import { Kit, settle } from '../world/kit';

export interface SiteState {
  id: string;
  status: LocationStatus;
  /** 0 failing, 1 restored. */
  health: number;
}

/** Where each location stands on the model. */
export const SITES: Record<string, { x: number; z: number; r: number }> = {
  'willow-grove': { x: -7.2, z: 2.6, r: 3.5 },
  'silent-meadow': { x: -1.6, z: -4.2, r: 3.4 },
  'root-valley': { x: 6.4, z: -1.9, r: 3.5 },
  'forgotten-wetlands': { x: 2.4, z: 5, r: 3.6 },
};


/** A soft lump. Corners are shared, so it shades as one round surface. */
function ball(radius: number, detail: number, rough: number, seed = 1): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(radius, detail);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw, radius * 1e-3), n = new Noise(seed), p = g.attributes.position;
  for (let i = 0; rough && i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + rough * n.fbm((x * 1.6) / radius + 5, (z * 1.6 + y) / radius);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A hand-built relief model of the region. Places that are not open yet are left unpainted. */
export class MapScene implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  readonly grade: Grade = { exposure: 1 };
  readonly pointer = new THREE.Vector2();
  private readonly noise = new Noise(311);
  private readonly k = new Kit();
  private readonly target = new THREE.Vector3(0, 0, -1.9);
  private readonly aim = new THREE.Vector3(0, 0, -1.9);
  private zoom = 1;
  private zoomTo = 1;
  private rings = new Map<string, THREE.Mesh>();
  private readonly flags: THREE.Object3D[] = [];
  private readonly mist: THREE.Object3D[] = [];
  private readonly paths: THREE.CatmullRomCurve3[] = [];

  constructor(engine: Engine, private readonly sites: SiteState[]) {
    this.scene.background = new THREE.Color('#1d3a35');
    this.makePaths();
    this.ground();
    this.water();
    this.trees(engine.quality.name === 'lowest' ? 0.4 : engine.quality.name === 'low' ? 0.65 : 1);
    this.features();
    this.markers();
    this.table();
    this.clouds();
    const key = new THREE.DirectionalLight('#ffeccb', 3.1);
    key.position.set(-17, 23, 9);
    if (engine.quality.shadow) {
      key.castShadow = true;
      key.shadow.mapSize.setScalar(Math.min(2048, engine.quality.shadow));
      Object.assign(key.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 4, far: 70 });
      key.shadow.bias = -0.0008;
      key.shadow.normalBias = 0.05;
    }
    this.scene.add(key, new THREE.HemisphereLight('#d6ebf2', '#8a7a55', 1.7));
  }

  enter(): void {
    G.uFog.value.set(0, 0, 0, 0);
    G.uSunDir.value.set(-0.57, 0.77, 0.3).normalize();
    G.uSunColor.value.set('#ffe2b4');
    G.uPulse.value.w = 0;
    G.uPlayer.value.set(0, -99, 0);
  }

  private state(id: string): SiteState {
    return this.sites.find((s) => s.id === id)!;
  }

  // ---- shape of the land --------------------------------------------------

  /** 1 inside the Withering Forest, 0 outside. */
  private home(x: number, z: number): number {
    const d = Math.hypot(x / 12.6, (z - 0.4) / 9.6) + this.noise.fbm(x * 0.16, z * 0.16) * 0.2;
    return smoothstep(1.02, 0.86, d);
  }

  private region(x: number, z: number): { id: string; m: number } {
    let best = { id: '', m: 0 };
    for (const w of WORLDS) {
      if (w.playable) continue;
      const d = Math.hypot((x - w.at[0]) / 4.7, (z - w.at[1]) / 3.8) + this.noise.fbm(x * 0.3 + 9, z * 0.3) * 0.3;
      const m = smoothstep(1, 0.72, d);
      if (m > best.m) best = { id: w.id, m };
    }
    return best;
  }

  private stream(x: number, z: number): number {
    // One stream links the grove, the valley and the wetland.
    const course = 6.2 + Math.sin(x * 0.42 + 0.6) * 1.1 - smoothstep(-2, -9, x) * 5.4 + smoothstep(1, 8, x) * -6.6;
    return Math.abs(z - course) * 0.82;
  }

  private height(x: number, z: number): number {
    const n = this.noise;
    const home = this.home(x, z);
    let h = 0;
    if (home > 0) {
      let land = 0.75 + n.fbm(x * 0.17, z * 0.17) * 0.75 + n.fbm(x * 0.6, z * 0.6) * 0.16;
      const valley = SITES['root-valley'];
      const vx = x - valley.x, vz = z - valley.z;
      land += Math.exp(-((Math.hypot(vx + 1.3, vz + 3.2) / 2.1) ** 2)) * 1.9 + Math.exp(-((Math.hypot(vx - 3.1, vz + 0.4) / 1.9) ** 2)) * 1.6;
      const meadow = SITES['silent-meadow'];
      land = lerp(land, 0.95 + n.fbm(x * 0.3, z * 0.3) * 0.12, Math.exp(-((Math.hypot(x - meadow.x, z - meadow.z) / 2.9) ** 4)));
      const wet = SITES['forgotten-wetlands'];
      const w = Math.exp(-((Math.hypot(x - wet.x, z - wet.z) / 3.3) ** 4));
      land = lerp(land, 0.42 + n.fbm(x * 0.8 + 4, z * 0.8) * 0.5, w);
      land -= smoothstep(0.55, 0.05, this.stream(x, z)) * 0.55 * (1 - w);
      h = Math.max(0.05, land) * home;
    }
    const r = this.region(x, z);
    if (r.m > 0) {
      let land = 0.35 + n.fbm(x * 0.5, z * 0.5) * 0.3;
      if (r.id === 'mountain') land += Math.max(0, 1 - Math.abs(n.fbm(x * 0.42 + 3, z * 0.42 + 8)) * 2.6) * 3 * r.m;
      if (r.id === 'desert') land += Math.abs(Math.sin(x * 1.1 + n.fbm(x * 0.4, z * 0.4) * 4)) * 0.5;
      if (r.id === 'coast') land -= smoothstep(-0.05, 0.25, n.fbm(x * 0.35 + 20, z * 0.35)) * 0.45;
      if (r.id === 'rainforest') land += 0.3;
      h = Math.max(h, land * r.m);
    }
    return h;
  }

  private pathDistance(x: number, z: number): number {
    let d = 9;
    for (const c of this.paths) for (const p of c.getPoints(26)) d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return d;
  }

  private makePaths(): void {
    const order = INVESTIGATIONS.map((i) => SITES[i.id]);
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1], b = order[i];
      const bend = i % 2 ? 1 : -1;
      const nx = -(b.z - a.z) * 0.16 * bend, nz = (b.x - a.x) * 0.16 * bend;
      const pts = [0, 0.35, 0.7, 1].map((t) => new THREE.Vector3(lerp(a.x, b.x, t) + nx * Math.sin(t * Math.PI), 0, lerp(a.z, b.z, t) + nz * Math.sin(t * Math.PI)));
      this.paths.push(new THREE.CatmullRomCurve3(pts));
    }
  }

  private ground(): void {
    const W = 54, D = 40;
    const g = new THREE.PlaneGeometry(W, D, 190, 140).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const color = new Float32Array(p.count * 3);
    const paint = new Float32Array(p.count);
    const pal = {
      paper: rgb('#e9d9b0'), raw: rgb('#f3e6c4'), grass: rgb('#86b548'), moss: rgb('#5f9a48'), dry: rgb('#d0a85a'), sand: rgb('#dcc07f'), rock: rgb('#a9a294'), chalk: rgb('#f1e9d2'), mud: rgb('#7d7048'), meadow: rgb('#b4cb55'), road: rgb('#ecd29a'),
    };
    const pathPoints = this.paths.flatMap((c) => c.getPoints(60));
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const h = this.height(x, z);
      p.setY(i, h);
      const home = this.home(x, z);
      let c = pal.paper;
      if (home > 0.02) {
        const n = this.noise.fbm(x * 0.5, z * 0.5);
        let land = mix(pal.moss, pal.grass, clamp(0.5 + n * 1.2));
        for (const s of this.sites) {
          const at = SITES[s.id];
          const m = Math.exp(-((Math.hypot(x - at.x, z - at.z) / at.r) ** 4));
          if (m < 0.02) continue;
          const local = s.id === 'silent-meadow' ? pal.meadow : s.id === 'root-valley' ? mix(pal.grass, pal.chalk, clamp(n * 1.5)) : s.id === 'forgotten-wetlands' ? mix(pal.mud, pal.grass, clamp(0.4 + n)) : pal.grass;
          land = mix(land, mix(pal.dry, local, clamp(s.health * 1.2)), m * 0.85);
          if (s.status === 'locked') land = mix(land, pal.raw, m * 0.72);
        }
        land = mix(land, pal.mud, smoothstep(0.5, 0.12, this.stream(x, z)) * 0.75);
        const slope = Math.abs(this.height(x + 0.12, z) - h) + Math.abs(this.height(x, z + 0.12) - h);
        land = mix(land, pal.rock, smoothstep(0.13, 0.26, slope) * 0.8);
        let pd = 9;
        for (const q of pathPoints) pd = Math.min(pd, Math.hypot(q.x - x, q.z - z));
        land = mix(land, pal.road, smoothstep(0.2, 0.1, pd) * 0.9);
        c = mix(pal.paper, land, smoothstep(0.05, 0.4, home));
      }
      const r = this.region(x, z);
      if (r.m > 0.02) c = mix(c, pal.raw, r.m);
      color.set(c, i * 3);
      paint[i] = home;
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 1));
    const m = wild(new THREE.MeshLambertMaterial({ vertexColors: true }), {
      vertexHead: 'attribute float aPaint; varying float vPaint; varying float vH;', vertex: 'vPaint = aPaint; vH = position.y;', fragmentHead: 'varying float vPaint; varying float vH;',
      // Flat paper carries drawn contour lines.
      color: /* glsl */ `
        float line = abs(fract(vH * 5.0 + 0.5) - 0.5) / max(fwidth(vH * 5.0), 0.0001);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.24, 0.13), (1.0 - smoothstep(0.5, 1.6, line)) * (1.0 - vPaint) * smoothstep(0.015, 0.06, vH) * 0.6);
        vec2 gridP = abs(fract(vWild.xz / 4.0) - 0.5) / fwidth(vWild.xz / 4.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.27, 0.16), (1.0 - smoothstep(0.4, 1.3, min(gridP.x, gridP.y))) * 0.17 * (1.0 - vPaint) * (1.0 - smoothstep(0.02, 0.05, vH)));`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = mesh.castShadow = true;
    this.scene.add(mesh);
  }

  private water(): void {
    const m = wild(new THREE.MeshLambertMaterial({ color: '#4fb0b4' }), {
      color: `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.32, 0.06), smoothstep(4.0, 1.5, distance(vWild.xz, vec2(${SITES['forgotten-wetlands'].x.toFixed(2)}, ${SITES['forgotten-wetlands'].z.toFixed(2)}))) * ${(1 - this.state('forgotten-wetlands').health).toFixed(2)});`,
    });
    // Drawn only well inside the forest, where the land dips below the water line.
    const g = new THREE.PlaneGeometry(27, 21, 54, 42).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const index = g.index!.array;
    const keep: number[] = [];
    const inside = Array.from({ length: p.count }, (_, i) => this.home(p.getX(i), p.getZ(i)) > 0.96);
    for (let i = 0; i < index.length; i += 3) if (inside[index[i]] && inside[index[i + 1]] && inside[index[i + 2]]) keep.push(index[i], index[i + 1], index[i + 2]);
    g.setIndex(keep);
    const pool = new THREE.Mesh(g, m);
    pool.position.y = 0.4;
    pool.receiveShadow = true;
    this.scene.add(pool);
  }

  /** A little tree made of soft round clumps, shaded darker underneath. */
  private crown(seed: number, kind: 'round' | 'pine' | 'willow'): THREE.BufferGeometry {
    const rng = new Rng(seed);
    const parts: THREE.BufferGeometry[] = [];
    if (kind === 'pine') {
      for (let i = 0; i < 4; i++) parts.push(new THREE.ConeGeometry(0.34 - i * 0.07, 0.44 - i * 0.03, 11, 1, true).rotateY(i * 0.7 + seed).translate(0, 0.36 + i * 0.21, 0));
    } else {
      const wide = kind === 'willow' ? 1.12 : 1;
      const clumps = [[0, 0.66, 0, 0.29], ...Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * 6.283 + rng.range(-0.3, 0.3); return [Math.cos(a) * 0.2, 0.52 + rng.range(-0.05, 0.07), Math.sin(a) * 0.2, rng.range(0.18, 0.23)]; })];
      for (const [x, y, z, r] of clumps) parts.push(ball(r, 1, 0).scale(wide, kind === 'willow' ? 1.18 : 0.92, wide).translate(x * wide, y - (kind === 'willow' && y < 0.6 ? 0.1 : 0), z * wide));
    }
    const g = mergeGeometries(parts.map((q) => (q.deleteAttribute('uv'), q)))!;
    const p = g.attributes.position, shade = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) shade.fill(0.66 + 0.5 * smoothstep(0.25, 0.95, p.getY(i)), i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    return g;
  }

  private trees(detail: number): void {
    const rng = new Rng(909);
    const lists: Record<'round' | 'pine' | 'willow' | 'raw', { x: number; z: number; s: number; c: Rgb }[]> = { round: [], pine: [], willow: [], raw: [] };
    const green = [rgb('#4f9440'), rgb('#6aa844'), rgb('#8cbb4c'), rgb('#3d8048')];
    const tan = [rgb('#d99a3e'), rgb('#c07f3a'), rgb('#e3b552')];
    const plain = rgb('#efe2c0');
    const want = Math.round(900 * detail);
    for (let t = 0; t < want * 5; t++) {
      if (lists.round.length + lists.pine.length + lists.willow.length > want) break;
      const x = rng.range(-13, 13), z = rng.range(-10, 11);
      if (this.home(x, z) < 0.75 || this.height(x, z) < 0.55 || this.stream(x, z) < 0.45) continue;
      let site: SiteState | null = null, near = 9;
      for (const s of this.sites) { const d = Math.hypot(x - SITES[s.id].x, z - SITES[s.id].z) / SITES[s.id].r; if (d < near) { near = d; site = s; } }
      const inside = near < 0.95;
      if (near < 0.22) continue;
      if (inside && site!.id === 'silent-meadow' && rng.next() < 0.965) continue;
      if (inside && site!.id === 'forgotten-wetlands' && rng.next() < 0.8) continue;
      if (inside && rng.next() < 0.42) continue;
      if (this.noise.fbm(x * 0.35 + 40, z * 0.35) < -0.12 && !inside) continue;
      if (this.pathDistance(x, z) < 0.34) continue;
      let c = rng.pick(green);
      if (inside) c = mix(rng.pick(tan), c, clamp(site!.health * 1.15 + rng.range(-0.15, 0.1)));
      if (inside && site!.status === 'locked') c = mix(c, plain, 0.7);
      const kind = inside && site!.id === 'willow-grove' ? (rng.next() < 0.75 ? 'willow' : 'round') : inside && site!.id === 'root-valley' ? 'round' : this.height(x, z) > 1.35 || rng.next() < 0.3 ? 'pine' : 'round';
      const k = rng.range(0.85, 1.12);
      lists[kind].push({ x, z, s: rng.range(0.62, 1.15) * (kind === 'willow' ? 1.25 : 1), c: [c[0] * k, c[1] * k, c[2] * k] });
    }
    // Unpainted card trees stand on the regions still to come.
    for (const w of WORLDS) {
      const n = { rainforest: 210, endangered: 70, coast: 80, mountain: 30, desert: 0 }[w.id] ?? 0;
      for (let i = 0, t = 0; i < n * detail && t < n * 9; t++) {
        const x = w.at[0] + rng.range(-5, 5), z = w.at[1] + rng.range(-4, 4);
        const r = this.region(x, z);
        if (r.id !== w.id || r.m < 0.8 || this.height(x, z) > 1.5 || this.height(x, z) < 0.22) continue;
        lists.raw.push({ x, z, s: rng.range(0.5, 1) * (w.id === 'rainforest' ? 1.35 : 0.85), c: mix(plain, rgb('#d9c99e'), rng.next()) });
        i++;
      }
    }
    const leaf = wild(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const wood = this.k.mat('#5a4430');
    const trunk = new THREE.CylinderGeometry(0.035, 0.06, 0.5, 6, 1, true).translate(0, 0.25, 0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (const [name, list] of Object.entries(lists)) {
      if (!list.length) continue;
      const kinds = name === 'raw' ? (['round'] as const) : ([name as 'round'] as const);
      const variants = 3;
      for (let v = 0; v < variants; v++) {
        const part = list.filter((_x, i) => i % variants === v);
        if (!part.length) continue;
        const crown = new THREE.InstancedMesh(this.crown(v * 13 + 5, kinds[0]), leaf, part.length);
        const stem = new THREE.InstancedMesh(trunk, wood, part.length);
        part.forEach((t, i) => {
          m.compose(new THREE.Vector3(t.x, this.height(t.x, t.z) - 0.03, t.z), q.setFromAxisAngle(up, i * 2.4), new THREE.Vector3(t.s * 0.82, t.s * 0.82, t.s * 0.82));
          crown.setMatrixAt(i, m);
          stem.setMatrixAt(i, m);
          crown.setColorAt(i, c.setRGB(...t.c));
        });
        crown.castShadow = crown.receiveShadow = stem.castShadow = true;
        this.scene.add(crown, stem);
      }
    }
  }

  private features(): void {
    const { k, scene } = this;
    const rng = new Rng(54);
    const props = new THREE.Group();
    const put = (o: THREE.Object3D, x: number, z: number, turn = 0) => { o.position.set(x, this.height(x, z), z); o.rotation.y = turn; props.add(o); };
    // Meadow flowers.
    const at = SITES['silent-meadow'], alive = this.state('silent-meadow');
    const petals = ['#fffaf0', '#c868c4', '#ee4b2b', '#ffd23a'];
    petals.forEach((hex, i) => {
      const n = Math.round(60 + 210 * alive.health);
      const dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 1), k.mat(alive.status === 'locked' ? '#cfc3a4' : hex), n);
      const m = new THREE.Matrix4();
      for (let j = 0; j < n; j++) {
        const a = rng.range(0, 6.28), r = (alive.health > 0.5 ? Math.sqrt(rng.next()) : 0.6 + rng.next() * 0.4) * at.r * 0.86;
        const x = at.x + Math.cos(a + i) * r, z = at.z + Math.sin(a + i) * r;
        dots.setMatrixAt(j, m.makeTranslation(x, this.height(x, z) + 0.07, z));
      }
      scene.add(dots);
    });
    // Reeds round the wetland, a quarry cut above the valley, and desert cactus in plain card.
    const wet = SITES['forgotten-wetlands'];
    const reed = new THREE.InstancedMesh(new THREE.ConeGeometry(0.025, 0.36, 3).translate(0, 0.18, 0), k.mat('#a8a552'), 260);
    const m = new THREE.Matrix4();
    for (let i = 0, t = 0; i < 260 && t < 9000; t++) {
      const x = wet.x + rng.range(-3.4, 3.4), z = wet.z + rng.range(-3.2, 3.2), h = this.height(x, z);
      if (h < 0.36 || h > 0.56) continue;
      reed.setMatrixAt(i++, m.makeRotationZ(rng.range(-0.15, 0.15)).setPosition(x, h - 0.02, z));
    }
    reed.castShadow = true;
    scene.add(reed);
    const v = SITES['root-valley'];
    for (let i = 0; i < 26; i++) put(k.mesh(new THREE.IcosahedronGeometry(rng.range(0.06, 0.16), 0), k.mat('#f1e9d2')), v.x + 2.1 + rng.range(-0.8, 0.9), v.z - 0.6 + rng.range(-0.8, 0.8));
    const desert = WORLDS.find((w) => w.id === 'desert')!.at;
    const card = k.mat('#e9dab2');
    for (let i = 0; i < 22; i++) {
      const s = rng.range(0.5, 1);
      put(k.group(k.mesh(new THREE.CapsuleGeometry(0.07 * s, 0.55 * s, 2, 6), card, [0, 0.3 * s, 0]), k.mesh(new THREE.CapsuleGeometry(0.045 * s, 0.2 * s, 2, 5), card, [0.14 * s, 0.36 * s, 0]), k.mesh(new THREE.CapsuleGeometry(0.04 * s, 0.13 * s, 2, 5), card, [-0.13 * s, 0.28 * s, 0])), desert[0] + rng.range(-3.4, 3.4), desert[1] + rng.range(-2.5, 2.5), rng.range(0, 6));
    }
    const glass = WORLDS.find((w) => w.id === 'endangered')!.at;
    const dome = k.group(k.cyl(0.95, 0.95, 0.16, card, [0, 0.08, 0]), k.mesh(new THREE.SphereGeometry(0.9, 12, 5, 0, 6.3, 0, 1.57), k.mat('#e8ecdf', { opacity: 0.4 }), [0, 0.16, 0]));
    for (let i = 0; i < 6; i++) dome.add(k.mesh(new THREE.TorusGeometry(0.91, 0.02, 4, 12, Math.PI), card, [0, 0.16, 0], [0, (i / 6) * Math.PI, 0]));
    put(dome, glass[0], glass[1]);
    settle(props);
    scene.add(props);
  }

  private markers(): void {
    const { k, scene } = this;
    const pole = k.mat('#ded3b6');
    for (const s of this.sites) {
      const at = SITES[s.id], y = this.height(at.x, at.z);
      const color = { locked: '#c9b98f', available: '#ffc23c', active: '#ffc23c', completed: s.health > 0.6 ? '#57b04a' : '#e0592f' }[s.status];
      const cloth = new THREE.PlaneGeometry(0.72, 0.42, 7, 1).translate(0.36, 0, 0);
      const flag = k.mesh(cloth, k.mat(color, { double: true }), [0.03, 1.5, 0]);
      flag.userData.cloth = cloth.attributes.position.clone();
      const g = k.group(k.cyl(0.03, 0.022, 1.8, pole, [0, 0.9, 0]), k.ball(0.055, k.mat('#c9a24e'), [0, 1.81, 0]), flag, k.cyl(0.24, 0.2, 0.08, k.mat('#6d5237'), [0, 0.03, 0]));
      g.position.set(at.x, y, at.z);
      g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      scene.add(g);
      this.flags.push(flag);
      if (s.status === 'available' || s.status === 'active') {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff0b0', transparent: true, depthWrite: false, depthTest: false }));
        ring.position.set(at.x, y + 0.22, at.z);
        this.rings.set(s.id, ring);
        scene.add(ring);
      }
    }
    // Stitched trail between the places.
    this.paths.forEach((c, i) => {
      const open = this.sites[i + 1].status !== 'locked';
      const pts = c.getSpacedPoints(Math.round(c.getLength() / 0.42));
      const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.05, 0.2), k.mat(open ? '#fff3cf' : '#c9ae78'), pts.length);
      const o = new THREE.Object3D();
      pts.forEach((p, j) => {
        const q = pts[Math.min(pts.length - 1, j + 1)], r = pts[Math.max(0, j - 1)];
        o.position.set(p.x, this.height(p.x, p.z) + 0.05, p.z);
        o.lookAt(p.x + q.x - r.x, o.position.y + this.height(q.x, q.z) - this.height(r.x, r.z), p.z + q.z - r.z);
        o.updateMatrix();
        dash.setMatrixAt(j, o.matrix);
      });
      dash.castShadow = true;
      scene.add(dash);
    });
  }

  private table(): void {
    const { k, scene } = this;
    const wood = k.mat('#8a5f3c');
    const woods = [wood, k.mat('#805636'), k.mat('#946743')];
    for (let i = 0; i < 9; i++) scene.add(k.box(110, 0.5, 11.9, woods[i % 3], [0, -1.36, -48 + i * 12], undefined, 0));
    const card = [k.mat('#d3bd87'), k.mat('#b99f69')];
    for (let i = 0; i < 7; i++) scene.add(k.box(54.2 + (i % 2) * 0.1, 0.15, 40.2 + (i % 2) * 0.1, card[i % 2], [0, -0.09 - i * 0.15, 0], undefined, 0.03));
    // Tools left on the board.
    const steel = k.mat('#b9beb9');
    const brass = k.mat('#a98b52');
    const comp = k.group(k.cyl(1.25, 1.2, 0.3, brass, [0, 0.15, 0], undefined, 24), k.cyl(1.08, 1.08, 0.02, k.mat('#ece3cb'), [0, 0.305, 0], undefined, 24), k.box(0.09, 0.02, 0.85, k.mat('#a4532f'), [0, 0.35, -0.42]), k.box(0.09, 0.02, 0.85, steel, [0, 0.35, 0.42]), k.cyl(0.07, 0.05, 0.08, brass, [0, 0.35, 0]));
    for (let i = 0; i < 24; i++) comp.add(k.box(0.02, 0.012, i % 6 ? 0.1 : 0.22, wood, [Math.sin((i / 24) * 6.283) * 0.93, 0.317, Math.cos((i / 24) * 6.283) * 0.93], [0, (i / 24) * 6.283, 0], 0.002));
    comp.position.set(-12.5, 0, 14.6);
    comp.rotation.y = 0.5;
    const pencil = k.group(k.cyl(0.13, 0.13, 5, k.mat('#a4532f'), [0, 0, 0], [0, 0, Math.PI / 2], 6), k.cyl(0.13, 0.02, 0.5, k.mat('#d8bd8c'), [2.75, 0, 0], [0, 0, -Math.PI / 2], 12));
    pencil.position.set(10.5, 0.14, 15.6);
    pencil.rotation.y = 0.24;
    for (const o of [comp, pencil]) {
      settle(o);
      scene.add(o);
    }
    scene.traverse((o) => { if ([...woods, ...card].includes((o as THREE.Mesh).material as never)) (o as THREE.Mesh).receiveShadow = true; });
  }

  private clouds(): void {
    // Cotton on wires over places nobody has reached yet.
    const rng = new Rng(8);
    const mat = wild(new THREE.MeshLambertMaterial({ color: '#ffffff' }));
    for (const w of WORLDS) {
      if (w.playable) continue;
      const g = new THREE.Group();
      const puffs = Array.from({ length: 9 }, (_, i) => {
        const s = rng.range(0.42, 0.85);
        const b = ball(s, 3, 0.16, i + 3).scale(1, 0.62, 1);
        return b.translate((i - 4) * 0.44, rng.range(-0.1, 0.24) - Math.abs(i - 4) * 0.05, rng.range(-0.4, 0.4));
      });
      const cloud = new THREE.Mesh(mergeGeometries(puffs)!, mat);
      g.add(cloud);
      g.position.set(w.at[0] + 1.4, 3.7, w.at[1] - 0.6);
      g.userData.x = g.position.x;
      this.mist.push(g);
      this.scene.add(g);
    }
  }

  // ---- camera and labels --------------------------------------------------

  focus(id: string | null): void {
    if (id) {
      const at = SITES[id];
      // Leave room for the card on the right.
      this.aim.set(at.x + (this.camera.aspect > 1.1 ? 2.9 : 0), 0, at.z + (this.camera.aspect > 1.1 ? 0.2 : 2));
      this.zoomTo = 0.52;
    } else {
      this.aim.set(0, 0, -1.9);
      this.zoomTo = 1;
    }
  }

  project(x: number, z: number, lift: number): { x: number; y: number } {
    const p = new THREE.Vector3(x, this.height(x, z) + lift, z).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
  }

  update(dt: number): void {
    const t = G.uTime.value;
    this.zoom = damp(this.zoom, this.zoomTo, 2.6, dt);
    this.target.x = damp(this.target.x, this.aim.x + this.pointer.x * 1.6, 2.6, dt);
    this.target.z = damp(this.target.z, this.aim.z - this.pointer.y * 1.1, 2.6, dt);
    // Keep the whole forest in frame on narrow windows.
    const fit = Math.max(1, 1.52 / this.camera.aspect);
    const d = 47 * this.zoom * fit;
    const tilt = lerp(0.8, 0.96, clamp((this.zoom - 0.52) / 0.48));
    this.camera.position.set(this.target.x + this.pointer.x * 0.7, Math.sin(tilt) * d, this.target.z + Math.cos(tilt) * d);
    this.camera.lookAt(this.target);
    for (const ring of this.rings.values()) {
      const s = (t * 0.42) % 1;
      ring.scale.setScalar(0.5 + s * 2.1);
      (ring.material as THREE.MeshBasicMaterial).opacity = (1 - s) * 0.85;
    }
    for (const f of this.flags) {
      const p = (f as THREE.Mesh).geometry.attributes.position;
      const base = f.userData.cloth as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(base.getX(i) * 9 - t * 4.5) * 0.075 * base.getX(i));
      p.needsUpdate = true;
    }
    this.mist.forEach((m, i) => (m.position.x = (m.userData.x as number) + Math.sin(t * 0.09 + i * 1.7) * 0.8));
  }

  dispose(): void {
    disposeTree(this.scene);
    this.scene.clear();
  }
}
