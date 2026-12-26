import * as THREE from 'three';
import { smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import { wild } from './shared';
import type { Terrain } from './terrain';

export interface GrassSpec {
  /** Tufts at full density. */
  count: number;
  height: [number, number];
  width: number;
  root: THREE.ColorRepresentation;
  tip: THREE.ColorRepresentation;
  /** Colours and height share where the ground is unhealthy. */
  dryRoot: THREE.ColorRepresentation;
  dryTip: THREE.ColorRepresentation;
  dryScale: number;
  /** Share of tufts that survive in unhealthy ground. */
  dryCover: number;
  density: (x: number, z: number) => number;
  /** Grows on paths as well. */
  overPaths?: boolean;
}

const CHUNK = 12;
const BLADES = 9;

/** Blades of grass in square chunks. Far chunks draw fewer tufts. */
export class Grass {
  readonly group = new THREE.Group();
  private chunks: { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; center: THREE.Vector3; total: number }[] = [];

  constructor(terrain: Terrain, spec: GrassSpec, private readonly reach: number, amount: number, seed: number, bare: { x: number; z: number; r: number }[] = []) {
    const rng = new Rng(seed);
    const blade = tuft(new Rng(seed + 5));
    const material = grassMaterial(spec, reach);
    const half = 51;
    const cells = Math.ceil((half * 2) / CHUNK);
    const buckets = new Map<number, number[]>();
    const total = Math.round(spec.count * amount);
    for (let i = 0; i < total; i++) {
      const x = rng.range(-half, half);
      const z = rng.range(-half, half);
      const r = Math.hypot(x, z);
      if (rng.next() > spec.density(x, z) * smoothstep(56, 46, r)) continue;
      const p = terrain.pathDistance(x, z);
      if (spec.overPaths ? p > 0.6 : p < 0.25 && rng.next() > smoothstep(-0.6, 0.9, p) * 0.6) continue;
      if (bare.some((b) => Math.hypot(b.x - x, b.z - z) < b.r)) continue;
      const y = terrain.height(x, z);
      if (terrain.spec.waterLevel !== null && y < terrain.spec.waterLevel + 0.06) continue;
      const key = Math.floor((x + half) / CHUNK) + Math.floor((z + half) / CHUNK) * cells;
      let list = buckets.get(key);
      if (!list) buckets.set(key, (list = []));
      list.push(x, y, z, rng.range(0, Math.PI * 2), rng.range(spec.height[0], spec.height[1]) * (0.7 + 0.6 * Math.max(0, terrain.noise.n2(x * 0.13, z * 0.13) + 0.5)), rng.next());
    }
    for (const list of buckets.values()) {
      const n = list.length / 6;
      const place = new Float32Array(n * 4);
      const extra = new Float32Array(n * 2);
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        place.set(list.slice(i * 6, i * 6 + 4), i * 4);
        extra.set(list.slice(i * 6 + 4, i * 6 + 6), i * 2);
        box.expandByPoint(v.set(list[i * 6], list[i * 6 + 1], list[i * 6 + 2]));
      }
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.index = blade.index;
      for (const [k, a] of Object.entries(blade.attributes)) geometry.setAttribute(k, a);
      geometry.setAttribute('aPlace', new THREE.InstancedBufferAttribute(place, 4));
      geometry.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 2));
      geometry.instanceCount = n;
      geometry.boundingSphere = box.expandByScalar(1).getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.layers.enable(0);
      this.group.add(mesh);
      this.chunks.push({ mesh, geometry, center: box.getCenter(new THREE.Vector3()), total: n });
    }
  }

  update(camera: THREE.Vector3, share = 1): void {
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(c.center.x - camera.x, c.center.z - camera.z) - CHUNK * 0.6);
      c.mesh.visible = d < this.reach;
      c.geometry.instanceCount = Math.ceil(c.total * share * (1 - 0.82 * smoothstep(8, this.reach * 0.85, d)));
    }
  }
}

function tuft(rng: Rng): THREE.BufferGeometry {
  const pos: number[] = [], bl: number[] = [], nor: number[] = [], idx: number[] = [];
  const SEG = 4;
  for (let b = 0; b < BLADES; b++) {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * 0.24;
    const turn = rng.range(0, Math.PI * 2);
    const scale = rng.range(0.55, 1.1);
    const base = pos.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG;
      const w = (1 - Math.pow(t, 1.8)) * 0.5 + 0.02;
      for (const side of s === SEG ? [0] : [-1, 1]) {
        // x is the side, y the height share, z the blade's own scale.
        pos.push(side * w, t, scale);
        bl.push(Math.cos(a) * r, Math.sin(a) * r, turn, b / BLADES);
        nor.push(0, 1, 0);
      }
    }
    for (let s = 0; s < SEG; s++) {
      const q = base + s * 2;
      if (s === SEG - 1) idx.push(q, q + 1, q + 2);
      else idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(bl, 4));
  g.setIndex(idx);
  return g;
}

