import * as THREE from 'three';
import { smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { InvestigationDef } from '../data/types';
import { fernGeometry, flowerGeometry, grassMaterial, lilyGeometry, mushroomGeometry, plantMaterial, reedGeometry, tuftGeometry, type FlowerKind } from '../render/cover';
import type { Engine, View } from '../render/engine';
import { plantGrass } from '../render/grass';
import { logModel, rockModel } from '../render/rocks';
import { pack, Scatter } from '../render/scatter';
import { Batch, sculptMaterial, type Place, type Sculpt } from '../render/sculpt';
import { disposeTree, G } from '../render/shared';
import { Sky } from '../render/sky';
import { Terrain, WORLD } from '../render/terrain';
import { treeModel, TREES, youngModel } from '../render/trees';
import { Water } from '../render/water';
import { BIOMES, type BiomeSpec, type ScatterSpec } from './biomes';
import { Life } from './life';
import { buildProp, type Prop } from './props';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

/** A living location: ground, plants, light, props and what you can bump into. */
export class World implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.15, 260);
  readonly spec: BiomeSpec;
  readonly colliders: Collider[] = [];
  readonly props = new Map<string, Prop>();
  readonly focus = new THREE.Vector3();
  terrain!: Terrain;
  sky!: Sky;
  water: Water | null = null;
  private life!: Life;
  private pulse = -1;
  /** Grass and small plants: only what the camera can see is drawn. */
  private readonly cover = new Scatter();
  /** Trees, bushes, boulders and logs, joined by area. */
  private readonly near = new Batch(18);
  private readonly far = new Batch(48);
  private readonly look = sculptMaterial();
  onUpdate: ((dt: number) => void) | null = null;

  private constructor(readonly def: InvestigationDef, private readonly engine: Engine) {
    this.spec = BIOMES[def.biome];
  }

  get grade() { return this.spec.grade; }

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
    this.terrain = new Terrain(spec.terrain, engine.quality.terrain);
    this.sky = new Sky(spec.sky, engine.renderer, engine.quality.shadow);
    this.scene.add(this.terrain.group, this.sky.group, this.cover.group);
    if (spec.water && spec.terrain.waterLevel !== null) {
      this.water = new Water(this.terrain, spec.water, spec.terrain.waterLevel);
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
      const { detail, leaves } = this.engine.quality;
      const kinds = backdrop ? 2 : 4;
      const models = Array.from({ length: kinds }, (_, v) => treeModel(stand.kind, index * 9 + v + 3, backdrop ? 0 : detail, backdrop && leaves < 0.7 ? 0 : leaves));
      const every = backdrop ? this.engine.quality.woods : 1;
      places.forEach((p, i) => (i * every) % 1 < every && (backdrop ? this.far : this.near).add(models[i % kinds], p));
    });
    if (backdrop) this.scene.add(this.far.build(this.look, false));
    else terrain.refresh();
  }

  private makeScatter(): void {
    const rng = new Rng(this.spec.terrain.seed * 13);
    const { detail, leaves } = this.engine.quality;
    const [stone, moss] = this.spec.stone;
    const shapes = (n: number, make: (v: number) => Sculpt) => Array.from({ length: n }, (_, v) => make(v));
    for (const s of this.spec.scatter) {
      const places = this.findPlaces(s, rng);
      if (!places.length) continue;
      const { what } = s;
      const solid = (models: Sculpt[]) => places.forEach((p, i) => this.near.add(models[i % models.length], p));
      if (what === 'rock') solid(shapes(5, (v) => rockModel(v * 7 + 2, detail, stone, 0.2, moss)));
      else if (what === 'boulder') {
        solid(shapes(5, (v) => rockModel(v * 7 + 50, 1 + detail * 2, stone, 0.8, moss)));
        places.forEach((p) => p.scale > 0.45 && this.colliders.push({ x: p.x, z: p.z, r: p.scale * 0.92 }));
      } else if (what === 'shrub') {
        solid(shapes(4, (v) => treeModel('shrub', v + 40, detail, leaves)));
        places.forEach((p) => p.scale > 0.95 && this.colliders.push({ x: p.x, z: p.z, r: 0.3 * p.scale }));
      } else if (what === 'log') {
        for (const p of places) {
          const len = 3.4 * p.scale, rad = 0.27 * p.scale;
          const c = Math.cos(p.turn), sn = Math.sin(p.turn);
          const tilt = Math.atan2(this.terrain.height(p.x + c, p.z - sn) - this.terrain.height(p.x - c, p.z + sn), 2);
          this.near.add(logModel(Math.round(p.x * 100) + 5, len, rad, moss), { ...p, y: p.y + rad * 0.62, scale: 1, tilt });
          for (let i = -2; i <= 2; i++) this.colliders.push({ x: p.x + c * i * len * 0.21, z: p.z - sn * i * len * 0.21, r: rad + 0.1 });
        }
      } else this.addPlants(what, places, s.persist ?? 0.4, rng);
    }
    this.scene.add(this.near.build(this.look, true));
  }

  private addPlants(what: ScatterSpec['what'], places: Place[], persist: number, rng: Rng): void {
    const bloom = what.startsWith('flower:');
    const tall = what === 'reed' || what === 'cattail';
    const reach = tall ? 1.7 : what === 'lily' ? 1.6 : bloom ? 1 : 1.2;
    const material = plantMaterial({ persist, reach, sway: what === 'lily' || what === 'mushroom' ? 0 : tall ? 0.5 : 1 });
    const kinds = 2;
    for (let v = 0; v < kinds; v++) {
      const shape = bloom ? flowerGeometry(what.slice(7) as FlowerKind, v + 1)
        : { fern: () => fernGeometry(v + 1), reed: () => reedGeometry(v + 1, false), cattail: () => reedGeometry(v + 9, true), lily: () => lilyGeometry(v + 1), mushroom: () => mushroomGeometry(v + 1) }[what as 'fern']();
      this.cover.add(shape, material, pack(places.filter((_, i) => i % kinds === v), () => rng.next()), reach, !!this.engine.quality.shadow);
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
      const prop = buildProp(e, { terrain: this.terrain, detail: this.engine.quality.detail, leaves: this.engine.quality.leaves, look: this.look, stone: this.spec.stone[0], turf: this.spec.terrain.colors });
      prop.object.position.set(x, prop.free ? 0 : this.terrain.height(x, z), z);
      const turn = prop.free ? 0 : e.turn ?? 0;
      prop.object.rotation.y = turn;
      prop.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !m.userData.flat) m.castShadow = m.receiveShadow = true;
      });
      const c = Math.cos(turn), s = Math.sin(turn);
      for (const k of prop.colliders ?? []) this.colliders.push({ x: x + k.x * c + k.z * s, z: z - k.x * s + k.z * c, r: k.r });
      this.scene.add(prop.object);
      this.props.set(e.id, prop);
    }
  }

  private makeGrass(): void {
    const { quality } = this.engine;
    const { grass, terrain: ground } = this.spec;
    // Anything lying on the ground gets a trampled clearing, so blades never hide it.
    const clearing = (p?: Prop) => p?.bare ?? (p && !p.free && p.look[1] < 0.2 ? 0.95 : 0);
    const bare = this.def.evidence.map((e) => ({ x: e.position[0], z: e.position[1], r: clearing(this.props.get(e.id)) }));
    const data = plantGrass(this.terrain, grass, quality.grass, ground.seed + 9, { bare });
    this.cover.add(tuftGeometry(quality.blades), grassMaterial(this.terrain.uniforms, WORLD, { ...grass, overPaths: false }), data, 1, !!quality.shadow);
  }

  private makeLife(): void {
    this.life = new Life(this.spec.life, this.terrain, this.engine.quality.life, this.spec.terrain.seed + 21);
    this.scene.add(this.life.group);
  }

  private condition = 0.19;
  private shadedAt = 0.19;
  set health(v: number) {
    this.condition = v;
    G.uHealth.value = v;
  }
  get health(): number {
    return this.condition;
  }

  private regrowth: { group: THREE.Group; cover: Scatter; young: { tree: THREE.Mesh; from: number; size: number }[] } | null = null;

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
    const { quality } = this.engine;
    const rng = new Rng(spec.terrain.seed + 77);
    const group = new THREE.Group();
    const cover = new Scatter();
    group.add(cover.group);
    const data = plantGrass(terrain, { ...spec.grass, density: () => 1 }, Math.max(5, quality.grass), 5, { overPaths: true, within: { x: ax, z: az, r: r * 0.94 } });
    cover.add(tuftGeometry(quality.blades), grassMaterial(terrain.uniforms, WORLD, { ...spec.grass, dryCover: 0, overPaths: true }), data, 1);

    const clear = (x: number, z: number, gap: number) => !this.reserved(x, z, gap) && !this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + gap * 0.5);
    for (const s of spec.scatter) {
      const bloom = s.what.startsWith('flower:');
      if (!bloom && s.what !== 'fern') continue;
      const meadow = spec.id === 'meadow';
      const wanted = Math.round((bloom ? (meadow ? 640 : 210) : 210) * Math.max(0.6, quality.cover));
      const list: Place[] = [];
      for (let i = 0; i < wanted * 8 && list.length < wanted; i++) {
        const a = rng.range(0, 6.283), d = Math.sqrt(rng.next()) * r * 0.94;
        const x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d;
        // Flowers come back in drifts.
        if (terrain.underwater(x, z, 0.1) || !clear(x, z, 0.9) || (bloom && terrain.noise.n2(x * 0.16 + s.count, z * 0.16) < (meadow ? -0.12 : 0.05))) continue;
        list.push({ x, z, y: terrain.height(x, z) - 0.03, turn: rng.range(0, 6.283), scale: rng.range(s.scale[0], s.scale[1]) * (bloom ? 1.7 : 1.15) });
      }
      cover.add(bloom ? flowerGeometry(s.what.slice(7) as FlowerKind, 5) : fernGeometry(6), plantMaterial({ persist: 0 }), pack(list, () => rng.next()), 1);
    }

    const kind = ({ woodland: 'willow', valley: 'oak', wetland: 'alder' } as const)[spec.id as 'woodland'];
    const young: { tree: THREE.Mesh; from: number; size: number }[] = [];
    if (kind) {
      const look = sculptMaterial(true);
      const grown = [3, 4, 5].map((seed) => youngModel(kind, seed).geometry());
      for (let i = 0; i < 400 && young.length < 15; i++) {
        const a = rng.range(0, 6.283), d = Math.sqrt(rng.next()) * r * 0.8;
        const x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d;
        if (terrain.underwater(x, z, 0.2) || !clear(x, z, 2.2) || young.some((o) => Math.hypot(o.tree.position.x - x, o.tree.position.z - z) < 3.2)) continue;
        const tree = new THREE.Mesh(grown[young.length % 3], look.material);
        tree.customDepthMaterial = look.depth;
        tree.position.set(x, terrain.height(x, z) - 0.05, z);
        tree.rotation.y = rng.range(0, 6.283);
        tree.castShadow = tree.receiveShadow = true;
        group.add(tree);
        young.push({ tree, from: rng.range(0.25, 0.6), size: rng.range(1, 1.6) });
      }
    }
    this.scene.add(group);
    this.regrowth = { group, cover, young };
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
    const above = !!this.regrowth;
    const eye = above ? this.focus : this.camera.position;
    const reach = above ? 90 : this.engine.quality.grassReach;
    G.uEye.value.set(eye.x, eye.z, reach, above ? 1.35 : 1);
    this.cover.update(this.camera, eye, reach);
    if (this.regrowth) {
      G.uRegrow.value = 1;
      this.regrowth.cover.update(this.camera, eye, reach);
      for (const y of this.regrowth.young) y.tree.scale.setScalar(Math.max(0.001, smoothstep(y.from, y.from + 0.42, this.condition) * y.size));
    }
    this.life.update(this.camera.position);
    // Crowns fill out as the site recovers, so their shadows are drawn again now and then.
    if (Math.abs(this.condition - this.shadedAt) > 0.06) {
      this.shadedAt = this.condition;
      this.engine.redrawShadows();
    }
  }

  dispose(): void {
    this.water?.dispose();
    this.sky.dispose();
    disposeTree(this.scene);
    this.scene.clear();
  }
}
