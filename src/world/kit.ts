import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { wild } from '../render/shared';

/** Small workshop for building objects from turned, bent and boxed parts. */
export type Finish = 'plain' | 'plaster' | 'wood' | 'paint' | 'metal' | 'soil' | 'cloth' | 'stone';

export interface MatOptions {
  rough?: number;
  metal?: number;
  finish?: Finish;
  emissive?: THREE.ColorRepresentation;
  glow?: number;
  map?: THREE.Texture;
  opacity?: number;
  double?: boolean;
  fog?: boolean;
}

const DETAIL: Record<Finish, string> = {
  plain: '',
  plaster: `float p1 = wFbm(vObj.xy * 1.6 + vObj.zx * 1.3); float p2 = wFbm(vObj.xy * 9.0 + vObj.zz * 7.0); float p3 = wNoise(vObj.xy * 90.0 + vObj.zz * 70.0); diffuseColor.rgb *= 0.84 + 0.22 * p1 + 0.08 * p2 + 0.05 * p3;`,
  wood: `float g1 = wNoise(vec2(vObj.x * 9.0 + vObj.z * 9.0, vObj.y * 1.1) * vec2(4.0, 1.0)); float g2 = wNoise(vec2((vObj.x + vObj.z) * 120.0, vObj.y * 5.0)); float g3 = wNoise(vec2((vObj.x - vObj.z) * 30.0, vObj.y * 0.8)); diffuseColor.rgb *= 0.62 + 0.38 * g1 + 0.2 * g2; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.52, 0.5), smoothstep(0.7, 0.86, g3));`,
  paint: `float w1 = wFbm(vObj.xy * 7.0 + vObj.zx * 5.0); diffuseColor.rgb *= 0.88 + 0.2 * w1; float chip = smoothstep(0.74, 0.8, wFbm(vObj.xy * 22.0 + vObj.zz * 17.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.16, 0.12), chip * 0.6);`,
  metal: `float m1 = wNoise(vObj.xy * vec2(60.0, 4.0) + vObj.zz * 40.0); diffuseColor.rgb *= 0.86 + 0.22 * m1;`,
  soil: `float s1 = wFbm(vObj.xy * 14.0 + vObj.zx * 11.0); float s2 = wNoise(vObj.xz * 80.0 + vObj.y * 60.0); diffuseColor.rgb *= 0.55 + 0.6 * s1 + 0.3 * s2;`,
  cloth: `float c1 = wNoise(vObj.xy * 260.0) * 0.5 + wNoise(vObj.zy * 260.0) * 0.5; diffuseColor.rgb *= 0.82 + 0.3 * c1;`,
  stone: `float r1 = wFbm(vObj.xy * 5.0 + vObj.zx * 4.0); float r2 = wNoise(vObj.xz * 60.0 + vObj.y * 50.0); diffuseColor.rgb *= 0.68 + 0.42 * r1 + 0.2 * r2;`,
};

export class Kit {
  private cache = new Map<string, THREE.MeshStandardMaterial>();

  mat(color: THREE.ColorRepresentation, o: MatOptions = {}): THREE.MeshStandardMaterial {
    const { map, ...rest } = o;
    const key = JSON.stringify([color, rest, map?.uuid]);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0, map: map ?? null,
      emissive: o.emissive ?? '#000000', emissiveIntensity: o.glow ?? 1, side: o.double ? THREE.DoubleSide : THREE.FrontSide,
      transparent: o.opacity !== undefined, opacity: o.opacity ?? 1,
    });
    wild(m, { vertexHead: 'varying vec3 vObj;', vertex: 'vObj = position;', fragmentHead: 'varying vec3 vObj;', color: DETAIL[o.finish ?? 'plain'], fog: o.fog ?? true });
    this.cache.set(key, m);
    return m;
  }

  mesh(g: THREE.BufferGeometry, m: THREE.Material, at: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...at);
    mesh.rotation.set(...rot);
    return mesh;
  }

  box(w: number, h: number, d: number, m: THREE.Material, at?: [number, number, number], rot?: [number, number, number], r = 0.012): THREE.Mesh {
    return this.mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m, at, rot);
  }

  cyl(r0: number, r1: number, h: number, m: THREE.Material, at?: [number, number, number], rot?: [number, number, number], sides = 24): THREE.Mesh {
    return this.mesh(new THREE.CylinderGeometry(r1, r0, h, sides, 1), m, at, rot);
  }

  /** A turned shape from a list of radius and height pairs. */
  lathe(profile: [number, number][], m: THREE.Material, at?: [number, number, number], rot?: [number, number, number], sides = 32): THREE.Mesh {
    return this.mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), m, at, rot);
  }

  tube(points: [number, number, number][], r: number, m: THREE.Material, segments = 40, sides = 8): THREE.Mesh {
    return this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, r, sides), m);
  }

  ball(r: number, m: THREE.Material, at?: [number, number, number], squash = 1): THREE.Mesh {
    const b = this.mesh(new THREE.SphereGeometry(r, 28, 20), m, at);
    b.scale.y = squash;
    return b;
  }

  group(...parts: THREE.Object3D[]): THREE.Group {
    const g = new THREE.Group();
    if (parts.length) g.add(...parts);
    return g;
  }
}

/** Draws printed matter such as notices and labels. */
export function printed(width: number, height: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!, width, height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
