import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Noise } from '../core/noise';
import { Rng } from '../core/rng';
import { wild, wildDepth } from './shared';
import { layerIndex, SURFACE_GLSL, surfaceUniforms, type SurfaceSet } from './surfaces';

export interface Place {
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
  tilt?: number;
}

/** Collects triangles with colour, sway and a per-part random value. */
export class PlantBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  /** x sway, y random threshold, z part id (1 = flower, 0 = green). */
  info: number[] = [];
  idx: number[] = [];

  strip(points: THREE.Vector3[], widths: number[], across: THREE.Vector3, colors: THREE.Color[], sway: number[], part = 0, rnd = 0, cup = 0): void {
    const base = this.pos.length / 3;
    const n = points.length;
    const d = new THREE.Vector3();
    const nn = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      d.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
      nn.crossVectors(across, d).normalize();
      if (nn.y < 0) nn.negate();
      for (const s of [-1, 0, 1]) {
        const p = points[i];
        const w = widths[i];
        const lift = Math.abs(s) * cup * w;
        this.pos.push(p.x + across.x * s * w + nn.x * lift, p.y + across.y * s * w + nn.y * lift, p.z + across.z * s * w + nn.z * lift);
        this.nor.push(nn.x - across.x * s * 0.35, nn.y + 0.3, nn.z - across.z * s * 0.35);
        const c = colors[i];
        const k = s === 0 ? 0.82 : 1;
        this.col.push(c.r * k, c.g * k, c.b * k);
        this.info.push(sway[i], rnd, part);
      }
      if (i) {
        const a = base + (i - 1) * 3;
        for (let q = 0; q < 2; q++) this.idx.push(a + q, a + q + 1, a + q + 3, a + q + 1, a + q + 4, a + q + 3);
      }
    }
  }

  dome(center: THREE.Vector3, radius: number, height: number, color: THREE.Color, sway: number, part = 1, rnd = 0, rings = 4, sides = 10): void {
    const base = this.pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) * Math.PI * 0.5;
      for (let j = 0; j <= sides; j++) {
        const b = (j / sides) * Math.PI * 2;
        const nx = Math.cos(b) * Math.cos(a), ny = Math.sin(a), nz = Math.sin(b) * Math.cos(a);
        this.pos.push(center.x + nx * radius, center.y + ny * height, center.z + nz * radius);
        this.nor.push(nx, ny + 0.2, nz);
        const k = 0.7 + 0.3 * ny + ((i * 7 + j * 3) % 3) * 0.06;
        this.col.push(color.r * k, color.g * k, color.b * k);
        this.info.push(sway, rnd, part);
        if (i && j) {
          const q = base + i * (sides + 1) + j;
          this.idx.push(q - 1, q, q - sides - 2, q, q - sides - 1, q - sides - 2);
        }
      }
    }
  }

  stem(points: THREE.Vector3[], r0: number, r1: number, color: THREE.Color, sway: number[], sides = 5, part = 0, rnd = 0): void {
    const base = this.pos.length / 3;
    const n = points.length;
    points.forEach((p, i) => {
      const r = r0 + (r1 - r0) * (i / (n - 1));
      for (let j = 0; j <= sides; j++) {
        const b = (j / sides) * Math.PI * 2;
        this.pos.push(p.x + Math.cos(b) * r, p.y, p.z + Math.sin(b) * r);
        this.nor.push(Math.cos(b), 0.25, Math.sin(b));
        this.col.push(color.r, color.g, color.b);
        this.info.push(sway[i], rnd, part);
        if (i && j) {
          const q = base + i * (sides + 1) + j;
          this.idx.push(q - 1, q - sides - 2, q, q, q - sides - 2, q - sides - 1);
        }
      }
    });
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const C = (c: THREE.ColorRepresentation) => new THREE.Color(c);

export function fernGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const b = new PlantBuilder();
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-out.z, 0, out.x);
    const L = rng.range(0.55, 0.85);
    const rise = rng.range(0.42, 0.72);
    const at = (t: number) => out.clone().multiplyScalar(t * L).setY(rise * Math.sin(t * 2.0) * 0.95 + 0.02 - t * t * 0.18);
    const pts = Array.from({ length: 9 }, (_, i) => at(i / 8));
    b.stem(pts, 0.007, 0.002, C('#59602c'), pts.map((_, i) => (i / 8) * 0.12), 3);
    const pairs = 15;
    for (let i = 1; i < pairs; i++) {
      const t = i / pairs;
      const p = at(t);
      const len = 0.21 * Math.sin(Math.PI * Math.pow(t, 0.6)) * (1.05 - t * 0.35) + 0.01;
      const c0 = C('#3c5a24').lerp(C('#88a448'), t * 0.7 + rng.range(0, 0.25));
      for (const s of [-1, 1]) {
        const dir = side.clone().multiplyScalar(s).addScaledVector(out, 0.35).setY(0.05 - t * 0.12).normalize();
        const across = out.clone().addScaledVector(dir, -out.dot(dir)).normalize();
        const q = [0, 0.55, 1].map((k) => p.clone().addScaledVector(dir, len * k).add(V(0, -k * k * len * 0.32, 0)));
        b.strip(q, [0.017, 0.02, 0.001], across, q.map((_, k) => c0.clone().multiplyScalar(0.85 + k * 0.12)), q.map(() => t * 0.14), 0, 0, 0.1);
      }
    }
  }
  return b.build();
}

