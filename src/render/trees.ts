import * as THREE from 'three';
import { Rng } from '../core/rng';
import { foliageTexture } from './foliage-textures';
import { G, wild, wildDepth } from './shared';
import { layerIndex, SURFACE_GLSL, surfaceUniforms, type SurfaceSet } from './surfaces';

/** Grows a tree from a few numbers: trunk, then branches on branches, then leaf cards. */
export interface TreeSpec {
  leaf: 'oak' | 'birch' | 'alder' | 'shrub' | 'willow' | 'pine';
  bark: 'bark' | 'birch';
  height: number;
  radius: number;
  /** Children per level. */
  children: number[];
  /** Branch angle from the parent, per level, in radians. */
  angle: number[];
  /** Child length relative to the parent, per level. */
  ratio: number[];
  gnarl: number;
  /** Positive reaches for light, negative droops. */
  lift: number;
  /** First branch height on the trunk, 0..1. */
  clear: number;
  leafSize: number;
  leavesPerTwig: number;
  flare: number;
  roots: number;
  lean?: number;
  tint: [THREE.ColorRepresentation, THREE.ColorRepresentation];
  /** Leaf colour and share lost when the tree is under stress. */
  stress: { tint: THREE.ColorRepresentation; loss: number };
}

export const TREES = {
  willow: {
    leaf: 'willow', bark: 'bark', height: 8.6, radius: 0.42, children: [8, 6, 0], angle: [0.85, 0.75, 0.4], ratio: [0.62, 0.55, 0.4], gnarl: 0.2, lift: 0.045, clear: 0.34,
    leafSize: 2.7, leavesPerTwig: 9, flare: 1.5, roots: 5, lean: 0.12, tint: ['#637c46', '#94a568'], stress: { tint: '#a98a55', loss: 0.62 },
  },
  oak: {
    leaf: 'oak', bark: 'bark', height: 10.5, radius: 0.5, children: [8, 6, 4], angle: [0.95, 0.8, 0.7], ratio: [0.6, 0.55, 0.45], gnarl: 0.3, lift: 0.035, clear: 0.32,
    leafSize: 1.35, leavesPerTwig: 5, flare: 1.8, roots: 7, tint: ['#4f6a38', '#80904f'], stress: { tint: '#c6b95a', loss: 0.38 },
  },
  birch: {
    leaf: 'birch', bark: 'birch', height: 11, radius: 0.2, children: [13, 5, 0], angle: [0.75, 0.7, 0.5], ratio: [0.36, 0.5, 0.4], gnarl: 0.12, lift: 0.02, clear: 0.36,
    leafSize: 1.15, leavesPerTwig: 6, flare: 0.7, roots: 3, lean: 0.05, tint: ['#587040', '#7f8f58'], stress: { tint: '#b79a4c', loss: 0.5 },
  },
  alder: {
    leaf: 'alder', bark: 'bark', height: 8.4, radius: 0.26, children: [11, 5, 0], angle: [0.95, 0.75, 0.5], ratio: [0.42, 0.5, 0.4], gnarl: 0.2, lift: 0.03, clear: 0.25,
    leafSize: 1.3, leavesPerTwig: 6, flare: 1.3, roots: 6, lean: 0.08, tint: ['#4d6e3a', '#7d9152'], stress: { tint: '#8d8347', loss: 0.42 },
  },
  pine: {
    leaf: 'pine', bark: 'bark', height: 15, radius: 0.3, children: [64, 0], angle: [1.5, 0.7], ratio: [0.25, 0.4], gnarl: 0.05, lift: -0.012, clear: 0.14,
    leafSize: 1.5, leavesPerTwig: 5, flare: 0.8, roots: 4, tint: ['#3d5a3c', '#5e7a4e'], stress: { tint: '#7c7a48', loss: 0.2 },
  },
  shrub: {
    leaf: 'shrub', bark: 'bark', height: 1.7, radius: 0.06, children: [9, 4, 0], angle: [0.8, 0.7, 0.4], ratio: [0.7, 0.55, 0.4], gnarl: 0.3, lift: 0.06, clear: 0.05,
    leafSize: 0.5, leavesPerTwig: 7, flare: 0.4, roots: 0, tint: ['#5b6447', '#878a61'], stress: { tint: '#a08a4c', loss: 0.55 },
  },
  snag: {
    leaf: 'alder', bark: 'bark', height: 6.4, radius: 0.24, children: [7, 3, 0], angle: [1.05, 0.8, 0.5], ratio: [0.4, 0.45, 0.4], gnarl: 0.4, lift: 0.0, clear: 0.35,
    leafSize: 0, leavesPerTwig: 0, flare: 1.4, roots: 6, lean: 0.2, tint: ['#777777', '#777777'], stress: { tint: '#777777', loss: 0 },
  },
} satisfies Record<string, TreeSpec>;
export type TreeKind = keyof typeof TREES;

