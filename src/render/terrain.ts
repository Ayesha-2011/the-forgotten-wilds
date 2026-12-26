import * as THREE from 'three';
import { clamp, Noise, smoothstep } from '../core/noise';
import { wild } from './shared';
import { layerIndex, SURFACE_GLSL, surfaceUniforms, type SurfaceLayer, type SurfaceSet } from './surfaces';

export interface TerrainSpec {
  seed: number;
  height: (x: number, z: number, n: Noise) => number;
  paths: { points: [number, number][]; width: number }[];
  layers: { base: SurfaceLayer; over: SurfaceLayer; path: SurfaceLayer; wet: SurfaceLayer };
  /** 0..1 share of the 'over' layer. */
  over: (x: number, z: number, n: Noise) => number;
  waterLevel: number | null;
  tint: THREE.ColorRepresentation;
  dryTint: THREE.ColorRepresentation;
}

export const WORLD = 260;
export const PLAY_RADIUS = 47;
const MAP = 512;

/** Ground surface plus everything other systems ask about it. */
export class Terrain {
  readonly noise: Noise;
  readonly mesh: THREE.Mesh;
  private readonly control = new Uint8Array(MAP * MAP * 4);
  private readonly controlTex: THREE.DataTexture;

  constructor(readonly spec: TerrainSpec, surfaces: SurfaceSet, segments: number) {
    this.noise = new Noise(spec.seed);
    this.paintControl();
    this.controlTex = new THREE.DataTexture(this.control, MAP, MAP);
    this.controlTex.minFilter = this.controlTex.magFilter = THREE.LinearFilter;
    this.controlTex.needsUpdate = true;
    this.mesh = new THREE.Mesh(this.buildGeometry(segments), this.buildMaterial(surfaces));
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
  }

  height(x: number, z: number): number {
    return this.spec.height(x, z, this.noise);
  }