export type FlowerKind = 'daisy' | 'knapweed' | 'poppy' | 'bell' | 'buttercup' | 'clover' | 'cowparsley';

export function flowerGeometry(kind: FlowerKind, seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const b = new PlantBuilder();
  const green = C('#66803a');
  const stems = { daisy: 3, knapweed: 3, poppy: 2, bell: 2, buttercup: 4, clover: 5, cowparsley: 1 }[kind];
  const tall = { daisy: 0.5, knapweed: 0.55, poppy: 0.52, bell: 0.46, buttercup: 0.4, clover: 0.22, cowparsley: 0.85 }[kind];
  for (let s = 0; s < stems; s++) {
    const a = rng.range(0, 6.28);
    const r = rng.range(0.01, 0.13);
    const h = tall * rng.range(0.75, 1.15);
    const lean = V(rng.gauss() * 0.08, 0, rng.gauss() * 0.08);
    const foot = V(Math.cos(a) * r, 0, Math.sin(a) * r);
    const pts = Array.from({ length: 6 }, (_, i) => foot.clone().add(V(lean.x * (i / 5) ** 2, (h * i) / 5, lean.z * (i / 5) ** 2)));
    b.stem(pts, 0.006, 0.004, green, pts.map((p) => p.y * 0.3), 4);
    for (let q = 0; q < (kind === 'clover' ? 3 : 4); q++) {
      const la = rng.range(0, 6.28);
      const p = pts[1 + (q % 3)];
      const d = V(Math.cos(la), 0.5, Math.sin(la));
      const L = kind === 'clover' ? 0.06 : rng.range(0.07, 0.14);
      const lp = [0, 0.4, 0.8, 1].map((k) => p.clone().addScaledVector(d, L * k).add(V(0, -k * k * L * 0.4, 0)));
      b.strip(lp, [0.004, 0.013, 0.009, 0.001], V(-d.z, 0, d.x).normalize(), lp.map(() => green), lp.map((v) => v.y * 0.3), 0, 0, 0.2);
    }
    const top = pts[5];
    const sway = h * 0.3;
    const petals = (n: number, len: number, wid: number, droop: number, color: THREE.Color, tipC: THREE.Color, up = 0.2) => {
      for (let i = 0; i < n; i++) {
        const pa = (i / n) * Math.PI * 2 + rng.range(-0.08, 0.08);
        const d = V(Math.cos(pa), 0, Math.sin(pa));
        const lp = [0, 0.35, 0.75, 1].map((k) => top.clone().addScaledVector(d, len * k).add(V(0, len * (up * k - droop * k * k), 0)));
        b.strip(lp, [wid * 0.35, wid, wid * 0.95, wid * 0.3], V(-d.z, 0, d.x), [color, color, tipC, tipC], [sway, sway, sway, sway], 1, 0, 0.22);
      }
    };
    if (kind === 'daisy') {
      petals(15, 0.052, 0.008, 0.25, C('#e9e6da'), C('#fbf8ee'));
      b.dome(top.clone().add(V(0, 0.001, 0)), 0.017, 0.012, C('#d79a1e'), sway);
    } else if (kind === 'knapweed') {
      b.dome(top.clone().add(V(0, -0.018, 0)), 0.016, 0.026, C('#4b4a2a'), sway);
      petals(20, 0.036, 0.004, -0.5, C('#8d3f86'), C('#c676b8'), 0.5);
      petals(12, 0.022, 0.004, -0.6, C('#7a3278'), C('#a95aa2'), 1.0);
    } else if (kind === 'poppy') {
      petals(4, 0.052, 0.036, -0.35, C('#8e1f14'), C('#cf4527'), 0.35);
      b.dome(top.clone().add(V(0, 0.006, 0)), 0.012, 0.012, C('#1f1c22'), sway);
    } else if (kind === 'buttercup') {
      petals(5, 0.024, 0.012, -0.3, C('#d9a413'), C('#f3cf3a'), 0.45);
      b.dome(top.clone().add(V(0, 0.002, 0)), 0.007, 0.007, C('#b98a16'), sway);
    } else if (kind === 'clover') {
      b.dome(top.clone().add(V(0, -0.012, 0)), 0.018, 0.028, C('#c9849c'), sway);
      petals(10, 0.016, 0.004, -0.6, C('#c98aa2'), C('#e7bccb'), 1.4);
    } else if (kind === 'bell') {
      for (let i = 0; i < 6; i++) {
        const p = pts[5].clone().lerp(pts[3], i / 7);
        const pa = i * 2.4;
        const c = p.clone().add(V(Math.cos(pa) * 0.028, -0.006, Math.sin(pa) * 0.028));
        for (let q = 0; q < 5; q++) {
          const qa = (q / 5) * 6.283;
          const d = V(Math.cos(qa), 0, Math.sin(qa));
          const lp = [0, 0.5, 1].map((k) => c.clone().addScaledVector(d, 0.006 + 0.011 * k * k).add(V(0, -0.032 * k, 0)));
          b.strip(lp, [0.004, 0.008, 0.005], V(-d.z, 0, d.x), [C('#565aa8'), C('#6f74c4'), C('#9aa0de')], [sway, sway, sway], 1);
        }
      }
    } else {
      for (let i = 0; i < 9; i++) {
        const ra = (i / 9) * 6.283;
        const tip = top.clone().add(V(Math.cos(ra) * 0.1, 0.05 - (i % 2) * 0.015, Math.sin(ra) * 0.1));
        b.stem([top, tip], 0.0025, 0.0015, green, [sway, sway], 3);
        for (let q = 0; q < 6; q++) b.dome(tip.clone().add(V(rng.gauss() * 0.014, rng.range(0, 0.008), rng.gauss() * 0.014)), 0.008, 0.005, C('#f2efe2'), sway, 1, 0, 2, 5);
      }
    }
  }
  return b.build();
}

