import * as THREE from 'three';
import { lerp, smoothstep } from '../core/noise';
import type { CinematicBeat } from '../data/story';
import type { World } from '../world/world';

type P = [number, number, number];
interface Shot {
  /** Camera and target at the start and end. Heights are above the ground. */
  eye: [P, P];
  look: [P, P];
  fov: number;
  health: [number, number];
}

const SHOTS: Record<CinematicBeat['shot'], Shot> = {
  canopy: { eye: [[-3, 11, 44], [-3.4, 2.6, 34]], look: [[-5, 7, 20], [-6, 1.8, 18]], fov: 50, health: [1, 1] },
  stream: { eye: [[-17.5, 1.3, 25], [-18.5, 0.95, 17]], look: [[-23, 0.2, 14], [-24, 0.5, 4]], fov: 46, health: [1, 1] },
  bare: { eye: [[-4, 2.4, -1], [-1.4, 1.8, -4.5]], look: [[7, 0.8, -15], [8, 0.7, -16]], fov: 48, health: [1, 0.1] },
  leaf: { eye: [[2.9, 1.7, -8.7], [2.55, 1.75, -9.2]], look: [[2, 1.65, -11], [2, 1.7, -11]], fov: 34, health: [0.1, 0.1] },
  station: { eye: [[-3.6, 1.25, 19.6], [-4.7, 1.7, 18.4]], look: [[-7, 1.8, 15], [-7, 1.7, 15]], fov: 38, health: [0.1, 0.1] },
  track: { eye: [[17.5, 1.6, -4], [15.8, 2.7, -4.6]], look: [[8, 0.2, -16], [8, 0.4, -16]], fov: 50, health: [0.1, 0.1] },
};

const v = new THREE.Vector3();
/** Places the camera for one moment of a shot. */
export function frameShot(world: World, name: CinematicBeat['shot'], t: number): void {
  const s = SHOTS[name];
  const e = t * 0.6 + smoothstep(0, 1, t) * 0.4;
  const at = (a: P, b: P) => {
    const x = lerp(a[0], b[0], e), z = lerp(a[2], b[2], e);
    return v.set(x, Math.max(world.terrain.height(x, z), world.terrain.spec.waterLevel ?? -99) + lerp(a[1], b[1], e), z);
  };
  const c = world.camera;
  c.position.copy(at(...s.eye));
  c.lookAt(at(...s.look));
  if (c.fov !== s.fov) {
    c.fov = s.fov;
    c.updateProjectionMatrix();
  }
  world.focus.copy(at(...s.look));
  world.health = lerp(s.health[0], s.health[1], smoothstep(0.1, 0.8, t));
}