  normal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.4;
    return target.set(this.height(x - e, z) - this.height(x + e, z), e * 2, this.height(x, z - e) - this.height(x, z + e)).normalize();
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
        const path = far ? 0 : smoothstep(0.55, -0.45, this.pathDistance(x, z) + n.n2(x * 0.5, z * 0.5) * 0.4);
        this.control[k] = path * 255;
        this.control[k + 1] = clamp(spec.over(x, z, n)) * 255;
        const h = spec.waterLevel === null ? 9 : spec.height(x, z, n) - spec.waterLevel;
        this.control[k + 2] = smoothstep(0.75, 0.02, h + n.n2(x * 0.3, z * 0.3) * 0.18) * 255;
        this.control[k + 3] = 255;
      }
    }
  }

  private buildGeometry(segments: number): THREE.BufferGeometry {
    // Vertices bunch up toward the middle, where the player walks.
    const n = segments + 1;
    const pos = new Float32Array(n * n * 3);
    const warp = (t: number) => {
      const s = t * 2 - 1;
      return (s * 0.42 + Math.sign(s) * Math.pow(Math.abs(s), 3) * 0.58) * (WORLD / 2);
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = warp(i / segments);
        const z = warp(j / segments);
        pos.set([x, this.height(x, z), z], (j * n + i) * 3);
      }
    }
    const idx = new Uint32Array(segments * segments * 6);
    let k = 0;
    for (let j = 0; j < segments; j++) {
      for (let i = 0; i < segments; i++) {
        const a = j * n + i;
        idx[k++] = a; idx[k++] = a + n; idx[k++] = a + 1;
        idx[k++] = a + 1; idx[k++] = a + n; idx[k++] = a + n + 1;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    return g;
  }

  private buildMaterial(surfaces: SurfaceSet): THREE.Material {
    const { layers } = this.spec;
    const L = (l: SurfaceLayer) => `${layerIndex(l)}.0`;
    return wild(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
      uniforms: {
        ...surfaceUniforms(surfaces),
        uControl: { value: this.controlTex },
        uGround: { value: new THREE.Color(this.spec.tint) },
        uDry: { value: new THREE.Color(this.spec.dryTint) },
      },
      fragmentHead: `${SURFACE_GLSL}
        uniform sampler2D uControl; uniform vec3 uGround; uniform vec3 uDry;
        vec4 gColor; vec3 gNormal; float gAo;
        void layer(vec2 uv, float id, float w) {
          if (w < 0.004) return;
          float k = smoothstep(0.35, 0.65, wNoise(uv * 0.31));
          vec2 uv2 = mat2(0.809, -0.588, 0.588, 0.809) * uv * 0.71 + 0.37;
          vec4 n1 = surfNormal(uv, id), n2 = surfNormal(uv2, id);
          gColor += mix(surfColor(uv, id), surfColor(uv2, id), k) * w;
          gNormal += mix(n1.xyz, vec3(n2.x * 0.809 + n2.y * 0.588, n2.y * 0.809 - n2.x * 0.588, n2.z), k) * w;
          gAo += mix(n1.a, n2.a, k) * w;
        }`,
      color: /* glsl */ `
        vec2 guv = vWild.xz * 0.3;
        vec4 ctl = texture2D(uControl, vWild.xz / ${WORLD.toFixed(1)} + 0.5);
        vec3 gN = normalize(cross(dFdx(vWild), dFdy(vWild))); gN *= sign(gN.y);
        float hp = healthAt(vWild.xz);
        float edge = (wNoise(vWild.xz * 2.7) - 0.5) * 0.6 + (wNoise(vWild.xz * 9.0) - 0.5) * 0.35;
        float steep = smoothstep(0.74, 0.55, gN.y + edge * 0.1);
        float wet = smoothstep(0.25, 0.75, ctl.b + edge * 0.3);
        float path = smoothstep(0.3, 0.7, ctl.r + edge * 0.55);
        path *= 1.0 - uRegrow * smoothstep(0.35, 0.95, hp) * (1.0 - smoothstep(uAffect.z * 0.7, uAffect.z * 1.05, distance(vWild.xz, uAffect.xy)));
        float over = smoothstep(0.3, 0.7, ctl.g + edge * 0.7) * mix(0.18, 1.0, hp);
        float bare = (1.0 - hp) * smoothstep(0.42, 0.7, wNoise(vWild.xz * 0.35) + edge * 0.4) * 0.85;
        gColor = vec4(0.0); gNormal = vec3(0.0); gAo = 0.0;
        float left = 1.0;
        float w3 = steep; layer(guv * 0.6, ${L('rock')}, w3 * left); left *= 1.0 - w3;
        float w2 = max(path, bare); layer(guv, ${L(layers.path)}, w2 * left); left *= 1.0 - w2;
        layer(guv, ${L(layers.wet)}, wet * left); left *= 1.0 - wet;
        layer(guv, ${L(layers.over)}, over * left); left *= 1.0 - over;
        layer(guv, ${L(layers.base)}, left);
        vec3 tintG = mix(uDry, uGround, clamp(hp * 0.8 + 0.2, 0.0, 1.0));
        float macro = 0.78 + 0.44 * wFbm(vWild.xz * 0.045);
        diffuseColor.rgb = gColor.rgb * tintG * macro * (0.45 + 0.65 * gAo) * mix(0.3, 1.0, ctl.a);
        diffuseColor.rgb *= mix(1.0, 0.58, ctl.b * (1.0 - steep));`,
      roughness: 'roughnessFactor = clamp(gColor.a - ctl.b * 0.3, 0.46, 1.0);',
      normal: /* glsl */ `
        vec3 wnT = inverseTransformDirection(normal, viewMatrix);
        float fade = smoothstep(70.0, 12.0, length(vViewPosition));
        wnT = normalize(wnT + vec3(gNormal.x, 0.0, gNormal.y) * 1.15 * fade);
        normal = normalize((viewMatrix * vec4(wnT, 0.0)).xyz);`,
      light: /* glsl */ `
        float ring = abs(distance(vWild.xz, uPulse.xy) - uPulse.z);
        outgoingLight += vec3(0.55, 0.85, 0.62) * uPulse.w * (smoothstep(0.55, 0.0, ring) * 0.5 + smoothstep(5.0, 0.0, ring) * step(distance(vWild.xz, uPulse.xy), uPulse.z) * 0.1);`,
    });
  }
}