export function reedGeometry(seed: number, cattail: boolean): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const b = new PlantBuilder();
  for (let i = 0; i < 16; i++) {
    const a = rng.range(0, 6.28);
    const r = Math.sqrt(rng.next()) * 0.3;
    const h = rng.range(1.1, 2.1);
    const lean = V(rng.gauss() * 0.16, 0, rng.gauss() * 0.16);
    const foot = V(Math.cos(a) * r, -0.5, Math.sin(a) * r);
    const head = cattail && i % 4 === 0;
    const pts = Array.from({ length: 7 }, (_, k) => foot.clone().add(V(lean.x * (k / 6) ** 2, ((h + 0.5) * k) / 6, lean.z * (k / 6) ** 2)));
    const c0 = C('#56652c').lerp(C('#8c8a44'), rng.next());
    if (head) {
      b.stem(pts, 0.011, 0.007, c0, pts.map((p) => Math.max(0, p.y) * 0.16), 5);
      const t = pts[6];
      b.stem([t.clone().add(V(0, -0.26, 0)), t.clone().add(V(0, -0.25, 0)), t.clone().add(V(0, -0.05, 0)), t.clone().add(V(0, -0.04, 0))].map((p, k) => p.add(V(0, 0, 0)).setY(p.y + k * 0.0001)), 0.028, 0.026, C('#59371f'), [h * 0.16, h * 0.16, h * 0.16, h * 0.16], 9);
    } else {
      const ta = rng.range(0, 6.28);
      b.strip(pts, [0.018, 0.02, 0.02, 0.018, 0.015, 0.01, 0.001], V(Math.cos(ta), 0, Math.sin(ta)), pts.map((_, k) => c0.clone().lerp(C('#b3aa5e'), k / 9)), pts.map((p) => Math.max(0, p.y) * 0.17), 0, 0, 0.3);
    }
  }
  return b.build();
}

