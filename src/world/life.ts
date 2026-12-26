import * as THREE from 'three';
import { Rng } from '../core/rng';
import { G, GLSL_COMMON } from '../render/shared';
import type { Terrain } from '../render/terrain';
import type { LifeSpec } from './biomes';

const color = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });

/** Everything small that moves: pollen, leaves, butterflies, birds and mist. */
export class Life {
  readonly group = new THREE.Group();
  private readonly center = { value: new THREE.Vector3() };

  constructor(spec: LifeSpec, terrain: Terrain, amount: number, seed: number) {
    const rng = new Rng(seed);
    if (spec.motes) this.group.add(this.motes(Math.round(spec.motes * amount), spec.moteColor, rng));
    if (spec.leaves) this.group.add(this.flutter('leaf', spec.leaves, spec.leafColor, terrain, rng));
    if (spec.butterflies) this.group.add(this.flutter('butterfly', spec.butterflies * 2, '#f1e4c8', terrain, rng));
    if (spec.dragonflies) this.group.add(this.flutter('dragonfly', spec.dragonflies * 2, '#57a0a8', terrain, rng));
    if (spec.birds) this.group.add(this.birds(spec.birds, rng));
    if (spec.mist) this.group.add(this.mist(Math.round(spec.mist * Math.min(1, amount)), terrain, rng));
  }

  update(focus: THREE.Vector3): void {
    this.center.value.copy(focus);
  }

