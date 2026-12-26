import * as THREE from 'three';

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
  uEye: { value: new THREE.Vector3(0, 0, 1) }, // x, z that plant detail is measured from, and extra blade width
  uRegrow: { value: 0 }, // how far plants reclaim closed paths inside the affected area
};

export type SharedUniforms = typeof G;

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
uniform vec3 uEye;
uniform float uRegrow;

float wHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
}
float wFbm(vec2 p) { return wNoise(p) * 0.55 + wNoise(p * 2.1 + 7.3) * 0.3 + wNoise(p * 4.3 + 1.7) * 0.15; }

/* Local health: uHealth inside the affected area, uAffect.w outside it. */
float healthAt(vec2 xz) {
  float d = distance(xz, uAffect.xy) + (wNoise(xz * 0.22) - 0.5) * uAffect.z * 0.45;
  return mix(uHealth, uAffect.w, smoothstep(uAffect.z * 0.62, uAffect.z * 1.05, d));
}

/* Gusts roll across the ground as moving noise. */
float gust(vec2 xz) { return wNoise(xz * 0.07 - uWind.xy * uTime * 0.42) * 0.75 + wNoise(xz * 0.23 - uWind.xy * uTime * 0.9) * 0.25; }

vec3 applyFog(vec3 color, vec3 world) {
  vec3 ray = world - cameraPosition;
  float dist = length(ray);
  vec3 dir = ray / max(dist, 0.001);
  float height = exp(-max(world.y - uFog.y, 0.0) * uFog.z);
  float amount = 1.0 - exp(-max(dist - 9.0, 0.0) * uFog.x * (0.35 + 0.9 * height));
  amount = min(amount, uFog.w);
  float sun = pow(max(dot(dir, uSunDir), 0.0), 5.0);
  return mix(color, mix(uFogColor, uFogSun, sun * 0.75), amount);
}
`;

const FOG_FRAGMENT = 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vWild);';

export interface WildOptions {
  /** GLSL run in the vertex shader after \`transformed\` is set (object space). */
  vertex?: string;
  /** GLSL run once \`wPos\` (world position, vec4) exists. May move it. */
  world?: string;
  vertexHead?: string;
  fragmentHead?: string;
  /** GLSL run after diffuseColor is final. */
  color?: string;
  /** GLSL run after \`normal\` is final. */
  normal?: string;
  /** GLSL that may change \`roughnessFactor\`. */
  roughness?: string;
  /** GLSL run on \`outgoingLight\` just before it is written. */
  light?: string;
  uniforms?: Record<string, THREE.IUniform>;
  fog?: boolean;
}

/**
 * Gives a built-in material the shared uniforms, height fog and hooks.
 * One place knows how three.js names its shader chunks.
 */
export function wild<T extends THREE.Material>(material: T, options: WildOptions = {}): T {
  const { fog = true } = options;
  const key = JSON.stringify([options.vertex, options.world, options.vertexHead, options.fragmentHead, options.color, options.normal, options.roughness, options.light, fog]);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, G, options.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vWild;\n${options.vertexHead ?? ''}`)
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
        vec4 mvPosition = viewMatrix * wPos;
        gl_Position = projectionMatrix * mvPosition;`,
      )
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = wPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vWild;\n${options.fragmentHead ?? ''}`)
      .replace('#include <alphatest_fragment>', `${options.color ?? ''}\n#include <alphatest_fragment>`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${options.roughness ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${options.normal ?? ''}`)
      .replace('#include <opaque_fragment>', `${options.light ?? ''}\n#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', fog ? FOG_FRAGMENT : '');
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** Same world-space movement for the shadow pass, so shadows sway with the leaves. */
export function wildDepth(options: WildOptions & { map?: THREE.Texture | null; alphaTest?: number }): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ map: options.map ?? null, alphaTest: options.alphaTest ?? 0, side: THREE.DoubleSide });
  return wild(material, { ...options, color: '', normal: '', light: '', roughness: '', fog: false });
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