export interface TreeGeometry {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry | null;
  spread: number;
}

export function growTree(spec: TreeSpec, seed: number, detail = 1): TreeGeometry {
  const rng = new Rng(seed);
  const w = { pos: [] as number[], nor: [] as number[], uv: [] as number[], sway: [] as number[], idx: [] as number[] };
  const l = { pos: [] as number[], nor: [] as number[], uv: [] as number[], sway: [] as number[], center: [] as number[], rnd: [] as number[], idx: [] as number[] };
  const H = spec.height;
  const up = new THREE.Vector3(0, 1, 0);
  let spread = 0;

  type Node = { p: THREE.Vector3; d: THREE.Vector3; r: number; s: number };

  const branch = (level: number, origin: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, swayBase: number) => {
    const isTrunk = level === 0;
    const final = level >= spec.children.length - 1 || spec.children[level] === 0;
    const sections = Math.max(3, Math.round((isTrunk ? 22 : level === 1 ? 11 : 6) * (0.4 + 0.6 * detail)));
    const sides = Math.max(4, Math.round((isTrunk ? 26 : level === 1 ? 10 : 5) * (0.35 + 0.65 * detail)));
    const d = dir.clone().normalize();
    const p = origin.clone();
    const nodes: Node[] = [];
    const step = length / sections;
    for (let i = 0; i <= sections; i++) {
      const t = i / sections;
      const taper = isTrunk ? 1 - t * 0.78 : 1 - t * 0.82;
      const flare = isTrunk ? 1 + spec.flare * Math.exp(-t * length * 2.1) : 1;
      nodes.push({ p: p.clone(), d: d.clone(), r: Math.max(0.004, radius * taper * flare), s: swayBase + (isTrunk ? t * t * 0.12 : t * 0.22 * (level + 0.5)) });
      const g = spec.gnarl * (isTrunk ? 0.35 : 1);
      d.x += rng.gauss() * g * 0.32;
      d.z += rng.gauss() * g * 0.32;
      d.y += (isTrunk ? 0.05 : spec.lift * (level === 1 ? 1.6 : 1)) + rng.gauss() * g * 0.16;
      if (spec.leaf === 'willow' && level >= 1) d.y -= t * 0.16 * level;
      d.normalize();
      p.addScaledVector(d, step);
      spread = Math.max(spread, Math.hypot(p.x, p.z));
    }

    // Tube
    const base = w.pos.length / 3;
    const ref = Math.abs(nodes[0].d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up;
    const side = new THREE.Vector3().crossVectors(nodes[0].d, ref).normalize();
    const lobes = Array.from({ length: spec.roots }, (_, i) => (i / Math.max(1, spec.roots)) * Math.PI * 2 + rng.range(-0.3, 0.3));
    let along = 0;
    nodes.forEach((n, i) => {
      side.addScaledVector(n.d, -side.dot(n.d)).normalize();
      const other = new THREE.Vector3().crossVectors(n.d, side);
      if (i) along += step;
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        let r = n.r;
        if (isTrunk) {
          // Buttress roots at the foot, gentle fluting above.
          const foot = Math.exp(-along * 1.7);
          for (const lobe of lobes) r += n.r * 0.75 * foot * Math.pow(Math.max(0, Math.cos(a - lobe)), 9);
          r *= 1 + 0.05 * Math.sin(a * 5 + along * 1.3) + 0.035 * Math.sin(a * 9 - along * 2.1);
        }
        const nx = Math.cos(a), ny = Math.sin(a);
        w.pos.push(n.p.x + (side.x * nx + other.x * ny) * r, n.p.y + (side.y * nx + other.y * ny) * r - (isTrunk && i === 0 ? 0.35 : 0), n.p.z + (side.z * nx + other.z * ny) * r);
        w.nor.push(side.x * nx + other.x * ny, side.y * nx + other.y * ny, side.z * nx + other.z * ny);
        w.uv.push((j / sides) * Math.max(1, Math.round(radius * 7)), along * 0.52);
        w.sway.push(n.s);
      }
    });
    for (let i = 0; i < sections; i++) {
      for (let j = 0; j < sides; j++) {
        const a = base + i * (sides + 1) + j;
        const b = a + sides + 1;
        w.idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const at = (t: number): Node => {
      const f = t * sections;
      const i = Math.min(sections - 1, Math.floor(f));
      const k = f - i;
      const a = nodes[i], b = nodes[i + 1];
      return { p: a.p.clone().lerp(b.p, k), d: a.d.clone().lerp(b.d, k).normalize(), r: a.r + (b.r - a.r) * k, s: a.s + (b.s - a.s) * k };
    };

    if (!final) {
      const count = Math.max(2, Math.round(spec.children[level] * (0.55 + 0.45 * detail)));
      const spin = rng.range(0, 6.28);
      for (let c = 0; c < count; c++) {
        const t = isTrunk ? spec.clear + (0.98 - spec.clear) * ((c + rng.next() * 0.7) / count) : 0.25 + 0.72 * ((c + rng.next() * 0.6) / count);
        const n = at(Math.min(0.99, t));
        const a = spin + c * 2.39996 + rng.range(-0.35, 0.35);
        const s1 = new THREE.Vector3().crossVectors(n.d, Math.abs(n.d.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : up).normalize();
        const s2 = new THREE.Vector3().crossVectors(n.d, s1);
        const angle = spec.angle[level] * rng.range(0.8, 1.15) * (isTrunk ? 1.12 - t * 0.42 : 1);
        const cd = n.d.clone().multiplyScalar(Math.cos(angle)).addScaledVector(s1, Math.cos(a) * Math.sin(angle)).addScaledVector(s2, Math.sin(a) * Math.sin(angle));
        const shape = isTrunk ? (spec.leaf === 'pine' ? 1.22 - t : 0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, (t - spec.clear) / (1 - spec.clear) * 0.8 + 0.2))) : 1 - t * 0.4;
        branch(level + 1, n.p, cd, length * spec.ratio[level] * shape * rng.range(0.85, 1.15), n.r * (isTrunk ? 0.46 : 0.6), n.s);
      }
    }
    if (level > 0 && spec.leavesPerTwig && (final || level >= spec.children.length - 2)) {
      const cards = Math.max(1, Math.round(spec.leavesPerTwig * (final ? 1 : 0.5) * (0.4 + 0.6 * detail)));
      for (let c = 0; c < cards; c++) leafCard(at(Math.min(1, 0.2 + 0.8 * ((c + rng.next()) / cards))), length);
    }
  };

  const leafCard = (n: Node, reach: number) => {
    const hanging = spec.leaf === 'willow';
    const needle = spec.leaf === 'pine';
    const size = (needle ? Math.min(spec.leafSize, reach * 0.62 + 0.25) : spec.leafSize) * rng.range(0.75, 1.2) * (detail < 1 ? 1.25 : 1);
    const yaw = rng.range(0, Math.PI * 2);
    const x = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    let y: THREE.Vector3;
    if (hanging) y = new THREE.Vector3(rng.gauss() * 0.06, 1, rng.gauss() * 0.06).normalize();
    else if (needle) {
      y = n.d.clone().addScaledVector(up, rng.range(-0.35, 0.1)).normalize();
      x.crossVectors(y, up).normalize().addScaledVector(up, rng.gauss() * 0.55).normalize();
    } else {
      y = n.d.clone().addScaledVector(new THREE.Vector3(rng.gauss(), rng.gauss() * 0.7 + 0.35, rng.gauss()), 0.62).normalize();
      x.addScaledVector(y, -x.dot(y)).normalize();
    }
    const z = new THREE.Vector3().crossVectors(x, y);
    const base = l.pos.length / 3;
    const rnd = rng.next();
    const origin = n.p.clone();
    const width = hanging ? size * 0.72 : size;
    const cols = 2;
    const rows = hanging ? 4 : 2;
    const crown = new THREE.Vector3(0, H * (spec.leaf === 'pine' ? 0.45 : 0.62), 0);
    const outward = origin.clone().sub(crown).normalize();
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const v = r / rows;
        const lx = (u - 0.5) * width;
        const ly = (hanging ? v - 1 : v - 0.08) * size;
        const lz = -Math.pow(Math.abs(u - 0.5) * 2, 2) * width * 0.16 - (hanging ? 0 : v * v * size * 0.12);
        const q = origin.clone().addScaledVector(x, lx).addScaledVector(y, ly).addScaledVector(z, lz);
        l.pos.push(q.x, q.y, q.z);
        const nn = q.clone().sub(crown).normalize().lerp(outward, 0.35).addScaledVector(up, 0.32).normalize();
        l.nor.push(nn.x, nn.y, nn.z);
        l.uv.push(u, v);
        l.sway.push(n.s + 0.1 + (hanging ? (1 - v) * 0.5 : v * 0.2));
        l.center.push(origin.x, origin.y, origin.z);
        // y holds how deep inside the crown this card sits, used as cheap occlusion.
        l.rnd.push(rnd, THREE.MathUtils.clamp(q.distanceTo(crown) / (H * 0.42), 0, 1));
      }
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = base + r * (cols + 1) + c;
      l.idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
    }
  };

  const lean = spec.lean ?? 0;
  branch(0, new THREE.Vector3(0, 0, 0), new THREE.Vector3(rng.gauss() * lean, 1, rng.gauss() * lean), H * (spec.leaf === 'pine' || spec.leaf === 'birch' ? 0.95 : 0.72), spec.radius, 0);

  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(w.pos, 3));
  wood.setAttribute('normal', new THREE.Float32BufferAttribute(w.nor, 3));
  wood.setAttribute('uv', new THREE.Float32BufferAttribute(w.uv, 2));
  wood.setAttribute('aSway', new THREE.Float32BufferAttribute(w.sway, 1));
  wood.setIndex(w.idx);
  let leaves: THREE.BufferGeometry | null = null;
  if (l.idx.length) {
    leaves = new THREE.BufferGeometry();
    leaves.setAttribute('position', new THREE.Float32BufferAttribute(l.pos, 3));
    leaves.setAttribute('normal', new THREE.Float32BufferAttribute(l.nor, 3));
    leaves.setAttribute('uv', new THREE.Float32BufferAttribute(l.uv, 2));
    leaves.setAttribute('aSway', new THREE.Float32BufferAttribute(l.sway, 1));
    leaves.setAttribute('aCenter', new THREE.Float32BufferAttribute(l.center, 3));
    leaves.setAttribute('aRnd', new THREE.Float32BufferAttribute(l.rnd, 2));
    leaves.setIndex(l.idx);
  }
  return { wood, leaves, spread };
}

