import * as THREE from 'three';
import type { Place } from './sculpt';

/** Numbers stored for each plant: x, y, z, scale, turn, chance, rank, tilt. */
export const STRIDE = 8;
const CELL = 8, SIDE = 14, HALF = (CELL * SIDE) / 2;

interface Layer {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  buffer: THREE.InstancedInterleavedBuffer;
  /** Every plant, ordered by square and shuffled within each square. */
  source: Float32Array;
  start: Int32Array;
  /** Reach as a share of the general plant reach. */
  reach: number;
  drawn: number;
}

/** Share of plants kept at a distance (0 at the eye, 1 at the limit). The shader uses the same curve. */
const share = (away: number) => 1.12 - 0.8 * Math.min(1, Math.max(0, (away - 0.18) / 0.82));
export const GLSL_SHARE = 'float shareAt(float away) { return 1.12 - 0.8 * clamp((away - 0.18) / 0.82, 0.0, 1.0); }';

const cellOf = (x: number, z: number) => {
  const c = (v: number) => Math.min(SIDE - 1, Math.max(0, Math.floor((v + HALF) / CELL)));
  return c(z) * SIDE + c(x);
};

/** Gives a plant shape its per-plant data. */
function instanced(shape: THREE.BufferGeometry, buffer: THREE.InstancedInterleavedBuffer): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = shape.index;
  for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
  g.setAttribute('aPlace', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  g.setAttribute('aSpin', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  return g;
}

export function pack(places: Place[], next: () => number): Float32Array {
  const data = new Float32Array(places.length * STRIDE);
  places.forEach((p, i) => data.set([p.x, p.y, p.z, p.scale, p.turn, next(), 0, p.tilt ?? 0], i * STRIDE));
  return data;
}

/** A fixed handful of plants, for objects the player examines. */
export function smallPatch(shape: THREE.BufferGeometry, material: THREE.Material, places: Place[], next: () => number): THREE.Mesh {
  const g = instanced(shape, new THREE.InstancedInterleavedBuffer(pack(places, next), STRIDE));
  g.instanceCount = places.length;
  const box = new THREE.Box3();
  for (const p of places) box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
  g.boundingSphere = box.expandByScalar(1).getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.userData.live = true;
  return mesh;
}

/**
 * Grass, flowers, ferns and reeds. The ground is split into squares, and each frame only the squares the
 * camera can see are copied into the drawing buffers. Each kind of plant costs one draw call.
 */
export class Scatter {
  readonly group = new THREE.Group();
  private readonly layers: Layer[] = [];
  private readonly floor = new Float32Array(SIDE * SIDE).fill(1e9);
  private readonly roof = new Float32Array(SIDE * SIDE).fill(-1e9);
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private readonly seen = new Int32Array(SIDE * SIDE);
  private readonly dist = new Float32Array(SIDE * SIDE);

  add(shape: THREE.BufferGeometry, material: THREE.Material, data: Float32Array, reach: number, shadow = true): void {
    const n = data.length / STRIDE;
    if (!n) return;
    const start = new Int32Array(SIDE * SIDE + 1);
    const cell = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const c = (cell[i] = cellOf(data[i * STRIDE], data[i * STRIDE + 2]));
      start[c + 1]++;
      const y = data[i * STRIDE + 1];
      if (y < this.floor[c]) this.floor[c] = y;
      if (y > this.roof[c]) this.roof[c] = y;
    }
    for (let c = 0; c < SIDE * SIDE; c++) start[c + 1] += start[c];
    const source = new Float32Array(data.length), next = start.slice();
    for (let i = 0; i < n; i++) {
      const c = cell[i], at = next[c]++;
      source.set(data.subarray(i * STRIDE, (i + 1) * STRIDE), at * STRIDE);
      // Plants thin out with distance in this order.
      source[at * STRIDE + 6] = (at - start[c]) / (start[c + 1] - start[c]);
    }
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(data.length), STRIDE);
    buffer.setUsage(THREE.DynamicDrawUsage);
    const mesh = new THREE.Mesh(instanced(shape, buffer), material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = shadow;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.layers.push({ mesh, buffer, source, start, reach, drawn: -1 });
  }

  /** `reach` is how far plants are drawn, measured from `eye`. */
  update(camera: THREE.Camera, eye: { x: number; z: number }, reach: number): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let count = 0;
    for (let c = 0; c < SIDE * SIDE; c++) {
      if (this.roof[c] < this.floor[c]) continue;
      const x = ((c % SIDE) + 0.5) * CELL - HALF, z = (Math.floor(c / SIDE) + 0.5) * CELL - HALF;
      const d = Math.max(0, Math.hypot(x - eye.x, z - eye.z) - CELL * 0.71);
      if (d > reach * 2) continue;
      this.ball.center.set(x, (this.floor[c] + this.roof[c]) / 2 + 0.5, z);
      this.ball.radius = CELL * 0.75 + (this.roof[c] - this.floor[c]) / 2 + 0.8;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      this.seen[count] = c;
      this.dist[count++] = d;
    }
    for (const l of this.layers) {
      const far = reach * l.reach;
      let key = 17;
      const amount = (i: number) => {
        const c = this.seen[i], away = this.dist[i] / far;
        // Whole steps, so small camera moves do not rebuild the buffer.
        return away >= 1 ? 0 : Math.ceil((l.start[c + 1] - l.start[c]) * Math.min(1, Math.ceil(share(away) * 8) / 8));
      };
      for (let i = 0; i < count; i++) key = (Math.imul(key, 31) + this.seen[i] * 4099 + amount(i)) | 0;
      if (key === l.drawn) continue;
      l.drawn = key;
      const out = l.buffer.array as Float32Array;
      let at = 0;
      for (let i = 0; i < count; i++) {
        const n = amount(i), from = l.start[this.seen[i]] * STRIDE;
        if (!n) continue;
        out.set(l.source.subarray(from, from + n * STRIDE), at);
        at += n * STRIDE;
      }
      l.mesh.geometry.instanceCount = at / STRIDE;
      l.mesh.visible = at > 0;
      l.buffer.clearUpdateRanges();
      l.buffer.addUpdateRange(0, at);
      l.buffer.needsUpdate = at > 0;
    }
  }
}