export function lilyGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const b = new PlantBuilder();
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0, 6.28);
    const r = i ? rng.range(0.28, 0.85) : 0;
    const c = V(Math.cos(a) * r, 0.012 + i * 0.003, Math.sin(a) * r);
    const R = rng.range(0.15, 0.27);
    const turn = rng.range(0, 6.28);
    const color = C('#4d6b2e').lerp(C('#87963f'), rng.next());
    const base = b.pos.length / 3;
    const n = 26;
    const rnd = rng.next();
    for (let k = 0; k <= 3; k++) for (let j = 0; j <= n; j++) {
      const q = turn + 0.16 + (j / n) * (Math.PI * 2 - 0.32);
      const rr = (k / 3) * R * (1 + 0.025 * Math.sin(j * 1.7));
      b.pos.push(c.x + Math.cos(q) * rr, c.y + (k === 3 ? 0.012 : 0) + Math.sin(j * 2.1) * 0.002 * k, c.z + Math.sin(q) * rr);
      b.nor.push(Math.cos(q) * 0.1, 1, Math.sin(q) * 0.1);
      const s = 0.75 + k * 0.1 + (j % 2) * 0.05;
      b.col.push(color.r * s, color.g * s, color.b * s);
      b.info.push(0, rnd, 0);
      if (k && j) { const p = base + k * (n + 1) + j; b.idx.push(p - 1, p, p - n - 2, p, p - n - 1, p - n - 2); }
    }
    if (i === 1 || i === 4) {
      for (let ring = 0; ring < 3; ring++) for (let p = 0; p < 9; p++) {
        const pa = (p / 9) * 6.283 + ring * 0.35;
        const d = V(Math.cos(pa), 0, Math.sin(pa));
        const L = 0.1 - ring * 0.022;
        const lp = [0, 0.4, 0.8, 1].map((k) => c.clone().add(V(0, 0.03, 0)).addScaledVector(d, L * k).add(V(0, L * k * (0.35 + ring * 0.5), 0)));
        b.strip(lp, [0.008, 0.02, 0.016, 0.002], V(-d.z, 0, d.x), [C('#d99ab0'), C('#eec3cf'), C('#fbeef0'), C('#fff8f6')], [0, 0, 0, 0], 1, 0, 0.3);
      }
      b.dome(c.clone().add(V(0, 0.045, 0)), 0.014, 0.018, C('#e0aa35'), 0);
    }
  }
  return b.build();
}

