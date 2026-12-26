import * as THREE from 'three';
import { smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { InvestigationDef } from '../data/types';
import { fernGeometry, flowerGeometry, lilyGeometry, logGeometry, mushroomGeometry, plantMaterial, reedGeometry, rockGeometry, rockMaterial, scatterMesh, type FlowerKind, type Place } from '../render/cover';
import type { Engine, View } from '../render/engine';
import { Grass } from '../render/grass';
import { disposeTree, G, wildDepth } from '../render/shared';
import { Sky } from '../render/sky';
import { bakeSurfaces, type SurfaceSet } from '../render/surfaces';
import { Terrain } from '../render/terrain';
import { growTree, leafMaterial, plantTrees, TREES, woodMaterial } from '../render/trees';
import { REFLECTION_LAYER, Water } from '../render/water';
import { BIOMES, type BiomeSpec, type ScatterSpec } from './biomes';
import { Life } from './life';
import { buildProp, youngTree, type Prop } from './props';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

/** A living location: ground, plants, light, props and what you can bump into. */
export class World implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.12, 900);
  readonly spec: BiomeSpec;
  readonly colliders: Collider[] = [];
  readonly props = new Map<string, Prop>();
  readonly focus = new THREE.Vector3();
  terrain!: Terrain;
  sky!: Sky;
  water: Water | null = null;
  private grass!: Grass;
  private life!: Life;
  private surfaces!: SurfaceSet;
  private pulse = -1;
  /** Small plants, grouped by area and hidden when far away. */
  private patches: { mesh: THREE.Object3D; x: number; z: number; reach: number }[] = [];
  onUpdate: ((dt: number) => void) | null = null;

  private constructor(readonly def: InvestigationDef, private readonly engine: Engine) {
    this.spec = BIOMES[def.biome];
  }

  get grade() { return this.spec.grade; }
  get shafts() { return this.spec.shafts; }

  /** Builds in steps so the loading bar shows real progress. */
  static async build(def: InvestigationDef, engine: Engine, progress: (share: number, label: string) => void): Promise<World> {
    const w = new World(def, engine);
    const steps: [string, () => void][] = [
      ['Reading the ground', () => w.makeGround()],
      ['Growing trees', () => w.makeTrees(false)],
      ['Growing the far woods', () => w.makeTrees(true)],
      ['Planting the understorey', () => w.makeScatter()],
      ['Setting out field stations', () => w.makeProps()],
      ['Raising the grass', () => w.makeGrass()],
      ['Waking everything up', () => w.makeLife()],
    ];
    for (let i = 0; i < steps.length; i++) {
      progress(i / steps.length, steps[i][0]);
      await new Promise((r) => setTimeout(r, 0));
      steps[i][1]();
    }
    await engine.renderer.compileAsync(w.scene, w.camera);
    progress(1, 'Ready');
    return w;
  }

  private makeGround(): void {
    const { spec, engine } = this;
    const q = engine.quality;
    this.surfaces = bakeSurfaces(engine.renderer, q.surface);
    this.terrain = new Terrain(spec.terrain, this.surfaces, q.terrain);
    this.sky = new Sky(spec.sky, q.shadow, q.name === 'low' ? 26 : 36);
    this.scene.environment = this.sky.environment(engine.renderer);
    this.scene.environmentIntensity = 0.42;
    this.scene.add(this.terrain.mesh, this.sky.group);
    this.reflect(this.terrain.mesh, this.sky.group);
    if (spec.water && spec.terrain.waterLevel !== null) {
      this.water = new Water(this.terrain, spec.water, spec.terrain.waterLevel, q.reflection);
      this.scene.add(this.water.mesh);
    }
  }

  enter(): void {
    const { spec, def } = this;
    G.uAffect.value.set(def.affected.x, def.affected.z, def.affected.r, spec.outside);
    G.uPlayer.value.set(0, -99, 0);
    G.uPulse.value.set(0, 0, -1, 0);
    G.uHealth.value = this.condition;
    G.uRegrow.value = this.regrowth ? 1 : 0;
    this.sky.apply();
  }

  private reflect(...objects: THREE.Object3D[]): void {
    for (const o of objects) o.traverse((c) => c.layers.enable(REFLECTION_LAYER));
  }

  /** True when a spot is needed for something the player must reach. */
  private reserved(x: number, z: number, margin: number): boolean {
    const { start, evidence } = this.def;
    if (Math.hypot(x - start.x, z - start.z) < margin + 2) return true;
    return evidence.some((e) => Math.hypot(x - e.position[0], z - e.position[1]) < margin);
  }

  private makeTrees(backdrop: boolean): void {
    const rng = new Rng(this.spec.terrain.seed * 7 + (backdrop ? 1 : 0));
    const taken: Collider[] = [];
    const { terrain } = this;
    this.spec.trees.forEach((stand, index) => {
      if (!!stand.backdrop !== backdrop) return;
      const places: Place[] = [];
      const radius = TREES[stand.kind].radius;
      for (let tries = 0; tries < stand.count * 40 && places.length < stand.count; tries++) {
        const a = rng.range(0, Math.PI * 2);
        const r = Math.sqrt(rng.range(stand.inner ** 2, stand.outer ** 2));
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (stand.where && rng.next() > stand.where(x, z, terrain.noise)) continue;
        if (!backdrop && (terrain.pathDistance(x, z) < 1.7 || this.reserved(x, z, 3.4))) continue;
        if (stand.kind !== 'snag' && terrain.underwater(x, z, 0.12)) continue;
        if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r + stand.spacing) / 2)) continue;
        // The affected centre stays open enough to see what is wrong.
        if (!backdrop && Math.hypot(x - this.def.affected.x, z - this.def.affected.z) < 7 && rng.next() < 0.6) continue;
        const scale = rng.range(stand.scale[0], stand.scale[1]);
        places.push({ x, y: terrain.height(x, z) - 0.08, z, scale, turn: rng.range(0, 6.28) });
        taken.push({ x, z, r: stand.spacing });
        if (!backdrop) {
          this.colliders.push({ x, z, r: radius * scale * 1.25 + 0.1 });
          terrain.occlude(x, z, 1.7 * scale, 0.75);
        }
      }
      const trees = plantTrees(stand.kind, places, this.surfaces, {
        variants: backdrop ? 2 : 3, detail: backdrop ? 0.3 : this.engine.quality.treeDetail, castShadow: !backdrop, seed: index + 3,
      });
      this.reflect(trees);
      this.scene.add(trees);
    });
    terrain.refresh();
  }

  private makeScatter(): void {
    const rng = new Rng(this.spec.terrain.seed * 13);
    const rock = rockMaterial(this.surfaces, this.spec.id === 'meadow' ? 0.4 : 0.85);
    const flowers = new Map<number, ReturnType<typeof plantMaterial>>();
    for (const s of this.spec.scatter) {
      const places = this.findPlaces(s, rng);
      if (!places.length) continue;
      const split = (n: number) => Array.from({ length: n }, (_, v) => places.filter((_p, i) => i % n === v));
      if (s.what === 'rock' || s.what === 'boulder') {
        split(s.what === 'rock' ? 3 : 4).forEach((list, v) => {
          const mesh = scatterMesh(rockGeometry(v * 7 + (s.what === 'rock' ? 2 : 50), s.what === 'rock' ? 3 : 5), rock, null, list, true);
          this.reflect(mesh);
          this.scene.add(mesh);
        });
        if (s.what === 'boulder') places.forEach((p) => p.scale > 0.45 && this.colliders.push({ x: p.x, z: p.z, r: p.scale * 0.92 }));
        continue;
      }
      if (s.what === 'log') {
        const bark = woodMaterial(this.surfaces, 'bark');
        const depth = wildDepth({});
        for (const p of places) {
          const len = 3.4 * p.scale, rad = 0.27 * p.scale;
          const mesh = new THREE.Mesh(logGeometry(Math.round(p.x * 100) + 5, len, rad), bark);
          mesh.customDepthMaterial = depth;
          const c = Math.cos(p.turn), sn = Math.sin(p.turn);
          const slope = Math.atan2(this.terrain.height(p.x + c, p.z - sn) - this.terrain.height(p.x - c, p.z + sn), 2);
          mesh.position.set(p.x, p.y + rad * 0.62, p.z);
          mesh.rotation.set(0, p.turn, slope, 'YXZ');
          mesh.castShadow = mesh.receiveShadow = true;
          this.reflect(mesh);
          this.scene.add(mesh);
          for (let i = -2; i <= 2; i++) this.colliders.push({ x: p.x + c * i * len * 0.21, z: p.z - sn * i * len * 0.21, r: rad + 0.1 });
        }
        continue;
      }
      if (s.what === 'shrub') {
        const shrubs = plantTrees('shrub', places, this.surfaces, { variants: 3, detail: this.engine.quality.treeDetail, seed: 40 });
        this.reflect(shrubs);
        this.scene.add(shrubs);
        places.forEach((p) => p.scale > 0.95 && this.colliders.push({ x: p.x, z: p.z, r: 0.3 * p.scale }));
        continue;
      }
      const persist = s.persist ?? 0.4;
      const bloom = s.what.startsWith('flower:');
      const key = persist * 10 + (bloom ? 100 : s.what === 'fern' ? 200 : 300);
      let mat = flowers.get(key);
      if (!mat) flowers.set(key, (mat = plantMaterial({ bloom, persist, sway: bloom ? 1.5 : 1 })));
      const make = (v: number): THREE.BufferGeometry => {
        if (bloom) return flowerGeometry(s.what.slice(7) as FlowerKind, v + 1);
        return { fern: () => fernGeometry(v + 1), reed: () => reedGeometry(v + 1, false), cattail: () => reedGeometry(v + 9, true), lily: () => lilyGeometry(v + 1), mushroom: () => mushroomGeometry(v + 1) }[s.what as 'fern']();
      };
      split(bloom ? 3 : 2).forEach((list, v) => {
        if (!list.length) return;
        const tall = s.what === 'reed' || s.what === 'cattail';
        this.addPatches(make(v), mat.material, mat.depth, list, bloom || s.what === 'mushroom' ? 30 : tall ? 60 : 38, tall, tall || s.what === 'lily');
      });
    }
  }

  private addPatches(geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material, places: Place[], reach: number, shadow: boolean, mirrored: boolean): void {
    const SIZE = 18;
    const cells = new Map<string, Place[]>();
    for (const p of places) {
      const key = `${Math.floor(p.x / SIZE)},${Math.floor(p.z / SIZE)}`;
      cells.set(key, [...(cells.get(key) ?? []), p]);
    }
    for (const [key, list] of cells) {
      const mesh = scatterMesh(geometry, material, depth, list, shadow);
      if (mirrored) this.reflect(mesh);
      this.scene.add(mesh);
      const [i, j] = key.split(',').map(Number);
      this.patches.push({ mesh, x: (i + 0.5) * SIZE, z: (j + 0.5) * SIZE, reach: reach * Math.max(0.6, this.engine.quality.cover) + SIZE * 0.5 });
    }
  }

  private findPlaces(s: ScatterSpec, rng: Rng): Place[] {
    const { terrain } = this;
    const solid = s.what === 'rock' || s.what === 'boulder' || s.what === 'log';
    const count = Math.round(s.count * (solid ? 1 : this.engine.quality.cover));
    const margin = s.what === 'log' || s.what === 'boulder' ? 3.6 : s.what === 'shrub' ? 2.6 : s.what === 'fern' || s.what === 'reed' || s.what === 'cattail' ? 1.5 : 0.9;
    const places: Place[] = [];
    const reach = s.what === 'reed' || s.what === 'cattail' || s.what === 'lily' ? 48 : 52;
    for (let tries = 0; tries < count * 14 && places.length < count; tries++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * reach;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = terrain.height(x, z);
      if (rng.next() > s.where(x, z, h, terrain.pathDistance(x, z), terrain.noise)) continue;
      const floats = s.what === 'lily';
      if (!floats && !solid && s.what !== 'reed' && s.what !== 'cattail' && terrain.underwater(x, z, 0.04)) continue;
      if (this.reserved(x, z, margin)) continue;
      if (margin > 2 && this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1)) continue;
      const scale = rng.range(s.scale[0], s.scale[1]);
      places.push({ x, z, scale, turn: rng.range(0, 6.28), y: floats ? terrain.spec.waterLevel! + 0.005 : h - (s.sink ?? 0.03) * scale });
    }
    return places;
  }

  private makeProps(): void {
    for (const e of this.def.evidence) {
      const [x, z] = e.position;
      const prop = buildProp(e, { surfaces: this.surfaces, terrain: this.terrain, detail: this.engine.quality.treeDetail });
      prop.object.position.set(x, prop.free ? 0 : this.terrain.height(x, z), z);
      const turn = prop.free ? 0 : e.turn ?? 0;
      prop.object.rotation.y = turn;
      prop.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !m.userData.flat) m.castShadow = m.receiveShadow = true;
      });
      const c = Math.cos(turn), s = Math.sin(turn);
      for (const k of prop.colliders ?? []) this.colliders.push({ x: x + k.x * c + k.z * s, z: z - k.x * s + k.z * c, r: k.r });
      this.reflect(prop.object);
      this.scene.add(prop.object);
      this.props.set(e.id, prop);
    }
  }

  private makeGrass(): void {
    const q = this.engine.quality;
    this.grass = new Grass(this.terrain, this.spec.grass, q.grassReach, q.grass, this.spec.terrain.seed + 9,
      this.def.evidence.map((e) => ({ x: e.position[0], z: e.position[1], r: this.props.get(e.id)?.bare ?? 0 })));
    this.scene.add(this.grass.group);
  }

  private makeLife(): void {
    this.life = new Life(this.spec.life, this.terrain, this.engine.quality.cover, this.spec.terrain.seed + 21);
    this.scene.add(this.life.group);
  }

  private condition = 0.19;
  set health(v: number) {
    this.condition = v;
    G.uHealth.value = v;
  }
  get health(): number {
    return this.condition;
  }

  private regrowth: { group: THREE.Group; grass: Grass; young: { tree: THREE.Group; from: number; size: number }[] } | null = null;

  /** Seen from above, plant detail follows the site instead of the camera, and new growth can appear. */
  overview(on: boolean): void {
    if (on && !this.regrowth) this.makeRegrowth();
    if (on || !this.regrowth) return;
    this.scene.remove(this.regrowth.group);
    disposeTree(this.regrowth.group);
    this.regrowth = null;
    G.uRegrow.value = 0;
  }

  /** Plants that only return once the site is healthy: grass over closed paths, flowers, ferns and young trees. */
  private makeRegrowth(): void {
    const { x: ax, z: az, r } = this.def.affected;
    const { terrain, spec } = this;
    const rng = new Rng(spec.terrain.seed + 77);
    const group = new THREE.Group();
    const inside = (x: number, z: number) => Math.hypot(x - ax, z - az) < r * 0.94;
    const grass = new Grass(terrain, { ...spec.grass, count: 95000, dryCover: 0, overPaths: true, density: (x, z) => (inside(x, z) ? 1 : 0) }, 60, 1, 5);
    group.add(grass.group);

    const clear = (x: number, z: number, gap: number) => !this.reserved(x, z, gap) && !this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + gap * 0.5);
    for (const s of spec.scatter) {
      const bloom = s.what.startsWith('flower:');
      if (!bloom && s.what !== 'fern') continue;
      const meadow = spec.id === 'meadow';
      const wanted = Math.round((bloom ? (meadow ? 640 : 170) : 210) * this.engine.quality.cover);
      const list: Place[] = [];
      for (let i = 0; i < wanted * 8 && list.length < wanted; i++) {
        const a = rng.range(0, 6.283), d = Math.sqrt(rng.next()) * r * 0.94;
        const x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d;
        // Flowers come back in drifts.
        if (terrain.underwater(x, z, 0.1) || !clear(x, z, 0.9) || (bloom && terrain.noise.n2(x * 0.16 + s.count, z * 0.16) < (meadow ? -0.12 : 0.05))) continue;
        list.push({ x, z, y: terrain.height(x, z) - 0.03, turn: rng.range(0, 6.283), scale: rng.range(s.scale[0], s.scale[1]) * (meadow ? 1.85 : 1.15) });
      }
      const mat = plantMaterial({ bloom, persist: 0 });
      const g = bloom ? flowerGeometry(s.what.slice(7) as FlowerKind, 5) : fernGeometry(6);
      if (list.length) group.add(scatterMesh(g, mat.material, mat.depth, list, !bloom));
    }

    const kind = ({ woodland: 'willow', valley: 'oak', wetland: 'alder' } as const)[spec.id as 'woodland'];
    const young: { tree: THREE.Group; from: number; size: number }[] = [];
    if (kind) {
      const shape = youngTree(kind);
      const leaf = leafMaterial(shape);
      const bark = woodMaterial(this.surfaces, 'bark', '#c9b79a');
      const grown = [3, 4, 5].map((seed) => growTree(shape, seed, 0.7));
      for (let i = 0; i < 400 && young.length < 15; i++) {
        const a = rng.range(0, 6.283), d = Math.sqrt(rng.next()) * r * 0.8;
        const x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d;
        if (terrain.underwater(x, z, 0.2) || !clear(x, z, 2.2) || young.some((o) => Math.hypot(o.tree.position.x - x, o.tree.position.z - z) < 3.2)) continue;
        const tree = new THREE.Group();
        const parts = grown[young.length % 3];
        const leaves = new THREE.Mesh(parts.leaves!, leaf.material);
        leaves.customDepthMaterial = leaf.depth as THREE.MeshDepthMaterial;
        tree.add(new THREE.Mesh(parts.wood, bark), leaves);
        tree.position.set(x, terrain.height(x, z) - 0.05, z);
        tree.rotation.y = rng.range(0, 6.283);
        tree.traverse((o) => (o.castShadow = o.receiveShadow = true));
        group.add(tree);
        young.push({ tree, from: rng.range(0.25, 0.6), size: rng.range(0.9, 1.45) });
      }
    }
    this.scene.add(group);
    this.regrowth = { group, grass, young };
  }

  /** Sends a survey ring across the ground from a point. */
  survey(from: THREE.Vector3): void {
    this.pulse = 0;
    G.uPulse.value.set(from.x, from.z, 0, 1);
  }

  /** Pushes a point out of trees, rocks, deep water and the edge of the map. */
  resolve(p: THREE.Vector3, radius: number, from: THREE.Vector3): void {
    for (const c of this.colliders) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p.x = c.x + (dx / d) * min;
        p.z = c.z + (dz / d) * min;
      }
    }
    const r = Math.hypot(p.x, p.z);
    if (r > 46) {
      p.x *= 46 / r;
      p.z *= 46 / r;
    }
    const level = this.terrain.spec.waterLevel;
    if (level !== null && this.terrain.height(p.x, p.z) < level - 0.42) {
      // Slide along the bank instead of stopping dead.
      const ok = (x: number, z: number) => this.terrain.height(x, z) >= level - 0.42;
      if (ok(p.x, from.z)) p.z = from.z;
      else if (ok(from.x, p.z)) p.x = from.x;
      else {
        p.x = from.x;
        p.z = from.z;
      }
    }
  }

  update(dt: number): void {
    this.onUpdate?.(dt);
    for (const p of this.props.values()) {
      p.update?.(dt, this.engine.time);
      if (p.heals) p.object.position.y = this.regrowth ? -0.32 * smoothstep(0.3, 0.8, this.condition) : 0;
    }
    if (this.pulse >= 0) {
      this.pulse += dt;
      const t = this.pulse / 2.6;
      G.uPulse.value.z = this.pulse * 15;
      G.uPulse.value.w = Math.max(0, 1 - t);
      if (t >= 1) this.pulse = -1;
    }
    this.sky.follow(this.focus, this.camera.position);
    const eye = this.regrowth ? this.focus : this.camera.position;
    // From up there single blades are thinner than a pixel, so fewer and wider ones look the same.
    const share = this.regrowth ? 0.36 : 1;
    G.uEye.value.set(eye.x, eye.z, this.regrowth ? 3.1 : 1);
    if (this.regrowth) {
      G.uRegrow.value = 1;
      this.regrowth.grass.update(eye, 0.6);
      for (const y of this.regrowth.young) y.tree.scale.setScalar(Math.max(0.001, smoothstep(y.from, y.from + 0.42, this.condition) * y.size));
    }
    for (const p of this.patches) p.mesh.visible = Math.hypot(p.x - eye.x, p.z - eye.z) < p.reach;
    this.grass.update(eye, share);
    this.life.update(this.camera.position);
  }

  beforeRender(renderer: THREE.WebGLRenderer): void {
    this.water?.renderMirror(renderer, this.scene, this.camera);
  }

  dispose(): void {
    this.water?.dispose();
    this.sky.dispose();
    this.scene.environment = null;
    disposeTree(this.scene);
    this.scene.clear();
  }
}
