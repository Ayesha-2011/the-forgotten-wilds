import * as THREE from 'three';
import { G, GLSL_COMMON } from './shared';

export interface SkySpec {
  zenith: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  ground: THREE.ColorRepresentation;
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
  clouds: number;
  ridge: THREE.ColorRepresentation;
}

/** Sky dome, distant ridges, sun and sky light. */
export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private readonly dome: THREE.Mesh;
  private readonly offset = new THREE.Vector3();
  private readonly texel: number;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  constructor(readonly spec: SkySpec, shadowSize: number, shadowReach = 34) {
    const az = THREE.MathUtils.degToRad(spec.azimuth);
    const el = THREE.MathUtils.degToRad(spec.elevation);
    this.offset.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.apply();

    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 32), domeMaterial(spec));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    this.sun = new THREE.DirectionalLight(spec.sun, spec.sunIntensity);
    this.sun.castShadow = shadowSize > 0;
    const s = this.sun.shadow;
    s.mapSize.set(shadowSize || 512, shadowSize || 512);
    s.camera.left = s.camera.bottom = -shadowReach;
    s.camera.right = s.camera.top = shadowReach;
    s.camera.near = 1;
    s.camera.far = 170;
    s.bias = -0.0006;
    s.normalBias = 0.045;
    s.radius = 2.4;
    this.texel = (shadowReach * 2) / (shadowSize || 512);
    this.hemi = new THREE.HemisphereLight(spec.skyLight, spec.bounceLight, spec.ambient);
    this.group.add(this.sun, this.sun.target, this.hemi);
  }

  /** Hands this sky's light and haze to every material. */
  apply(): void {
    const { spec } = this;
    G.uSunDir.value.copy(this.offset);
    G.uSunColor.value.set(spec.sun).multiplyScalar(spec.sunIntensity * 0.32);
    G.uFogColor.value.set(spec.fog);
    G.uFogSun.value.set(spec.fogSun);
    G.uFog.value.set(spec.fogDensity, spec.fogBase, spec.fogFalloff, 0.97);
  }

  /** Reflections and soft light for shiny materials come from the sky itself. */
  environment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(this.dome.geometry, domeMaterial(this.spec, true)));
    this.envTarget = pmrem.fromScene(scene, 0.02, 1, 900);
    pmrem.dispose();
    return this.envTarget.texture;
  }

  /** Keeps the dome and the shadow window centred on the action, without shimmer. */
  follow(focus: THREE.Vector3, camera: THREE.Vector3): void {
    this.dome.position.copy(camera);
    const snap = this.texel * 4;
    const t = this.sun.target.position;
    t.set(Math.round(focus.x / snap) * snap, Math.round(focus.y / snap) * snap, Math.round(focus.z / snap) * snap);
    this.sun.position.copy(t).addScaledVector(this.offset, 80);
  }

  dispose(): void {
    this.envTarget?.dispose();
    this.sun.shadow.map?.dispose();
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
  }
}

function domeMaterial(spec: SkySpec, plain = false): THREE.ShaderMaterial {
  const col = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { ...G, uZenith: col(spec.zenith), uHorizon: col(spec.horizon), uGroundC: col(spec.ground), uRidge: col(spec.ridge), uClouds: { value: spec.clouds }, uSunTint: col(spec.sun) },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGroundC; uniform vec3 uRidge; uniform float uClouds; uniform vec3 uSunTint;
      varying vec3 vDir;
      float ridge(float a, float f, float seed) { return wNoise(vec2(a * f + seed, seed)) * 0.6 + wNoise(vec2(a * f * 2.7 + seed, 3.1)) * 0.28 + wNoise(vec2(a * f * 7.0, seed)) * 0.12; }
      void main() {
        vec3 d = normalize(vDir);
        float up = d.y;
        float sun = max(dot(d, uSunDir), 0.0);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(up * 1.25, 0.0, 1.0), 0.55));
        c += uFogSun * pow(sun, 6.0) * 0.42 * (1.0 - up * 0.5);
        c += uSunTint * (pow(sun, 220.0) * 1.6 + pow(sun, 2600.0) * 7.0);
        if (up > 0.0) {
          vec2 p = d.xz / (up + 0.16);
          vec2 drift = uWind.xy * uTime * 0.006;
          float n = wFbm(p * 1.1 + drift) * 0.65 + wFbm(p * 3.1 + drift * 1.7) * 0.35;
          float cover = smoothstep(1.0 - uClouds, 1.0 - uClouds + 0.34, n) * smoothstep(0.0, 0.2, up);
          float lit = clamp(0.5 + (n - wFbm(p * 1.1 + drift + uSunDir.xz * 0.16)) * 2.6, 0.0, 1.0);
          vec3 cloud = mix(uHorizon * 0.9, vec3(1.0, 0.975, 0.93) * 1.25 + uFogSun * pow(sun, 3.0) * 0.5, lit);
          c = mix(c, cloud, cover * 0.86);
        }
        ${plain ? '' : /* glsl */ `
        float a = atan(d.x, d.z);
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float h = 0.105 - fi * 0.028 + (ridge(a, 2.4 + fi * 1.9, 11.0 + fi * 7.0) - 0.42) * (0.15 - fi * 0.028);
          float m = smoothstep(h + 0.003, h - 0.003, up);
          vec3 rc = mix(uRidge, uFogColor, 0.8 - fi * 0.16) + uFogSun * pow(sun, 5.0) * 0.22;
          c = mix(c, mix(rc, uFogColor, smoothstep(h, -0.02, up) * 0.75), m);
        }`}
        c = mix(c, mix(uFogColor, uFogSun, pow(sun, 5.0) * 0.6), smoothstep(0.075, -0.02, up) * 0.92);
        c = mix(c, uGroundC, smoothstep(-0.05, -0.35, up) * ${plain ? '1.0' : '0.6'});
        gl_FragColor = vec4(c * 1.45, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
