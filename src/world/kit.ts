import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { wild } from '../render/shared';

/** Small workshop for building objects from turned, bent and boxed parts in flat, clean colours. */
export interface MatOptions {
  emissive?: THREE.ColorRepresentation;
  glow?: number;
  map?: THREE.Texture;
  opacity?: number;
  double?: boolean;
  fog?: boolean;
}

export class Kit {
  private cache = new Map<string, THREE.MeshLambertMaterial>();

  mat(color: THREE.ColorRepresentation, o: MatOptions = {}): THREE.MeshLambertMaterial {
    const { map, ...rest } = o;
    const key = JSON.stringify([color, rest, map?.uuid]);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshLambertMaterial({
      color, map: map ?? null, emissive: o.emissive ?? '#000000', emissiveIntensity: o.glow ?? 1, side: o.double ? THREE.DoubleSide : THREE.FrontSide,
      transparent: o.opacity !== undefined, opacity: o.opacity ?? 1,
    });
    wild(m, { fog: o.fog ?? true });
    // Plain colours can be joined into one drawing later.
    m.userData.plain = !map && !o.emissive && o.opacity === undefined;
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
    return this.mesh(r > 0.02 && Math.min(w, h, d) > 0.03 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d), m, at, rot);
  }

  cyl(r0: number, r1: number, h: number, m: THREE.Material, at?: [number, number, number], rot?: [number, number, number], sides = 16): THREE.Mesh {
    return this.mesh(new THREE.CylinderGeometry(r1, r0, h, sides, 1), m, at, rot);
  }

  /** A turned shape from a list of radius and height pairs. */
  lathe(profile: [number, number][], m: THREE.Material, at?: [number, number, number], rot?: [number, number, number], sides = 22): THREE.Mesh {
    return this.mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), m, at, rot);
  }

  tube(points: [number, number, number][], r: number, m: THREE.Material, segments = 18, sides = 7): THREE.Mesh {
    return this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, r, sides), m);
  }

  ball(r: number, m: THREE.Material, at?: [number, number, number], squash = 1): THREE.Mesh {
    const b = this.mesh(new THREE.SphereGeometry(r, 18, 12), m, at);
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
  t.anisotropy = 4;
  return t;
}

/**
 * Joins every plain part under `root` into at most two drawings, with colours painted on.
 * Parts that move, glow, carry a picture or are marked `userData.live` stay as they are.
 */
export function settle(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const back = root.matrixWorld.clone().invert();
  const bins = new Map<string, { parts: THREE.BufferGeometry[]; side: THREE.Side }>();
  const done: THREE.Mesh[] = [];
  const visit = (o: THREE.Object3D) => {
    if (o.userData.live) return;
    const mesh = o as THREE.Mesh, m = mesh.material as THREE.MeshLambertMaterial;
    if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && m.userData?.plain) {
      let g = mesh.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      g = g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, mesh.matrixWorld));
      const n = g.attributes.position.count, colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) m.color.toArray(colors, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const key = `${m.side}${mesh.userData.flat ? 'f' : ''}`;
      let bin = bins.get(key);
      if (!bin) bins.set(key, (bin = { parts: [], side: m.side }));
      bin.parts.push(g);
      done.push(mesh);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  for (const mesh of done) {
    // Shapes can be shared by several parts, and disposing twice is harmless.
    mesh.geometry.dispose();
    if (mesh.children.length) mesh.geometry = new THREE.BufferGeometry();
    else mesh.removeFromParent();
  }
  for (const { parts, side } of bins.values()) {
    const joined = new THREE.Mesh(mergeGeometries(parts), wild(new THREE.MeshLambertMaterial({ vertexColors: true, side })));
    joined.castShadow = joined.receiveShadow = true;
    root.add(joined);
    parts.forEach((g) => g.dispose());
  }
}