export function mushroomGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const b = new PlantBuilder();
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, 6.28);
    const r = rng.range(0, 0.16);
    const h = rng.range(0.05, 0.13);
    const p = V(Math.cos(a) * r, 0, Math.sin(a) * r);
    b.stem([p, p.clone().add(V(0.004, h * 0.6, 0)), p.clone().add(V(0.006, h, 0))], 0.012, 0.008, C('#d8ccb0'), [0, 0, 0], 8);
    b.dome(p.clone().add(V(0.006, h - 0.006, 0)), h * 0.42, h * 0.3, C('#9a5a30').lerp(C('#c98d4e'), rng.next()), 0, 0, 0, 6, 16);
  }
  return b.build();
}

/** Small plants share one material: coloured vertices, wind, and health-driven growth. */
export function plantMaterial(options: { bloom?: boolean; persist?: number; stress?: THREE.ColorRepresentation; sway?: number } = {}) {
  const { bloom = false, persist = 0.45, stress = '#a58d52', sway = 1 } = options;
  const o = {
    uniforms: { uPersist: { value: persist }, uStress: { value: C(stress) } },
    vertexHead: 'attribute vec3 aInfo; uniform float uPersist; varying vec2 vPlant;',
    vertex: /* glsl */ `
      #ifdef USE_INSTANCING
        vec3 rootP = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 rootP = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      float hp = healthAt(rootP.xz);
      float id = wHash(rootP.xz * 1.37);
      float grown = smoothstep(id * (1.0 - uPersist) - 0.03, id * (1.0 - uPersist) + 0.16, hp - 0.02);
      transformed *= mix(0.0, mix(0.72, 1.0, hp), grown);
      vPlant = vec2(hp, id);`,
    world: `float gs = gust(wPos.xz); wPos.xz += uWind.xy * uWind.z * aInfo.x * ${sway.toFixed(2)} * (gs * 1.4 + 0.3 * sin(uTime * 2.4 + rootP.x * 2.0 + aInfo.x * 6.0));
      vec2 fp = wPos.xz - uPlayer.xz; float pr = smoothstep(0.6, 0.05, length(fp)) * step(abs(rootP.y - uPlayer.y), 1.0); wPos.xz += normalize(fp + 0.001) * pr * aInfo.x * 0.9;`,
  };
  const material = wild(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), {
    ...o,
    fragmentHead: 'uniform vec3 uStress; varying vec2 vPlant;',
    color: `diffuseColor.rgb = mix(diffuseColor.rgb, uStress * (dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * 2.2 + 0.05), (1.0 - vPlant.x) * ${bloom ? '0.35' : '0.75'});`,
    normal: 'normal *= faceDirection; normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.45));',
    light: 'vec3 eyeP = normalize(cameraPosition - vWild); outgoingLight += diffuseColor.rgb * uSunColor * (pow(max(dot(-eyeP, uSunDir), 0.0), 3.0) * 1.1 + 0.1);',
  });
  return { material, depth: wildDepth(o) };
}

export function scatterMesh(geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material | null, places: Place[], castShadow = false): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  const o = new THREE.Object3D();
  places.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.rotation.set(p.tilt ?? 0, p.turn, 0);
    o.scale.setScalar(p.scale);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.receiveShadow = true;
  mesh.castShadow = castShadow;
  if (depth) mesh.customDepthMaterial = depth as THREE.MeshDepthMaterial;
  if (places.length) mesh.computeBoundingSphere();
  return mesh;
}

