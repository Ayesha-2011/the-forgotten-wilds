import * as THREE from 'three';
import { clamp, Noise, smoothstep } from '../core/noise';
import { wild } from './shared';

export interface GroundColors {
  /** Main ground colour and the second shade that drifts through it. */
  base: THREE.ColorRepresentation;
  over: THREE.ColorRepresentation;
  /** What the ground turns to where the site is unhealthy. */
  dry: THREE.ColorRepresentation;
  path: THREE.ColorRepresentation;
  wet: THREE.ColorRepresentation;
  rock: THREE.ColorRepresentation;
}

export interface TerrainSpec {
  seed: number;
  height: (x: number, z: number, n: Noise) => number;
  paths: { points: [number, number][]; width: number }[];
  colors: GroundColors;
  /** 0..1 share of the second shade. */
  over: (x: number, z: number, n: Noise) => number;
  waterLevel: number | null;
}

export const WORLD = 256;
export const PLAY_RADIUS = 47;
const MAP = 512;
/** The middle of the map is cut into small tiles, so what is behind the camera is never drawn. */
const INNER = 64, TILE = 32;

/** Ground surface plus everything other systems ask about it. */
export class Terrain {
  readonly noise: Noise;
  readonly group = new THREE.Group();
  private readonly control = new Uint8Array(MAP * MAP * 4);
  private readonly controlTex: THREE.DataTexture;
  /** Heights on the same grid as the drawn triangles, so feet and roots meet the ground exactly. */
  private readonly grid: Float32Array;
  private readonly side: number;
  readonly cell: number;
  /** Ground colours, shared with the grass so blades grow out of the colour below them. */
  readonly uniforms: Record<string, THREE.IUniform>;

  constructor(readonly spec: TerrainSpec, tileCells: number) {
    this.noise = new Noise(spec.seed);
    this.cell = TILE / tileCells;
    this.side = Math.round((INNER * 2) / this.cell) + 1;
    this.grid = new Float32Array(this.side * this.side);
    for (let j = 0; j < this.side; j++) for (let i = 0; i < this.side; i++) this.grid[j * this.side + i] = spec.height(i * this.cell - INNER, j * this.cell - INNER, this.noise);
    this.paintControl();
    this.controlTex = new THREE.DataTexture(this.control, MAP, MAP);
    this.controlTex.minFilter = this.controlTex.magFilter = THREE.LinearFilter;
    this.controlTex.needsUpdate = true;
    const { colors } = spec;
    this.uniforms = { uControl: { value: this.controlTex }, uBase: { value: new THREE.Color(colors.base) }, uOver: { value: new THREE.Color(colors.over) }, uDry: { value: new THREE.Color(colors.dry) } };
    const material = this.buildMaterial();
    const tile = (x: number, z: number, size: number, cells: number) => {
      const mesh = new THREE.Mesh(this.buildTile(x, z, size, cells), material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    };
    for (let z = -INNER; z < INNER; z += TILE) for (let x = -INNER; x < INNER; x += TILE) tile(x, z, TILE, tileCells);
    for (let z = -WORLD / 2; z < WORLD / 2; z += INNER) for (let x = -WORLD / 2; x < WORLD / 2; x += INNER) if (x < -INNER || x >= INNER || z < -INNER || z >= INNER) tile(x, z, INNER, tileCells / 2);
    this.group.name = 'terrain';
  }

  height(x: number, z: number): number {
    const u = (x + INNER) / this.cell, v = (z + INNER) / this.cell;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= this.side - 1 || j >= this.side - 1) return this.spec.height(x, z, this.noise);
    const fx = u - i, fz = v - j, k = j * this.side + i, g = this.grid;
    const b = g[k + 1], c = g[k + this.side];
    // The same diagonal as the triangles.
    return fx + fz <= 1 ? g[k] + (b - g[k]) * fx + (c - g[k]) * fz : g[k + this.side + 1] + (c - g[k + this.side + 1]) * (1 - fx) + (b - g[k + this.side + 1]) * (1 - fz);
  }

  pathDistance(x: number, z: number): number {
    let best = 1e9;
    for (const p of this.spec.paths) {
      for (let i = 1; i < p.points.length; i++) best = Math.min(best, segment(x, z, p.points[i - 1], p.points[i]) - p.width / 2);
    }
    return best;
  }

  underwater(x: number, z: number, margin = 0): boolean {
    return this.spec.waterLevel !== null && this.height(x, z) < this.spec.waterLevel + margin;
  }

