import * as THREE from 'three';
import { clamp } from '../core/noise';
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
  /** 1 when water quality follows site health, 0 when it is always clear. */
  followsHealth: number;
}

const SIZE = 128, DEPTHS = 256;

/** Water coloured by depth, with drifting bands of light, a bright shoreline and algae where it is foul. */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly depths: THREE.DataTexture;

  constructor(terrain: Terrain, spec: WaterSpec, level: number) {
    // Depth is stored in a picture, so the surface itself needs very few triangles.
    const data = new Uint8Array(DEPTHS * DEPTHS);
    for (let j = 0; j < DEPTHS; j++) for (let i = 0; i < DEPTHS; i++) data[j * DEPTHS + i] = clamp((level - terrain.height(((i + 0.5) / DEPTHS - 0.5) * SIZE, ((j + 0.5) / DEPTHS - 0.5) * SIZE) + 0.25) / 2) * 255;
    this.depths = new THREE.DataTexture(data, DEPTHS, DEPTHS, THREE.RedFormat);
    this.depths.minFilter = this.depths.magFilter = THREE.LinearFilter;
    this.depths.needsUpdate = true;

    const CELL = 4, n = SIZE / CELL, per = DEPTHS / n;
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let wet = false;
      for (let v = j * per; v < (j + 1) * per && !wet; v++) for (let u = i * per; u < (i + 1) * per; u++) if (data[v * DEPTHS + u] > 14) { wet = true; break; }
      if (!wet) continue;
      const b = pos.length / 3, x = i * CELL - SIZE / 2, z = j * CELL - SIZE / 2;
      pos.push(x, 0, z, x, 0, z + CELL, x + CELL, 0, z, x + CELL, 0, z + CELL);
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);

    const col = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: {
          ...G, uDepths: { value: this.depths }, uShallow: col(spec.shallow), uDeep: col(spec.deep), uFoulS: col(spec.foulShallow), uFoulD: col(spec.foulDeep),
          uFlow: { value: new THREE.Vector3(spec.flow[0], spec.flow[1], spec.followsHealth) },
        },
        vertexShader: `${GLSL_COMMON} uniform vec3 uFlow; varying vec3 vW; varying vec2 vHaze; varying float vFoul;
          void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vHaze = hazeAt(vW); vFoul = uFlow.z * (1.0 - healthAt(vW.xz)); gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `${GLSL_COMMON}
          uniform sampler2D uDepths; uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFoulS; uniform vec3 uFoulD; uniform vec3 uFlow;
          varying vec3 vW; varying vec2 vHaze; varying float vFoul;
          void main(){
            float d = texture2D(uDepths, vW.xz / ${SIZE.toFixed(1)} + 0.5).r * 2.0 - 0.25;
            vec2 run = uFlow.xy * uTime;
            float a = texture2D(uNoise, (vW.xz - run) * 0.06).r, b = texture2D(uNoise, (vW.zx + run.yx * 0.6) * vec2(0.11, 0.083) + 0.3).g;
            vec3 v = normalize(cameraPosition - vW);
            vec3 c = mix(mix(uShallow, uDeep, smoothstep(0.0, 1.1, d)), mix(uFoulS, uFoulD, smoothstep(0.0, 0.9, d)), vFoul);
            /* A clear sky brightens water seen at a low angle. */
            float low = pow(1.0 - max(v.y, 0.0), 3.0);
            c = mix(c, uFogColor * 1.08, low * 0.62 * (1.0 - vFoul * 0.5));
            float band = abs(a + b - 1.0);
            c += uSunColor * smoothstep(0.03, 0.012, band) * 0.16 * (1.0 - vFoul);
            /* Floating algae gathers in drifting rafts. */
            float raft = smoothstep(0.02, 0.05, a * 0.7 + b * 0.5 - 0.78 + vFoul * 0.3) * smoothstep(0.25, 0.6, vFoul);
            c = mix(c, vec3(0.23, 0.33, 0.055) * (0.85 + 0.5 * step(0.5, b)), raft);
            vec2 pl = vW.xz - uPlayer.xz; float pd = length(pl);
            float wake = step(abs(uPlayer.y - vW.y), 0.9) * smoothstep(1.7, 0.4, pd) * smoothstep(0.82, 0.96, sin(pd * 11.0 - uTime * 6.0));
            float shore = smoothstep(0.11, 0.07, d + (a - 0.5) * 0.1 + 0.02 * sin(uTime * 1.3 + a * 20.0));
            c = mix(c, vec3(0.93, 0.97, 0.94), max(shore * (0.75 - 0.5 * vFoul), wake * 0.5));
            float alpha = smoothstep(-0.03, 0.03, d) * mix(0.66 + 0.3 * smoothstep(0.0, 0.8, d), 0.95, max(vFoul, raft));
            gl_FragColor = vec4(applyHaze(c, vHaze), alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.position.y = level;
    this.mesh.renderOrder = 5;
  }

  dispose(): void {
    this.depths.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
