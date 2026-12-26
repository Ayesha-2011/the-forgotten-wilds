import * as THREE from 'three';
import { Rng } from '../core/rng';

/** Uniforms every world material shares. Changing one value here changes the whole scene. */
export const G = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector3(0.8, 0.35, 1) }, // direction xz in x,y and strength in z
  uHealth: { value: 0 },
  uAffect: { value: new THREE.Vector4(0, 0, 1, 1) }, // x, z, radius, health outside the radius
  uPlayer: { value: new THREE.Vector3(0, -99, 0) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3) },
  uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
  uFogColor: { value: new THREE.Color(0.6, 0.7, 0.68) },
  uFogSun: { value: new THREE.Color(1, 0.86, 0.6) },
  uFog: { value: new THREE.Vector4(0.012, 0, 0.08, 1) }, // density, base height, height falloff, max
  uPulse: { value: new THREE.Vector4(0, 0, -1, 0) }, // survey pulse x, z, radius, strength
  uEye: { value: new THREE.Vector4(0, 0, 30, 1) }, // x, z and reach that plants are drawn within, and extra width
  uRegrow: { value: 0 }, // how far plants reclaim closed paths inside the affected area
  uNoise: { value: noiseTexture() },
};

export type SharedUniforms = typeof G;

/** Soft tiling noise. One texture read replaces a lot of arithmetic for every pixel. */
function noiseTexture(): THREE.DataTexture {
  const N = 128;
  const rng = new Rng(7);
  const data = new Uint8Array(N * N * 4);
  for (let c = 0; c < 2; c++) {
    const sum = new Float32Array(N * N);
    for (const [cells, amp] of c ? [[16, 0.6], [32, 0.4]] : [[8, 0.62], [16, 0.38]]) {
      const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = (i / N) * cells, y = (j / N) * cells;
        const x0 = Math.floor(x), y0 = Math.floor(y);
        const s = (t: number) => t * t * (3 - 2 * t);
        const fx = s(x - x0), fy = s(y - y0);
        const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
        sum[j * N + i] += amp * ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy);
      }
    }
    for (let i = 0; i < N * N; i++) data[i * 4 + c] = data[i * 4 + c + 2] = sum[i] * 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.userData.shared = true;
  return t;
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uWind;
uniform float uHealth;
uniform vec4 uAffect;
uniform vec3 uPlayer;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uFogSun;
uniform vec4 uFog;
uniform vec4 uPulse;
uniform vec4 uEye;
uniform float uRegrow;
uniform sampler2D uNoise;

/* Local health: uHealth inside the affected area, uAffect.w outside it. The edge wanders. */
float healthAt(vec2 xz) {
  float wander = sin(xz.x * 0.31 + 1.3) * sin(xz.y * 0.27) + 0.5 * sin(xz.x * 0.83 - xz.y * 0.61);
  float d = distance(xz, uAffect.xy) + wander * uAffect.z * 0.13;
  return mix(uHealth, uAffect.w, smoothstep(uAffect.z * 0.62, uAffect.z * 1.05, d));
}

/* Gusts roll across the ground as slow crossing waves. */
float gust(vec2 xz) {
  float a = dot(xz, uWind.xy);
  return 0.5 + 0.28 * sin(a * 0.42 - uTime * 1.15) + 0.22 * sin(a * 0.19 + (xz.x - xz.y) * 0.16 - uTime * 0.63);
}

/* How much haze lies between the eye and a point, and how far it glows with sunlight. */
vec2 hazeAt(vec3 world) {
  vec3 ray = world - cameraPosition;
  float dist = length(ray);
  float height = exp(-max(world.y - uFog.y, 0.0) * uFog.z);
  float amount = min(1.0 - exp(-max(dist - 14.0, 0.0) * uFog.x * (0.35 + 0.9 * height)), uFog.w);
  float sun = max(dot(ray / max(dist, 0.001), uSunDir), 0.0);
  return vec2(amount, sun * sun * sun * 0.6);
}
vec3 applyHaze(vec3 color, vec2 haze) { return mix(color, mix(uFogColor, uFogSun, haze.y), haze.x); }
`;

export interface WildOptions {
  /** GLSL run in the vertex shader after \`transformed\` is set (object space). */
  vertex?: string;
  /** GLSL run once \`wPos\` (world position, vec4) exists. May move it. */
  world?: string;
  vertexHead?: string;
  fragmentHead?: string;
  /** GLSL for the object-space normal, for shapes that do not store one. */
  normal?: string;
  /** Light both faces of thin things the same way. */
  keepNormal?: boolean;
  /** GLSL run after diffuseColor is final. */
  color?: string;
  /** GLSL run on \`outgoingLight\` before haze is added. */
  light?: string;
  uniforms?: Record<string, THREE.IUniform>;
  fog?: boolean;
}

/**
 * Gives a built-in material the shared uniforms, haze and hooks.
 * One place knows how three.js names its shader chunks.
 */
export function wild<T extends THREE.Material>(material: T, options: WildOptions = {}): T {
  const { fog = true } = options;
  const key = JSON.stringify([options.vertex, options.world, options.vertexHead, options.fragmentHead, options.normal, options.color, options.light, options.keepNormal, fog]);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, G, options.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vWild; varying vec2 vHaze;\n${options.vertexHead ?? ''}`)
      .replace('#include <beginnormal_vertex>', options.normal ? `vec3 objectNormal = ${options.normal};` : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${options.vertex ?? ''}`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 wPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos = instanceMatrix * wPos;
        #endif
        wPos = modelMatrix * wPos;
        ${options.world ?? ''}
        vWild = wPos.xyz;
        vHaze = ${fog ? 'hazeAt(wPos.xyz)' : 'vec2(0.0)'};
        vec4 mvPosition = viewMatrix * wPos;
        gl_Position = projectionMatrix * mvPosition;`,
      )
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = wPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vWild; varying vec2 vHaze;\n${options.fragmentHead ?? ''}`)
      .replace('#include <alphatest_fragment>', `${options.color ?? ''}\n#include <alphatest_fragment>`)
      // Thin leaves use the light of their upper side on both faces.
      .replace('#include <normal_fragment_begin>', options.keepNormal ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'
        : options.normal ? `vec3 normal = normalize(mat3(viewMatrix) * ${options.normal}); vec3 nonPerturbedNormal = normal;` : '#include <normal_fragment_begin>')
      .replace('#include <opaque_fragment>', `${options.light ?? ''}\n${fog ? 'outgoingLight = applyHaze(outgoingLight, vHaze);' : ''}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** Same world-space movement for the shadow pass. */
export function wildDepth(options: WildOptions): THREE.MeshDepthMaterial {
  return wild(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), { ...options, color: '', light: '', fog: false });
}

export function disposeTree(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    const mats = [mesh.material, mesh.customDepthMaterial].flat().filter(Boolean) as THREE.Material[];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture && !v.userData.shared) textures.add(v);
      m.dispose();
    }
  });
  textures.forEach((t) => t.dispose());
}
