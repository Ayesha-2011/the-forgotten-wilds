import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import * as THREE from 'three';

export interface Grade {
  exposure: number;
  saturation: number;
  contrast: number;
  shadows: THREE.ColorRepresentation;
  highlights: THREE.ColorRepresentation;
  vignette: number;
}

export const NEUTRAL: Grade = { exposure: 1, saturation: 1, contrast: 1.04, shadows: '#808080', highlights: '#808080', vignette: 0.32 };

/** Colour grade, vignette, fine grain and the fade used between scenes. */
export class GradeEffect extends Effect {
  constructor() {
    super(
      'Grade',
      /* glsl */ `
      uniform vec4 uTone; uniform vec3 uShadows; uniform vec3 uHighlights; uniform float uFade;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 0.7) * 43758.5453); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = pow(max(inputColor.rgb, 0.0), vec3(0.4545));
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, uTone.x);
        c += (uShadows - 0.5) * (1.0 - smoothstep(0.0, 0.65, l)) * 0.32;
        c += (uHighlights - 0.5) * smoothstep(0.35, 1.0, l) * 0.28;
        c = (c - 0.46) * uTone.y + 0.46;
        vec2 q = uv - 0.5; q.x *= mix(1.0, aspect, 0.35);
        c *= 1.0 - uTone.z * smoothstep(0.32, 0.95, length(q) * 1.25);
        c += (grain(uv * resolution) - 0.5) * 0.016;
        c = mix(vec3(0.030, 0.052, 0.044), c, uFade);
        outputColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(2.2)), 1.0);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['uTone', new THREE.Uniform(new THREE.Vector4(1, 1, 0.3, 1))],
          ['uShadows', new THREE.Uniform(new THREE.Vector3(0.5, 0.5, 0.5))],
          ['uHighlights', new THREE.Uniform(new THREE.Vector3(0.5, 0.5, 0.5))],
          ['uFade', new THREE.Uniform(1)],
        ]),
      },
    );
  }

  set fade(v: number) {
    this.uniforms.get('uFade')!.value = v;
  }
  get fade(): number {
    return this.uniforms.get('uFade')!.value;
  }

  apply(g: Grade): void {
    this.uniforms.get('uTone')!.value.set(g.saturation, g.contrast, g.vignette, 1);
    for (const [k, v] of [['uShadows', g.shadows], ['uHighlights', g.highlights]] as const) {
      const c = new THREE.Color(v).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      this.uniforms.get(k)!.value.set(c.r, c.g, c.b);
    }
  }
}

/** Light shafts: samples toward the sun and counts how much open sky is in the way. */
export class ShaftsEffect extends Effect {
  constructor(samples: number) {
    super(
      'Shafts',
      /* glsl */ `
      uniform vec3 uSunScreen; uniform vec3 uShaftColor;
      float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        if (uSunScreen.z > 0.001) {
          vec2 stepUv = (uSunScreen.xy - uv) * ${(0.92 / Math.max(1, samples)).toFixed(5)};
          vec2 p = uv + stepUv * dither(uv * resolution);
          float sum = 0.0, w = 1.0, total = 0.0;
          for (int i = 0; i < ${Math.max(1, samples)}; i++) {
            float open = step(0.99995, readDepth(clamp(p, 0.001, 0.999)));
            sum += open * w; total += w; w *= 0.965; p += stepUv;
          }
          vec2 q = uv - uSunScreen.xy; q.x *= aspect;
          float falloff = exp(-dot(q, q) * 1.5);
          c += uShaftColor * (sum / total) * falloff * uSunScreen.z * mix(1.0, 0.25, step(0.99995, depth));
        }
        outputColor = vec4(c, 1.0);
      }`,
      {
        attributes: EffectAttribute.DEPTH,
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['uSunScreen', new THREE.Uniform(new THREE.Vector3(0.5, 1.2, 0))],
          ['uShaftColor', new THREE.Uniform(new THREE.Color(1, 0.8, 0.5))],
        ]),
      },
    );
  }

  aim(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3, color: THREE.Color, strength: number): void {
    const p = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).addScaledVector(sunDir, 100);
    const facing = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld).dot(sunDir);
    p.project(camera);
    // With the sun outside the frame there is nothing to sample, so the effect fades away.
    const out = Math.max(Math.abs(p.x), Math.abs(p.y));
    const seen = 1 - Math.min(1, Math.max(0, (out - 0.9) / 0.45));
    this.uniforms.get('uSunScreen')!.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, facing > 0 ? strength * Math.min(1, facing * 2.2) * seen : 0);
    this.uniforms.get('uShaftColor')!.value.copy(color);
  }
}