  private motes(count: number, tint: string, rng: Rng): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, () => rng.next()), 3));
    g.setAttribute('aRnd', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => rng.next()), 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ...G, uCenter: this.center, uTint: color(tint) },
      vertexShader: `${GLSL_COMMON}
        attribute float aRnd; uniform vec3 uCenter; varying float vA;
        void main(){
          vec3 size = vec3(34.0, 9.0, 34.0);
          vec3 p = position * size + vec3(uWind.x, 0.12, uWind.y) * uTime * (0.25 + aRnd * 0.35);
          p += vec3(sin(uTime * 0.6 + aRnd * 40.0), sin(uTime * 0.45 + aRnd * 70.0) * 0.6, cos(uTime * 0.5 + aRnd * 55.0)) * 0.5;
          p = uCenter + mod(p - uCenter, size) - size * vec3(0.5, 0.12, 0.5);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          float sun = pow(max(dot(normalize(p - cameraPosition), uSunDir), 0.0), 3.0);
          vA = (0.1 + sun * 0.9) * smoothstep(0.5, 2.0, d) * smoothstep(20.0, 8.0, d) * (0.5 + 0.5 * sin(uTime * (1.0 + aRnd * 2.0) + aRnd * 90.0));
          gl_PointSize = clamp((10.0 + 14.0 * aRnd) / max(d, 0.4) * 2.2, 1.5, 22.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: 'uniform vec3 uTint; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uTint * 1.4, smoothstep(0.5, 0.0, r) * vA * 0.6); }',
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 8;
    return p;
  }

  /** Winged or falling things: one instanced mesh, moved entirely in the shader. */
  private flutter(kind: 'leaf' | 'butterfly' | 'dragonfly', count: number, tint: string, terrain: Terrain, rng: Rng): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [], wing: number[] = [], uv: number[] = [], idx: number[] = [];
    const quad = (x0: number, x1: number, z0: number, z1: number, w: number) => {
      const b = pos.length / 3;
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { pos.push(x, 0, z); wing.push(w); uv.push((x - x0) / (x1 - x0), (z - z0) / (z1 - z0)); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    if (kind === 'leaf') quad(-0.045, 0.045, -0.07, 0.07, 0);
    else if (kind === 'butterfly') { quad(0, 0.075, -0.055, 0.05, 1); quad(0, -0.075, -0.055, 0.05, -1); quad(-0.004, 0.004, -0.045, 0.045, 0); }
    else { quad(0, 0.13, -0.035, -0.012, 1); quad(0, -0.13, -0.035, -0.012, -1); quad(0, 0.12, 0.0, 0.025, 1); quad(0, -0.12, 0.0, 0.025, -1); quad(-0.006, 0.006, -0.05, 0.14, 0); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const home: number[] = [], rnd: number[] = [], tone: number[] = [];
    const palette = kind === 'butterfly' ? ['#f3e3b8', '#e6a23c', '#7fa6d8', '#f4f0e6', '#c8562f'] : [tint];
    for (let i = 0; i < count; i++) {
      let x = 0, z = 0, h = 0;
      for (let t = 0; t < 12; t++) {
        x = rng.range(-34, 34); z = rng.range(-36, 30); h = terrain.height(x, z);
        const wet = terrain.underwater(x, z);
        if (kind === 'dragonfly' ? wet : !wet) break;
      }
      home.push(x, Math.max(h, terrain.spec.waterLevel ?? -99), z);
      rnd.push(rng.next(), rng.next());
      const c = new THREE.Color(rng.pick(palette));
      tone.push(c.r, c.g, c.b);
    }
    g.setAttribute('aHome', new THREE.InstancedBufferAttribute(new Float32Array(home), 3));
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(new Float32Array(rnd), 2));
    g.setAttribute('aTone', new THREE.InstancedBufferAttribute(new Float32Array(tone), 3));
    g.instanceCount = count;
    const motion = {
      leaf: `float t = fract(uTime * (0.03 + aRnd.x * 0.03) + aRnd.y); vec3 c = aHome + vec3(sin(uTime * 0.9 + aRnd.x * 30.0) * 0.8 + uWind.x * t * 4.0, (1.0 - t) * 8.0, cos(uTime * 0.7 + aRnd.y * 30.0) * 0.8 + uWind.y * t * 4.0);
        float a = uTime * (1.5 + aRnd.x * 2.0) + aRnd.y * 9.0; vec3 p = position; p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz; p.xy = mat2(cos(a * 0.6), sin(a * 0.6), -sin(a * 0.6), cos(a * 0.6)) * p.xy; float show = 1.0;`,
      butterfly: `float s = uTime * (0.35 + aRnd.x * 0.3) + aRnd.y * 60.0; vec3 off = vec3(sin(s) * 2.6 + sin(s * 2.3) * 0.9, 0.75 + sin(s * 3.1) * 0.3 + sin(uTime * 7.0 + aRnd.x * 9.0) * 0.05, cos(s * 0.8) * 2.6 + cos(s * 2.7) * 0.8); vec3 c = aHome + off;
        vec2 dir = normalize(vec2(cos(s) * 2.6 + cos(s * 2.3) * 2.0, -sin(s * 0.8) * 2.1 - sin(s * 2.7) * 2.1) + 0.001); float f = sin(uTime * 17.0 + aRnd.x * 40.0) * 1.15 + 0.2; vec3 p = position; p.y = abs(p.x) * sin(f); p.x *= cos(f); float show = step(aRnd.x, healthAt(aHome.xz) * 1.05 - 0.12);`,
      dragonfly: `float s = uTime * 0.5 + aRnd.y * 60.0; float hop = floor(s) + smoothstep(0.75, 1.0, fract(s)); vec3 off = vec3(sin(hop * 2.4 + aRnd.x * 9.0) * 2.2, 0.55 + sin(hop * 1.7) * 0.25 + sin(uTime * 6.0) * 0.02, cos(hop * 3.1) * 2.2); vec3 c = aHome + off;
        vec2 dir = vec2(cos(hop * 1.3 + aRnd.x * 6.0), sin(hop * 1.3 + aRnd.x * 6.0)); vec3 p = position; p.y = abs(p.x) * sin(uTime * 90.0 + aRnd.x * 9.0) * 0.25 * abs(aWing); float show = step(aRnd.x, healthAt(aHome.xz) * 1.05 - 0.12);`,
    }[kind];
    const turn = kind === 'leaf' ? 'vec3 w = c + p;' : 'vec3 w = c + vec3(p.x * dir.y + p.z * dir.x, p.y, -p.x * dir.x + p.z * dir.y) * 1.25;';
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: kind === 'dragonfly', depthWrite: kind !== 'dragonfly',
      uniforms: { ...G },
      vertexShader: `${GLSL_COMMON}\nattribute vec3 aHome; attribute vec2 aRnd; attribute vec3 aTone; attribute float aWing; varying vec3 vTone; varying vec2 vUv2; varying float vWing; varying vec3 vW;
        void main(){ ${motion} p *= show; ${turn} vW = w; vTone = aTone; vUv2 = uv; vWing = aWing; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `${GLSL_COMMON}\nvarying vec3 vTone; varying vec2 vUv2; varying float vWing; varying vec3 vW;
        void main(){ vec2 q = vUv2 - 0.5; vec3 c = vTone; float a = 1.0;
          ${kind === 'leaf' ? 'if (length(q * vec2(1.0, 0.95)) > 0.46 - abs(q.y) * 0.3) discard; c *= 0.8 + 0.4 * step(abs(q.x), 0.03);' : ''}
          ${kind === 'butterfly' ? 'if (abs(vWing) > 0.5) { float e = length(vec2(vUv2.x - 0.35, q.y * 1.1)); if (e > 0.62 - 0.25 * step(abs(q.y + 0.02), 0.035)) discard; c = mix(c, vec3(0.07, 0.05, 0.04), smoothstep(0.42, 0.55, e)); c *= 0.8 + 0.4 * wNoise(vUv2 * 9.0); } else c = vec3(0.06, 0.05, 0.04);' : ''}
          ${kind === 'dragonfly' ? 'if (abs(vWing) > 0.5) { c = vec3(0.75, 0.85, 0.85); a = 0.34; }' : ''}
          float lit = 0.5 + 0.5 * max(uSunDir.y, 0.0); vec3 eye = normalize(cameraPosition - vW); c *= lit * 0.9 + uSunColor * 0.6 * (0.4 + pow(max(dot(-eye, uSunDir), 0.0), 2.0)); gl_FragColor = vec4(applyFog(c, vW), a); }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }

  private birds(count: number, rng: Rng): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.22, 0, 0, 0.18, 0.32, 0, -0.02, 0.75, 0, 0.14, 0, 0, -0.22, 0, 0, 0.18, -0.32, 0, -0.02, -0.75, 0, 0.14, -0.07, 0, 0.38, 0.07, 0, 0.38], 3));
    g.setIndex([0, 2, 1, 2, 3, 1, 4, 5, 6, 6, 5, 7, 1, 9, 8]);
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: count * 3 }, () => rng.next())), 3));
    g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...G },
      vertexShader: `${GLSL_COMMON}\nattribute vec3 aRnd; varying vec3 vW;
        void main(){ float a = uTime * 0.055 + aRnd.x * 1.1; float R = 48.0 + aRnd.y * 26.0; vec3 c = vec3(cos(a) * R, 25.0 + aRnd.z * 13.0 + sin(uTime * 0.3 + aRnd.x * 20.0) * 2.0, sin(a) * R);
          float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + aRnd.y * 20.0)); float f = sin(uTime * 8.0 + aRnd.x * 60.0) * glide * 0.7 + 0.15; vec3 p = position; float ax = abs(p.x); p.y += ax * f + max(ax - 0.32, 0.0) * f * 0.5; 
          vec2 d = vec2(-sin(a), cos(a)); vec3 w = c + vec3(p.x * d.y - p.z * d.x, p.y, -p.x * d.x - p.z * d.y); vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `${GLSL_COMMON}\nvarying vec3 vW; void main(){ gl_FragColor = vec4(applyFog(vec3(0.045, 0.05, 0.05), vW), 1.0); }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Low sheets of mist that thin out near the camera. */
  private mist(count: number, terrain: Terrain, rng: Rng): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position);
    g.setAttribute('uv', plane.attributes.uv);
    const at: number[] = [];
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(14, 58);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      at.push(x, Math.max(terrain.height(x, z), terrain.spec.waterLevel ?? -99) + rng.range(0.6, 1.8), z, rng.next());
    }
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...G },
      vertexShader: `${GLSL_COMMON}\nattribute vec4 aAt; varying vec2 vU; varying float vR; varying vec3 vW;
        void main(){ vec3 c = aAt.xyz; c.xz += vec2(sin(uTime * 0.05 + aAt.w * 30.0), cos(uTime * 0.04 + aAt.w * 20.0)) * 4.0; vec3 right = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]); right = normalize(right);
          vec3 w = c + right * position.x * (17.0 + aAt.w * 12.0) + vec3(0.0, position.y * (3.2 + aAt.w * 2.4), 0.0); vU = uv; vR = aAt.w; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `${GLSL_COMMON}\nvarying vec2 vU; varying float vR; varying vec3 vW;
        void main(){ vec2 q = vU * 2.0 - 1.0; float body = smoothstep(1.0, 0.1, length(q)); float n = wFbm(vU * vec2(3.0, 1.6) + vec2(uTime * 0.03 + vR * 20.0, vR * 9.0)); float d = distance(vW, cameraPosition);
          float a = body * smoothstep(0.28, 0.8, n) * smoothstep(5.0, 17.0, d) * 0.3; float sun = pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 4.0); gl_FragColor = vec4(mix(uFogColor, uFogSun, sun * 0.8) * 1.06, a); }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    return mesh;
  }
}