  /** Darken the ground beneath something, such as a tree crown. */
  occlude(x: number, z: number, radius: number, strength: number): void {
    const s = MAP / WORLD;
    const cx = (x + WORLD / 2) * s;
    const cz = (z + WORLD / 2) * s;
    const r = radius * s;
    for (let j = Math.max(0, Math.floor(cz - r)); j <= Math.min(MAP - 1, cz + r); j++) {
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(MAP - 1, cx + r); i++) {
        const d = Math.hypot(i - cx, j - cz) / r;
        if (d >= 1) continue;
        const k = (j * MAP + i) * 4 + 3;
        this.control[k] = this.control[k] * (1 - strength * (1 - d) * (1 - d * 0.5));
      }
    }
  }

  refresh(): void {
    this.controlTex.needsUpdate = true;
  }

  private paintControl(): void {
    const { spec, noise: n } = this;
    for (let j = 0; j < MAP; j++) {
      for (let i = 0; i < MAP; i++) {
        const x = ((i + 0.5) / MAP - 0.5) * WORLD;
        const z = ((j + 0.5) / MAP - 0.5) * WORLD;
        const k = (j * MAP + i) * 4;
        const far = Math.max(Math.abs(x), Math.abs(z)) > 75;
        const path = far ? 0 : smoothstep(0.75, -0.65, this.pathDistance(x, z) + n.n2(x * 0.5, z * 0.5) * 0.3);
        this.control[k] = path * 255;
        this.control[k + 1] = clamp(spec.over(x, z, n)) * 255;
        const h = spec.waterLevel === null ? 9 : this.height(x, z) - spec.waterLevel;
        this.control[k + 2] = smoothstep(0.6, 0.02, h + n.n2(x * 0.3, z * 0.3) * 0.14) * 255;
        this.control[k + 3] = 255;
      }
    }
  }

  private buildTile(x0: number, z0: number, size: number, cells: number): THREE.BufferGeometry {
    const n = cells + 1, step = size / cells;
    const rim = cells * 4;
    const pos = new Float32Array((n * n + rim) * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      pos.set([x, this.height(x, z), z], (j * n + i) * 3);
    }
    const idx: number[] = [];
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
      const a = j * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    // A short skirt hides the seams between fine and coarse tiles.
    if (size !== TILE) {
      const edge: number[] = [];
      for (let i = 0; i < cells; i++) edge.push(i);
      for (let j = 0; j < cells; j++) edge.push(j * n + cells);
      for (let i = cells; i > 0; i--) edge.push(cells * n + i);
      for (let j = cells; j > 0; j--) edge.push(j * n);
      edge.forEach((e, i) => {
        const low = n * n + i, next = edge[(i + 1) % rim], lowNext = n * n + ((i + 1) % rim);
        pos.set([pos[e * 3], pos[e * 3 + 1] - 2, pos[e * 3 + 2]], low * 3);
        idx.push(e, next, low, next, lowNext, low);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    // Slopes are measured from the heights, so tiles meet without a visible line.
    const nor = new Int8Array((pos.length / 3) * 4), v = new THREE.Vector3();
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3], z = pos[i * 3 + 2];
      v.set(this.height(x - step, z) - this.height(x + step, z), step * 2, this.height(x, z - step) - this.height(x, z + step)).normalize().multiplyScalar(127);
      nor.set([v.x, v.y, v.z], i * 4);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.computeBoundingSphere();
    return g;
  }

  private buildMaterial(): THREE.Material {
    const { colors } = this.spec;
    const col = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
    return wild(new THREE.MeshLambertMaterial(), {
      uniforms: { ...this.uniforms, uPath: col(colors.path), uWet: col(colors.wet), uRock: col(colors.rock) },
      vertexHead: 'varying float vHp; varying float vBack; varying float vUp;',
      world: `vHp = healthAt(wPos.xz); vUp = normal.y;
        vBack = 1.0 - uRegrow * smoothstep(0.35, 0.95, vHp) * (1.0 - smoothstep(uAffect.z * 0.7, uAffect.z * 1.05, distance(wPos.xz, uAffect.xy)));`,
      fragmentHead: `uniform sampler2D uControl; uniform vec3 uBase; uniform vec3 uOver; uniform vec3 uDry; uniform vec3 uPath; uniform vec3 uWet; uniform vec3 uRock;
        varying float vHp; varying float vBack; varying float vUp; float shade;`,
      color: /* glsl */ `
        vec4 ctl = texture2D(uControl, vWild.xz / ${WORLD.toFixed(1)} + 0.5);
        vec4 patches = texture2D(uNoise, vWild.xz * 0.045);
        vec4 grain = texture2D(uNoise, vWild.xz * 0.31);
        float edge = patches.g - 0.5;
        vec3 ground = mix(uBase, uOver, smoothstep(0.36, 0.64, ctl.g + edge * 0.5));
        ground = mix(uDry * (0.9 + 0.2 * patches.g), ground, smoothstep(0.1, 0.85, vHp + edge * 0.6));
        ground = mix(ground, uWet, smoothstep(0.35, 0.6, ctl.b + edge * 0.3));
        ground = mix(ground, uPath * (0.8 + 0.4 * grain.g - 0.16 * smoothstep(0.6, 0.66, grain.r) + 0.1 * patches.r), smoothstep(0.42, 0.56, ctl.r + edge * 0.28) * vBack);
        ground = mix(ground, uRock, smoothstep(0.7, 0.58, vUp + edge * 0.12));
        shade = ctl.a;
        diffuseColor.rgb = ground * (0.8 + 0.2 * patches.r + 0.2 * grain.g) * mix(0.55, 1.0, shade);`,
      light: /* glsl */ `
        /* The player's shadow is drawn here, because nothing in the real shadow map moves. */
        vec2 toFoot = vWild.xz - uPlayer.xz;
        vec2 along = -normalize(uSunDir.xz + 1e-4);
        float reach = clamp(dot(toFoot, along), 0.0, 1.5);
        float figure = distance(toFoot, along * reach) - 0.17 + abs(reach - 1.1) * 0.05;
        outgoingLight *= 1.0 - 0.42 * smoothstep(0.1, -0.06, figure) * step(abs(vWild.y - uPlayer.y), 1.2);
        float ring = abs(distance(vWild.xz, uPulse.xy) - uPulse.z);
        outgoingLight += vec3(0.6, 0.95, 0.66) * uPulse.w * (smoothstep(0.5, 0.1, ring) * 0.75 + smoothstep(6.0, 0.0, ring) * step(distance(vWild.xz, uPulse.xy), uPulse.z) * 0.14);`,
    });
  }
}

/** Ground pieces modelled in finer detail than the terrain. Vertex colours carry everything. */
export function earthMaterial(): THREE.MeshLambertMaterial {
  return wild(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

function segment(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
