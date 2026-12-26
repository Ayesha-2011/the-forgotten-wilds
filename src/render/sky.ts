import * as THREE from 'three';
import { G, GLSL_COMMON } from './shared';

export interface SkySpec {
  zenith: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  sun: THREE.ColorRepresentation;
  sunIntensity: number;
  /** Compass direction and height of the sun in degrees. */
  azimuth: number;
  elevation: number;
  skyLight: THREE.ColorRepresentation;
  bounceLight: THREE.ColorRepresentation;
  ambient: number;
  fog: THREE.ColorRepresentation;
  fogSun: THREE.ColorRepresentation;
  fogDensity: number;
  fogBase: number;
  fogFalloff: number;
  /** 0..1 cloud cover. */
  clouds: number;
  ridge: THREE.ColorRepresentation;
}

/** Half the width of the ground that receives tree shadows. */
const REACH = 54;

/** Sky, distant hills, sun and sky light. The sky is painted once into a picture and then only looked up. */
export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private readonly dome: THREE.Mesh;
  private readonly offset = new THREE.Vector3();
  private readonly picture: THREE.WebGLRenderTarget;

  constructor(readonly spec: SkySpec, renderer: THREE.WebGLRenderer, shadowWidth: number) {
    const az = THREE.MathUtils.degToRad(spec.azimuth);
    const el = THREE.MathUtils.degToRad(spec.elevation);
    this.offset.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.apply();
    this.picture = paint(renderer, spec, shadowWidth > 1024 ? 2048 : 1024);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, uniforms: { uSky: { value: this.picture.texture } },
        // Drawn last and at the far plane, so only sky that can be seen costs anything.
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
        fragmentShader: `uniform sampler2D uSky; varying vec2 vU; void main(){ vec3 c = texture2D(uSky, vU).rgb; gl_FragColor = vec4(c * c * 2.0, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 4;

    // One shadow picture covers the whole walk, so it never has to be drawn again.
    this.sun = new THREE.DirectionalLight(spec.sun, spec.sunIntensity);
    this.sun.position.copy(this.offset).multiplyScalar(130);
    this.sun.castShadow = shadowWidth > 0;
    const s = this.sun.shadow;
    const rise = REACH * Math.sin(el), top = rise + 15 * Math.cos(el), bottom = -rise - 2;
    s.camera.left = -REACH;
    s.camera.right = REACH;
    s.camera.top = top;
    s.camera.bottom = bottom;
    s.camera.near = 40;
    s.camera.far = 220;
    s.mapSize.set(shadowWidth || 64, Math.round(((shadowWidth || 64) * (top - bottom)) / (REACH * 2)));
    s.bias = -0.0012;
    s.normalBias = 0.05;
    this.group.add(this.dome, this.sun, this.sun.target, new THREE.HemisphereLight(spec.skyLight, spec.bounceLight, spec.ambient));
  }

  /** Hands this sky's light and haze to every material. */
  apply(): void {
    const { spec } = this;
    G.uSunDir.value.copy(this.offset);
    G.uSunColor.value.set(spec.sun).multiplyScalar(spec.sunIntensity * 0.32);
    G.uFogColor.value.set(spec.fog);
    G.uFogSun.value.set(spec.fogSun);
    G.uFog.value.set(spec.fogDensity, spec.fogBase, spec.fogFalloff, 0.94);
  }

  dispose(): void {
    this.picture.dispose();
    this.sun.shadow.dispose();
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
  }
}

/** Paints gradient, sun, rounded clouds and three rows of hills. */
function paint(renderer: THREE.WebGLRenderer, spec: SkySpec, width: number): THREE.WebGLRenderTarget {
  const col = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
  const target = new THREE.WebGLRenderTarget(width, width / 2, { depthBuffer: false });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    uniforms: { ...G, uZenith: col(spec.zenith), uHorizon: col(spec.horizon), uRidge: col(spec.ridge), uClouds: { value: spec.clouds } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `${GLSL_COMMON}
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uRidge; uniform float uClouds; varying vec2 vU;
      float h1(float n) { return fract(sin(n * 91.7) * 4375.5); }
      float hills(float a, float f, float seed) { return 0.5 + 0.27 * sin(a * f + seed) + 0.16 * sin(a * f * 2.0 + seed * 2.7) + 0.09 * sin(a * f * 5.0 + seed * 1.3); }
      void main(){
        /* The same angles the sphere's own texture coordinates use. */
        float phi = vU.x * 6.2831853, th = (1.0 - vU.y) * 3.14159265;
        vec3 d = vec3(-cos(phi) * sin(th), cos(th), sin(phi) * sin(th));
        float up = d.y, sun = max(dot(d, uSunDir), 0.0);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(up * 1.3, 0.0, 1.0), 0.6));
        c = mix(c, uFogSun, pow(sun, 5.0) * 0.5);
        c = mix(c, vec3(1.35, 1.28, 1.05), smoothstep(0.9975, 0.9982, sun));
        /* Clouds: rows of overlapping puffs with flat undersides. */
        for (int i = 0; i < 26; i++) {
          float fi = float(i);
          if (h1(fi + 3.1) > uClouds * 1.5) continue;
          float ca = h1(fi) * 6.2831853, ch = 0.17 + 0.42 * h1(fi + 40.0), size = 0.07 + 0.09 * h1(fi + 80.0);
          float dx = (mod(phi - ca + 3.14159265, 6.2831853) - 3.14159265) * sqrt(1.0 - ch * ch), dy = asin(clamp(up, -1.0, 1.0)) - asin(ch);
          float body = 0.0, lit = 0.0;
          for (int k = 0; k < 6; k++) {
            float fk = float(k), r = size * (0.35 + 0.42 * h1(fi * 7.0 + fk)) * (1.0 - abs(fk - 2.5) * 0.16);
            vec2 q = vec2(dx - (fk - 2.5) * size * 0.62, dy - r * 0.45);
            float m = smoothstep(r, r * 0.93, length(q)) * smoothstep(-0.004, 0.004, dy);
            body = max(body, m); lit = max(lit, m * smoothstep(-0.2, 0.9, q.y / r));
          }
          c = mix(c, mix(mix(uHorizon, uZenith, 0.22), vec3(1.0, 0.99, 0.95), 0.45 + 0.55 * lit), body * 0.92);
        }
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float h = 0.115 - fi * 0.034 + (hills(phi, 3.0 + fi * 2.0, 1.0 + fi * 2.2) - 0.5) * (0.13 - fi * 0.03);
          vec3 rc = mix(uRidge, uFogColor, 0.7 - fi * 0.2);
          c = mix(c, mix(rc, uFogColor, smoothstep(h, -0.03, up) * 0.7), smoothstep(h + 0.002, h - 0.002, up));
        }
        c = mix(c, mix(uFogColor, uFogSun, sun * sun * sun * 0.6), smoothstep(0.03, -0.03, up));
        gl_FragColor = vec4(sqrt(clamp(c * 0.5, 0.0, 1.0)), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(before);
  quad.geometry.dispose();
  material.dispose();
  return target;
}