export function rockGeometry(seed: number, detail: number, flat = 0.72): THREE.BufferGeometry {
  const n = new Noise(seed);
  const rng = new Rng(seed);
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  // Slice with random planes for broad faces, then roughen.
  const planes = Array.from({ length: 11 }, () => ({ n: V(rng.gauss(), rng.gauss() * 0.7, rng.gauss()).normalize(), d: rng.range(0.62, 0.92) }));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const pl of planes) {
      const over = v.dot(pl.n) - pl.d;
      if (over > 0) v.addScaledVector(pl.n, -over * 0.9);
    }
    const k = 1 + n.fbm3(v.x * 1.4, v.y * 1.4, v.z * 1.4, 4) * 0.18 + n.fbm3(v.x * 6, v.y * 6, v.z * 6, 3) * 0.035;
    p.setXYZ(i, v.x * k, v.y * k * flat, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

export function rockMaterial(surfaces: SurfaceSet, moss = 0.8, tint: THREE.ColorRepresentation = '#ffffff'): THREE.MeshStandardMaterial {
  return wild(new THREE.MeshStandardMaterial({ color: tint, roughness: 0.92 }), {
    uniforms: surfaceUniforms(surfaces),
    fragmentHead: `${SURFACE_GLSL}
      vec4 tri(sampler2DArray t, vec3 p, vec3 w, float id) { return texture(t, vec3(p.zy, id)) * w.x + texture(t, vec3(p.xz, id)) * w.y + texture(t, vec3(p.xy, id)) * w.z; }
      vec3 rockN; float rockAo;`.replace('sampler2DArray t', 'highp sampler2DArray t'),
    color: /* glsl */ `
      vec3 rn = normalize(cross(dFdx(vWild), dFdy(vWild)));
      vec3 rw = pow(abs(rn), vec3(3.0)); rw /= rw.x + rw.y + rw.z;
      vec4 rc = tri(uSurfColor, vWild * 0.55, rw, ${layerIndex('rock')}.0); vec4 rnm = tri(uSurfNormal, vWild * 0.55, rw, ${layerIndex('rock')}.0);
      rockN = rnm.xyz * 2.0 - 1.0; rockAo = rnm.a;
      vec3 stone = rc.rgb * rc.rgb * 1.15;
      vec4 mc = tri(uSurfColor, vWild * 0.6, rw, ${layerIndex('moss')}.0);
      float cap = smoothstep(0.35, 0.85, rn.y + (wNoise(vWild.xz * 1.8) - 0.5) * 0.9) * ${moss.toFixed(2)};
      diffuseColor.rgb *= mix(stone, mc.rgb * mc.rgb * 1.2, cap) * (0.5 + 0.6 * rockAo);`,
    normal: `vec3 rwn = inverseTransformDirection(normal, viewMatrix); vec3 tx = normalize(cross(rwn, vec3(0.13, 0.98, 0.21))); vec3 ty = cross(rwn, tx); normal = normalize((viewMatrix * vec4(normalize(rwn + (tx * rockN.x + ty * rockN.y) * 0.8), 0.0)).xyz);`,
  });
}

/** A fallen log with a hollow end and bracket fungi, built from tubes. */
export function logGeometry(seed: number, length: number, radius: number): THREE.BufferGeometry {
  const n = new Noise(seed);
  const rng = new Rng(seed);
  const rows = 26, cols = 28;
  const pos: number[] = [], uv: number[] = [], sway: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const t = i / rows;
    const a = (j / cols) * Math.PI * 2;
    const r = radius * (1 - t * 0.28) * (1 + 0.12 * n.n2(Math.cos(a) * 1.3 + t * 3, Math.sin(a) * 1.3)) * (1 + 0.04 * Math.sin(a * 7 + t * 5));
    pos.push((t - 0.5) * length + (i === 0 || i === rows ? n.n2(a * 2, i) * 0.12 : 0), Math.cos(a) * r + Math.sin(t * 3) * 0.05, Math.sin(a) * r);
    uv.push((j / cols) * 2, t * length * 0.36);
    sway.push(0);
    if (i && j) { const p = i * (cols + 1) + j; idx.push(p - 1, p - cols - 2, p, p, p - cols - 2, p - cols - 1); }
  }
  for (const end of [0, rows]) {
    const c = pos.length / 3;
    pos.push(((end / rows) - 0.5) * length * 0.94, Math.sin((end / rows) * 3) * 0.05, 0);
    uv.push(0.5, 0.5);
    sway.push(0);
    for (let j = 0; j < cols; j++) { const p = end * (cols + 1) + j; if (end) idx.push(c, p + 1, p); else idx.push(c, p, p + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.seed = rng.next();
  return g;
}

export { mergeGeometries };