function grassMaterial(spec: GrassSpec, reach: number): THREE.Material {
  return wild(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
    uniforms: {
      uRoot: { value: new THREE.Color(spec.root) }, uTip: { value: new THREE.Color(spec.tip) },
      uDryRoot: { value: new THREE.Color(spec.dryRoot) }, uDryTip: { value: new THREE.Color(spec.dryTip) },
      uShape: { value: new THREE.Vector4(spec.width, spec.dryScale, spec.dryCover, reach) },
    },
    vertexHead: 'attribute vec4 aPlace; attribute vec2 aExtra; attribute vec4 aBlade; uniform vec4 uShape; varying vec4 vGrass;',
    world: /* glsl */ `
      float hp = healthAt(aPlace.xz);
      float t = position.y;
      float away = distance(aPlace.xz, uEye.xy);
      float cover = smoothstep(-0.04, 0.04, mix(uShape.z, 1.0, hp) - aExtra.y);
      float tall = aExtra.x * position.z * mix(uShape.y, 1.0, hp) * cover * (1.0 - smoothstep(uShape.w * 0.72, uShape.w, away));
      float a1 = aPlace.w + aBlade.z;
      vec2 face = vec2(cos(a1), sin(a1));
      vec2 rootOff = mat2(cos(aPlace.w), sin(aPlace.w), -sin(aPlace.w), cos(aPlace.w)) * aBlade.xy;
      float gs = gust(aPlace.xz);
      vec2 lean = vec2(-face.y, face.x) * (0.3 + 0.85 * fract(aBlade.w * 7.7 + aExtra.y)) + uWind.xy * uWind.z * (gs * 0.95 + 0.12 * sin(uTime * 3.1 + aPlace.x * 1.7 + aBlade.w * 9.0));
      vec2 fromPlayer = aPlace.xz + rootOff - uPlayer.xz;
      float press = smoothstep(0.75, 0.1, length(fromPlayer)) * smoothstep(1.2, 0.2, abs(aPlace.y - uPlayer.y));
      lean += normalize(fromPlayer + 0.001) * press * 1.7;
      float bend = t * t;
      float wide = uShape.x * (1.0 + away * 0.03) * uEye.z;
      wPos.xyz = vec3(aPlace.x + rootOff.x, aPlace.y - 0.02, aPlace.z + rootOff.y);
      wPos.xz += face * position.x * wide * step(0.02, tall) + lean * bend * tall * 0.72;
      wPos.y += tall * t * (1.0 - 0.32 * bend * min(1.0, dot(lean, lean))) * (1.0 - press * 0.55);
      vGrass = vec4(t, hp, fract(aBlade.w * 5.3 + aExtra.y * 3.1), gs);`,
    fragmentHead: 'uniform vec3 uRoot; uniform vec3 uTip; uniform vec3 uDryRoot; uniform vec3 uDryTip; varying vec4 vGrass;',
    color: /* glsl */ `
      float patchy = wNoise(vWild.xz * 0.5);
      float dryness = clamp((1.0 - vGrass.y) + (vGrass.z - 0.72) * 0.6 * step(0.72, vGrass.z) + (patchy - 0.5) * 0.35, 0.0, 1.0);
      vec3 rootC = mix(uRoot, uDryRoot, dryness), tipC = mix(uTip, uDryTip, dryness);
      diffuseColor.rgb = mix(rootC, tipC, smoothstep(0.05, 0.95, vGrass.x)) * (0.8 + 0.4 * vGrass.z) * mix(0.8, 1.0, smoothstep(0.0, 0.5, vGrass.x));`,
    normal: 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
    light: /* glsl */ `
      vec3 eyeG = normalize(cameraPosition - vWild);
      float thru = pow(max(dot(-eyeG, uSunDir), 0.0), 4.0);
      outgoingLight += diffuseColor.rgb * uSunColor * (thru * 1.1 + 0.08) * vGrass.x * vGrass.x;
      outgoingLight *= 0.9 + vGrass.w * 0.24 * vGrass.x;
      float ringG = abs(distance(vWild.xz, uPulse.xy) - uPulse.z);
      outgoingLight += vec3(0.5, 0.8, 0.55) * uPulse.w * smoothstep(1.1, 0.0, ringG) * vGrass.x * 0.7;`,
  });
}
