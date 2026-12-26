import * as THREE from 'three';

/**
 * Paints tiling ground, rock and bark textures on the graphics card at start-up.
 * Each layer has a colour map (roughness in alpha) and a normal map (occlusion in alpha).
 */
export const LAYERS = ['litter', 'moss', 'path', 'rock', 'mud', 'bark', 'birch', 'meadow'] as const;
export type SurfaceLayer = (typeof LAYERS)[number];
export const layerIndex = (l: SurfaceLayer) => LAYERS.indexOf(l);

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec3 h3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
/* Every function repeats after 'per' cells, so the textures tile. */
float vn(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define C(o) h1(mod(i + o, per))
  return mix(mix(C(vec2(0)), C(vec2(1, 0)), f.x), mix(C(vec2(0, 1)), C(vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p, float per) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vn(p, per); p = p * 2.0; per *= 2.0; a *= 0.5; } return s; }
vec3 cell(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y); vec2 c = mod(i + o, per); vec2 r = o + h2(c) - f; float d = dot(r, r);
    if (d < a) { b = a; a = d; id = h1(c + 7.0); } else if (d < b) b = d;
  }
  return vec3(sqrt(a), sqrt(b), id);
}
/* Scatter one shape per cell. Returns height in x, colour id in y, position along the shape in z. */
vec3 scatter(vec2 p, float per, float len, float wid, float density, float bend, float seed) {
  vec2 i = floor(p), f = fract(p); vec3 best = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y); vec2 c = mod(i + o, per) + seed; vec3 r = h3(c);
    if (r.z > density) continue;
    vec2 q = f - o - h2(c + 3.7); float a = r.x * 6.2831; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
    float s = 0.7 + 0.6 * r.y; q /= s; q.y += bend * q.x * q.x * (r.y - 0.5) * 8.0;
    float t = q.x / len * 0.5 + 0.5; if (t < 0.0 || t > 1.0) continue;
    float w = wid * pow(sin(3.14159 * pow(t, 0.8)), 0.8); float e = 1.0 - abs(q.y) / max(w, 0.001);
    if (e > 0.0) { float hgt = (0.4 + 0.6 * r.y) * smoothstep(0.0, 0.25, e) * (0.75 + 0.25 * smoothstep(0.0, 0.18, abs(q.y) / wid)); if (hgt > best.x) best = vec3(hgt, h1(c + 11.0), t); }
  }
  return best;
}
/* Colour in rgb and roughness in a; height through 'height'. */
vec4 surface(vec2 uv, out float height) {
  vec3 col; float rough = 0.95;
  float n = fbm(uv * 6.0, 6.0), fine = fbm(uv * 40.0, 40.0), grain = vn(uv * 220.0, 220.0);
  #if LAYER == 0
  { /* forest litter */
    height = n * 0.35 + fine * 0.18; col = mix(vec3(0.075, 0.052, 0.034), vec3(0.15, 0.108, 0.068), fine * 1.2 + grain * 0.25);
    for (int k = 0; k < 5; k++) {
      float fk = float(k); vec3 s = scatter(uv * (9.0 + fk * 3.0) + fk * 0.37, 9.0 + fk * 3.0, 0.43, 0.15, 0.86, 0.22, fk * 17.0);
      if (s.x > 0.0) { vec3 a = mix(vec3(0.24, 0.135, 0.06), vec3(0.34, 0.235, 0.11), s.y); a = mix(a, vec3(0.17, 0.145, 0.07), step(0.78, s.y)); a *= 0.5 + 0.55 * s.x + 0.4 * fine; a *= 0.86 + 0.28 * step(0.5, fract(s.z * 7.0 + s.y)); col = mix(col, a, smoothstep(0.02, 0.09, s.x));  height = max(height * 0.96, 0.28 + fk * 0.07 + s.x * 0.24); }
    }
    vec3 t = scatter(uv * 12.0, 12.0, 0.48, 0.016, 0.45, 0.5, 91.0); if (t.x > 0.0) { col = vec3(0.13, 0.09, 0.06) * (0.7 + t.x * 0.6); height += t.x * 0.3; }
  }
  #elif LAYER == 1
  { /* moss */
    vec3 c = cell(uv * 26.0, 26.0); float tuft = 1.0 - c.x; float c2 = cell(uv * 80.0, 80.0).x;
    height = n * 0.5 + tuft * 0.35 + (1.0 - c2) * 0.18;
    col = mix(vec3(0.052, 0.085, 0.024), vec3(0.165, 0.215, 0.062), clamp(tuft * 0.75 + (1.0 - c2) * 0.35 + n * 0.3 - 0.2, 0.0, 1.0)); col = mix(col, vec3(0.2, 0.19, 0.07), smoothstep(0.6, 0.85, n) * 0.35);
  }
  #elif LAYER == 2
  { /* trodden path */
    vec3 a = cell(uv * 16.0, 16.0), b = cell(uv * 42.0, 42.0); float pa = step(0.62, a.z) * smoothstep(0.42, 0.16, a.x), pb = step(0.45, b.z) * smoothstep(0.42, 0.18, b.x);
    height = n * 0.45 + fine * 0.22; col = mix(vec3(0.175, 0.125, 0.082), vec3(0.3, 0.225, 0.15), n * 0.7 + fine * 0.45);
    vec3 stone = mix(vec3(0.24, 0.215, 0.185), vec3(0.4, 0.37, 0.32), fract(a.z * 13.0)); col = mix(col, stone * (0.75 + fine * 0.5), pa); col = mix(col, stone * (0.62 + 0.4 * b.z), pb * (1.0 - pa)); height += pa * 0.38 + pb * 0.16;
    rough = 0.92 - pa * 0.12;
  }
  #elif LAYER == 3
  { /* rock */
    float r = 1.0 - abs(fbm(uv * 5.0 + n, 5.0) * 2.0 - 1.0); vec3 c = cell(uv * vec2(7.0) + vec2(fine * 0.3), 7.0); float crack = smoothstep(0.0, 0.07, c.y - c.x);
    height = r * 0.45 + n * 0.35 + fine * 0.2; height *= 0.55 + 0.45 * crack; col = mix(vec3(0.15, 0.145, 0.135), vec3(0.34, 0.325, 0.295), height + grain * 0.12 - 0.05); col = mix(col, vec3(0.23, 0.2, 0.15), smoothstep(0.55, 0.8, n) * 0.6);
    float lichen = smoothstep(0.62, 0.72, fbm(uv * 18.0 + 3.0, 18.0)); col = mix(col, vec3(0.34, 0.36, 0.26), lichen * 0.5); col *= 0.6 + 0.4 * crack; rough = 0.85;
  }
  #elif LAYER == 4
  { /* mud */
    vec3 c = cell(uv * 11.0 + fine * 0.22, 11.0); float crack = smoothstep(0.0, 0.055, c.y - c.x); height = n * 0.55 + fine * 0.15 + crack * 0.16;
    col = mix(vec3(0.075, 0.06, 0.042), vec3(0.165, 0.135, 0.095), n + grain * 0.12); col *= 0.72 + crack * 0.28; rough = 0.55 + n * 0.3;
  }
  #elif LAYER == 5
  { /* furrowed bark */
    vec2 q = uv * vec2(9.0, 3.0); float warp = fbm(uv * vec2(6.0, 4.0), 12.0); q.x += (warp - 0.5) * 1.2; q.y += (fine - 0.5) * 0.5; vec3 c = cell(q, 9.0);
    float ridge = smoothstep(0.02, 0.26, c.y - c.x); float fib = fbm(uv * vec2(70.0, 9.0), 630.0);
    height = ridge * 0.62 + fib * 0.26 + n * 0.12; col = mix(vec3(0.04, 0.031, 0.024), vec3(0.25, 0.205, 0.158), height * 0.98 + grain * 0.1); col = mix(col, vec3(0.13, 0.15, 0.07), smoothstep(0.52, 0.72, fbm(uv * 7.0 + 5.0, 7.0)) * ridge * 0.55); rough = 0.94;
  }
  #elif LAYER == 6
  { /* birch bark */
    float band = fbm(uv * vec2(3.0, 28.0), 84.0); vec3 s = scatter(uv * vec2(5.0, 16.0), 80.0, 0.45, 0.07, 0.5, 0.0, 5.0); float scar = smoothstep(0.64, 0.74, fbm(uv * vec2(4.0, 5.0) + 2.0, 20.0));
    height = 0.6 + band * 0.2 - scar * 0.4; col = mix(vec3(0.52, 0.49, 0.43), vec3(0.74, 0.71, 0.64), band); float mark = smoothstep(0.62, 0.72, vn(uv * vec2(7.0, 60.0), 420.0) * 0.7 + vn(uv * vec2(3.0, 24.0), 72.0) * 0.4); col = mix(col, vec3(0.1, 0.085, 0.075), clamp(mark * 0.85 + scar * 0.9, 0.0, 1.0)); height -= mark * 0.15; rough = 0.8;
  }
  #else
  { /* meadow thatch */
    height = n * 0.3 + fine * 0.2; col = mix(vec3(0.085, 0.082, 0.036), vec3(0.18, 0.165, 0.075), fine + n * 0.4);
    for (int k = 0; k < 6; k++) { float fk = float(k); vec3 s = scatter(uv * (15.0 + fk * 3.0) + fk * 0.21, 15.0 + fk * 3.0, 0.5, 0.034, 0.95, 1.4, fk * 13.0 + 2.0); if (s.x > 0.0) { vec3 a = mix(vec3(0.15, 0.19, 0.06), vec3(0.34, 0.29, 0.13), s.y); col = mix(col, a * (0.55 + s.x * 0.6), 0.88); height = max(height, 0.2 + fk * 0.08 + s.x * 0.26); } }
  }
  #endif
  height = clamp(height, 0.0, 1.0); return vec4(max(col, 0.0), rough);
}
`;

const VERT = 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export interface SurfaceSet {
  color: THREE.Texture;
  normal: THREE.Texture;
}

let cached: { set: SurfaceSet; size: number } | null = null;

export function bakeSurfaces(renderer: THREE.WebGLRenderer, size: number): SurfaceSet {
  if (cached && cached.size === size) return cached.set;
  const make = () => {
    const rt = new THREE.WebGLArrayRenderTarget(size, size, LAYERS.length, { depthBuffer: false });
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
    rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    rt.texture.userData.shared = true;
    return rt;
  };
  const colorRT = make();
  const normalRT = make();
  // Colour and height are drawn once, then the normal map is measured from the height.
  const raw = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, count: 2, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.Camera();
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader, depthTest: false });
  const copy = pass(`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uMap; void main(){ vec4 s = texture(uMap, vUv); o = vec4(sqrt(s.rgb), s.a); }`, { uMap: { value: raw.textures[0] } });
  const relief = pass(`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uMap; uniform float uTexel;
    float at(vec2 p) { return texture(uMap, vUv + p * uTexel).r; }
    void main(){ float h = at(vec2(0.0)); float k = ${(size / 90).toFixed(2)}; vec3 n = normalize(vec3((at(vec2(-1, 0)) - at(vec2(1, 0))) * k, (at(vec2(0, -1)) - at(vec2(0, 1))) * k, 1.0));
      float wide = (at(vec2(7, 7)) + at(vec2(-7, 7)) + at(vec2(7, -7)) + at(vec2(-7, -7))) * 0.25; o = vec4(n * 0.5 + 0.5, clamp(0.55 + h * 0.75 + (h - wide) * 0.6, 0.25, 1.0)); }`, { uMap: { value: raw.textures[1] }, uTexel: { value: 1 / size } });
  const previous = renderer.getRenderTarget();
  const draw = (material: THREE.Material, target: THREE.WebGLRenderTarget | THREE.WebGLArrayRenderTarget, layer = 0) => {
    quad.material = material;
    renderer.setRenderTarget(target, layer);
    renderer.render(scene, camera);
  };
  LAYERS.forEach((_, i) => {
    const paint = pass(`#define LAYER ${i}\n${HEAD}\nlayout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oHeight; void main(){ float h; oColor = surface(vUv, h); oHeight = vec4(h); }`);
    draw(paint, raw);
    colorRT.texture.generateMipmaps = normalRT.texture.generateMipmaps = i === LAYERS.length - 1;
    draw(copy, colorRT, i);
    draw(relief, normalRT, i);
    paint.dispose();
  });
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  copy.dispose();
  relief.dispose();
  raw.dispose();
  cached = { set: { color: colorRT.texture, normal: normalRT.texture }, size };
  return cached.set;
}

/** GLSL for reading the baked layers inside another material. */
export const SURFACE_GLSL = /* glsl */ `
uniform highp sampler2DArray uSurfColor;
uniform highp sampler2DArray uSurfNormal;
vec4 surfColor(vec2 uv, float layer) { vec4 c = texture(uSurfColor, vec3(uv, layer)); return vec4(c.rgb * c.rgb, c.a); }
vec4 surfNormal(vec2 uv, float layer) { vec4 n = texture(uSurfNormal, vec3(uv, layer)); return vec4(n.xyz * 2.0 - 1.0, n.a); }
`;

export const surfaceUniforms = (s: SurfaceSet) => ({ uSurfColor: { value: s.color }, uSurfNormal: { value: s.normal } });