const SWAY = /* glsl */ `
  float gs = gust(wPos.xz);
  float swayPhase = uTime * 1.35 + wPos.x * 0.35 + wPos.z * 0.27;
  vec2 bendBy = uWind.xy * (gs * 0.9 + sin(swayPhase) * 0.22) * uWind.z;
  wPos.xz += bendBy * aSway * SWAYK;
`;

export function woodMaterial(surfaces: SurfaceSet, layer: 'bark' | 'birch', color: THREE.ColorRepresentation = '#ffffff', moss = layer === 'birch' ? 0.35 : 0.85): THREE.MeshStandardMaterial {
  return wild(new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 }), {
    uniforms: surfaceUniforms(surfaces),
    vertexHead: 'attribute float aSway; varying vec2 vBark; varying float vBase;',
    vertex: 'vBark = uv; vBase = position.y;',
    world: SWAY.replace('SWAYK', '1.0'),
    fragmentHead: `${SURFACE_GLSL}\nvarying vec2 vBark; varying float vBase;
      vec3 bumpUv(vec3 eye, vec3 N, vec2 uv, vec3 m) { vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 st0 = dFdx(uv), st1 = dFdy(uv); vec3 q1p = cross(q1, N), q0p = cross(N, q0); vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y; float det = max(dot(T, T), dot(B, B)); float s = det == 0.0 ? 0.0 : inversesqrt(det); return normalize(T * (m.x * s) + B * (m.y * s) + N * m.z); }`,
    color: `vec4 bark = surfColor(vBark, ${layerIndex(layer)}.0); vec4 barkN = surfNormal(vBark, ${layerIndex(layer)}.0);
      diffuseColor.rgb *= bark.rgb * (0.55 + 0.6 * barkN.a) * mix(0.62, 1.0, smoothstep(0.0, 1.1, vBase));
      vec3 mossC = surfColor(vWild.xz * 0.5 + vWild.y * 0.3, ${layerIndex('moss')}.0).rgb;`,
    normal: `vec3 wnB = inverseTransformDirection(normal, viewMatrix);
      float mossy = smoothstep(0.1, 0.75, wnB.y * 0.6 + wnB.x * -0.35 + wNoise(vWild.xz * 2.0 + vWild.y * 1.6) * 0.75 - 0.25) * smoothstep(3.4, 0.2, vBase) * ${moss.toFixed(2)};
      diffuseColor.rgb = mix(diffuseColor.rgb, mossC * 1.25, mossy);
      normal = bumpUv(-vViewPosition, normal, vBark, vec3(barkN.xy * 1.25, barkN.z));`,
  });
}