/** The same ground as the terrain, for pieces modelled in finer detail. Vertex colours darken wet or worn parts. */
export function groundMaterial(surfaces: SurfaceSet, layer: SurfaceLayer, tint: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const L = `${layerIndex(layer)}.0`;
  return wild(new THREE.MeshStandardMaterial({ color: tint, roughness: 1, vertexColors: true }), {
    uniforms: surfaceUniforms(surfaces),
    fragmentHead: SURFACE_GLSL,
    color: `vec2 guv = vWild.xz * 0.3; vec4 gc = surfColor(guv, ${L}); vec4 gn = surfNormal(guv, ${L});
      diffuseColor.rgb *= gc.rgb * (0.78 + 0.44 * wFbm(vWild.xz * 0.045)) * (0.45 + 0.65 * gn.a);`,
    roughness: 'roughnessFactor = mix(0.42, gc.a, smoothstep(0.3, 0.75, vColor.g));',
    normal: `vec3 wnG = inverseTransformDirection(normal, viewMatrix);
      normal = normalize((viewMatrix * vec4(normalize(wnG + vec3(gn.x, 0.0, gn.y) * 0.8), 0.0)).xyz);`,
  });
}

/** Cut soil. Vertex colours carry the layers, and level parts take on the turf that grows there. */
export function earthMaterial(surfaces: SurfaceSet, turf: SurfaceLayer): THREE.MeshStandardMaterial {
  const P = `${layerIndex('path')}.0`, T = `${layerIndex(turf)}.0`;
  return wild(new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: THREE.DoubleSide }), {
    uniforms: surfaceUniforms(surfaces),
    vertexHead: 'varying vec3 vObj;',
    vertex: 'vObj = position;',
    fragmentHead: `${SURFACE_GLSL}\nvarying vec3 vObj;`,
    color: `vec3 wnE = inverseTransformDirection(normalize(vNormal), viewMatrix);
      float level = smoothstep(0.55, 0.85, abs(wnE.y)) * step(vColor.r * 1.02, vColor.g);
      vec2 eUv = vec2(vObj.x + vObj.z * 0.8, vObj.y * 1.15) * 0.85;
      vec4 eC = surfColor(eUv, ${P}), eN = surfNormal(eUv, ${P});
      vec4 tC = surfColor(vWild.xz * 0.3, ${T}), tN = surfNormal(vWild.xz * 0.3, ${T});
      float crumbs = wNoise(eUv * 55.0) * 0.5 + wNoise(eUv * 130.0) * 0.5;
      vec3 cut = vColor.rgb * (0.42 + 1.05 * dot(eC.rgb, vec3(0.4, 0.4, 0.2))) * (0.62 + 0.4 * eN.a) * (0.72 + 0.5 * crumbs);
      diffuseColor.rgb = mix(cut, tC.rgb * (0.45 + 0.65 * tN.a), level);`,
    normal: `vec3 wnF = inverseTransformDirection(normal, viewMatrix);
      vec3 sideways = normalize(cross(vec3(0.0, 1.0, 0.0), wnF) + 1e-4);
      wnF = normalize(wnF + mix(sideways * eN.x + vec3(0.0, eN.y, 0.0), vec3(tN.x, 0.0, tN.y), level) * 0.85 + (crumbs - 0.5) * 0.3 * (1.0 - level));
      normal = normalize((viewMatrix * vec4(wnF, 0.0)).xyz);`,
  });
}

function segment(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
