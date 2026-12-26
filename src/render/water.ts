import * as THREE from 'three';
import { G, GLSL_COMMON } from './shared';
import type { Terrain } from './terrain';

export interface WaterSpec {
  /** Colours for clear and for polluted water. */
  shallow: THREE.ColorRepresentation;
  deep: THREE.ColorRepresentation;
  foulShallow: THREE.ColorRepresentation;
  foulDeep: THREE.ColorRepresentation;
  /** Flow direction and speed. */
  flow: [number, number];
  ripple: number;
  /** 1 when water quality follows site health, 0 when it is always clear. */
  followsHealth: number;
}

export const REFLECTION_LAYER = 3;

/** Water with depth colour, moving ripples and an optional mirrored view of the scene. */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly target: THREE.WebGLRenderTarget | null = null;
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly matrix = new THREE.Matrix4();
  private frame = 0;

  constructor(terrain: Terrain, spec: WaterSpec, readonly level: number, reflect: number) {
    const size = 150;
    const seg = 150;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const depth = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) depth[i] = level - terrain.height(p.getX(i), p.getZ(i));
    g.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    // Drop triangles that are entirely under the ground.
    const src = g.index!.array;
    const idx: number[] = [];
    for (let i = 0; i < src.length; i += 3) if (Math.max(depth[src[i]], depth[src[i + 1]], depth[src[i + 2]]) > -0.12) idx.push(src[i], src[i + 1], src[i + 2]);
    g.setIndex(idx);

    if (reflect > 0) {
      this.target = new THREE.WebGLRenderTarget(reflect, Math.round(reflect * 0.6), { type: THREE.HalfFloatType });
    }
    const col = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: {
          ...G,
          uMirror: { value: this.target?.texture ?? null }, uMirrorMatrix: { value: this.matrix }, uHasMirror: { value: this.target ? 1 : 0 },
          uShallow: col(spec.shallow), uDeep: col(spec.deep), uFoulS: col(spec.foulShallow), uFoulD: col(spec.foulDeep),
          uFlow: { value: new THREE.Vector4(spec.flow[0], spec.flow[1], spec.ripple, spec.followsHealth) },
        },
        vertexShader: /* glsl */ `
          attribute float aDepth; varying float vDepth; varying vec3 vW; varying vec4 vMir; uniform mat4 uMirrorMatrix;
          void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vDepth = aDepth; vMir = uMirrorMatrix * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          ${GLSL_COMMON}
          uniform sampler2D uMirror; uniform float uHasMirror; uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFoulS; uniform vec3 uFoulD; uniform vec4 uFlow;
          varying float vDepth; varying vec3 vW; varying vec4 vMir;
          float wave(vec2 p) { return wFbm(p * 0.9 - uFlow.xy * uTime) * 0.6 + wFbm(p * 2.6 - uFlow.xy * uTime * 1.6 + 4.0) * 0.4; }
          void main(){
            if (vDepth < -0.02) discard;
            float away = length(cameraPosition - vW);
            float e = 0.09 + away * 0.004;
            vec2 p = vW.xz;
            float h0 = wave(p), hx = wave(p + vec2(e, 0.0)), hz = wave(p + vec2(0.0, e));
            float rings = 0.0;
            vec2 pl = p - uPlayer.xz; float pd = length(pl);
            if (abs(uPlayer.y - vW.y) < 0.9) rings = sin(pd * 9.0 - uTime * 7.0) * exp(-pd * 1.6) * 0.12;
            vec3 n = normalize(vec3((h0 - hx) / e * uFlow.z + rings * pl.x / max(pd, 0.1), 1.0, (h0 - hz) / e * uFlow.z + rings * pl.y / max(pd, 0.1)));
            vec3 v = normalize(cameraPosition - vW);
            float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
            float foul = uFlow.w * (1.0 - healthAt(p));
            float d = max(vDepth, 0.0);
            vec3 body = mix(mix(uShallow, uDeep, 1.0 - exp(-d * 1.3)), mix(uFoulS, uFoulD, 1.0 - exp(-d * 1.8)), foul);
            float sunUp = 0.45 + 0.55 * max(uSunDir.y, 0.0);
            body *= sunUp * 1.15;
            /* Floating algae gathers in drifting rafts. */
            float raft = smoothstep(0.52, 0.66, wFbm(p * 0.45 + uFlow.xy * uTime * 0.08) + (wNoise(p * 5.0) - 0.5) * 0.16 - 0.18 + foul * 0.22) * smoothstep(0.25, 0.75, foul);
            vec3 refl = mix(uFogColor, vec3(0.62, 0.72, 0.78), clamp(reflect(-v, n).y, 0.0, 1.0));
            if (uHasMirror > 0.5) { vec2 m = vMir.xy / vMir.w + n.xz * 0.055; refl = texture2D(uMirror, clamp(m, 0.002, 0.998)).rgb; }
            vec3 c = mix(body, refl, clamp(fres * (1.0 - raft * 0.92) * mix(1.0, 0.72, foul), 0.0, 1.0));
            float glint = pow(max(dot(reflect(-uSunDir, n), v), 0.0), 260.0);
            c += uSunColor * glint * 3.2 * (1.0 - raft);
            vec3 algae = mix(vec3(0.15, 0.19, 0.045), vec3(0.32, 0.36, 0.1), wNoise(p * 9.0)) * (0.55 + 0.7 * sunUp);
            c = mix(c, algae, raft * 0.94);
            float shore = smoothstep(0.16, 0.0, d + (wNoise(p * 6.0 + uTime * 0.25) - 0.5) * 0.12);
            c = mix(c, vec3(0.78, 0.8, 0.72) * sunUp, shore * 0.22 * (1.0 - foul));
            float alpha = clamp(smoothstep(-0.02, 0.1, d) * mix(0.55 + d * 0.65 + fres * 0.4, 0.92, max(foul, raft)), 0.0, 0.985);
            c = applyFog(c, vW);
            gl_FragColor = vec4(c, alpha);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.position.y = level;
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }

  /** Draws the mirrored scene. Objects on REFLECTION_LAYER only, every other frame. */
  renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.target || this.frame++ % 2) return;
    const m = this.mirror;
    const y = this.level;
    m.copy(camera, false);
    camera.updateMatrixWorld();
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).add(eye);
    eye.y = 2 * y - eye.y;
    look.y = 2 * y - look.y;
    m.position.copy(eye);
    m.up.set(0, 1, 0);
    m.lookAt(look);
    // Flip vertically so left stays left in the mirror image.
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    clipAt(m, y + 0.02);
    m.layers.set(REFLECTION_LAYER);
    const old = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.needsUpdate;
    this.mesh.visible = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(old);
    renderer.shadowMap.needsUpdate = shadows;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.target?.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Oblique near plane: hides everything below the water line in the mirror. */
function clipAt(camera: THREE.PerspectiveCamera, y: number): void {
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y).applyMatrix4(camera.matrixWorldInverse);
  const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const e = camera.projectionMatrix.elements;
  const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  c.multiplyScalar(2 / c.dot(q));
  e[2] = c.x;
  e[6] = c.y;
  e[10] = c.z + 1;
  e[14] = c.w;
}