export function leafMaterial(spec: TreeSpec): { material: THREE.Material; depth: THREE.Material } {
  const map = foliageTexture(spec.leaf);
  const uniforms = { uTintA: { value: new THREE.Color(spec.tint[0]) }, uTintB: { value: new THREE.Color(spec.tint[1]) }, uTintS: { value: new THREE.Color(spec.stress.tint) }, uLoss: { value: spec.stress.loss } };
  const vertexHead = 'attribute float aSway; attribute vec3 aCenter; attribute vec2 aRnd; uniform float uLoss; varying vec3 vLeaf; varying float vHp;';
  const vertex = /* glsl */ `
    #ifdef USE_INSTANCING
      vec2 rootXZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
    #else
      vec2 rootXZ = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
    #endif
    float hp = healthAt(rootXZ);
    vHp = hp;
    float keep = smoothstep(-0.05, 0.05, (1.0 - uLoss * (1.0 - hp)) - aRnd.x);
    transformed = mix(aCenter, transformed, keep * mix(0.86, 1.0, hp));
    vLeaf = vec3(wHash(rootXZ), aRnd);
  `;
  const world = `${SWAY.replace('SWAYK', '1.0')}
    float fl = sin(uTime * 4.2 + aRnd.x * 40.0 + wPos.x) * 0.03 * (0.4 + gs) * uWind.z; wPos.xyz += vec3(fl, fl * 0.6, -fl);`;
  const options = { uniforms, vertexHead, vertex, world };
  const material = wild(new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide }), {
    ...options,
    fragmentHead: 'uniform vec3 uTintA; uniform vec3 uTintB; uniform vec3 uTintS; varying vec3 vLeaf; varying float vHp;',
    color: /* glsl */ `
      vec3 tint = mix(uTintA, uTintB, clamp(vLeaf.y * 0.7 + vLeaf.x * 0.45 - 0.08, 0.0, 1.0));
      tint = mix(tint, uTintS * (0.75 + 0.45 * vLeaf.y), (1.0 - vHp) * (0.45 + 0.55 * smoothstep(0.1, 0.8, vLeaf.y)));
      vec3 leafRaw = diffuseColor.rgb;
      diffuseColor.rgb *= tint * 1.45 * mix(0.42, 1.0, vLeaf.z);`,
    // Both faces share one smooth crown normal, which keeps foliage soft instead of flickering.
    normal: 'normal *= faceDirection;',
    light: /* glsl */ `
      vec3 toEye = normalize(cameraPosition - vWild);
      float through = pow(max(dot(-toEye, uSunDir), 0.0), 3.0) * 0.9 + 0.12;
      outgoingLight += diffuseColor.rgb * uSunColor * through * vLeaf.z * vec3(1.08, 1.0, 0.62) * 0.55;`,
  });
  return { material, depth: wildDepth({ ...options, map, alphaTest: 0.42 }) };
}

/** Puts many copies of a few grown variants into the scene. */
export function plantTrees(
  kind: TreeKind,
  places: { x: number; y: number; z: number; scale: number; turn: number }[],
  surfaces: SurfaceSet,
  options: { variants?: number; detail?: number; castShadow?: boolean; seed?: number } = {},
): THREE.Group {
  const { variants = 3, detail = 1, castShadow = true, seed = 1 } = options;
  const spec: TreeSpec = TREES[kind];
  const group = new THREE.Group();
  const wood = woodMaterial(surfaces, spec.bark);
  const leaf = spec.leafSize ? leafMaterial(spec) : null;
  const woodDepth = wildDepth({ vertexHead: 'attribute float aSway;', world: SWAY.replace('SWAYK', '1.0') });
  const dummy = new THREE.Object3D();
  for (let v = 0; v < variants; v++) {
    const mine = places.filter((_, i) => i % variants === v);
    if (!mine.length) continue;
    const tree = growTree(spec, seed * 131 + v * 17 + kind.length, detail);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
      mine.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.turn, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = depth as THREE.MeshDepthMaterial;
      mesh.computeBoundingSphere();
      group.add(mesh);
    };
    add(tree.wood, wood, woodDepth);
    if (tree.leaves && leaf) add(tree.leaves, leaf.material, leaf.depth);
  }
  group.userData.wind = G.uWind;
  return group;
}
