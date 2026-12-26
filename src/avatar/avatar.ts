import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/noise';
import { wild } from '../render/shared';
import type { AvatarConfig } from '../config/player';
import type { Layer } from './body';
import { ACCENT, HAIR, OUTFIT, SKIN } from './palette';
import { BONES, joint, PARENT, type BoneName } from './rig';
import type { AvatarReply, AvatarRequest, MeshData } from './worker';

/** Meshing runs in a worker so the game never stutters while a character is built. */
let worker: Worker | null = null;
let ticket = 0;
const waiting = new Map<number, (parts: MeshData[]) => void>();
function buildMeshes(config: AvatarConfig, step: number): Promise<MeshData[]> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<AvatarReply>) => {
      waiting.get(e.data.id)?.(e.data.parts);
      waiting.delete(e.data.id);
    };
  }
  const id = ++ticket;
  return new Promise((done) => {
    waiting.set(id, done);
    worker!.postMessage({ id, config, step } satisfies AvatarRequest);
  });
}

export interface AvatarMotion {
  /** Metres per second over the ground. */
  speed: number;
  /** Radians per second. */
  turn: number;
  /** 0 standing, 1 kneeling to examine something. */
  crouch: number;
  /** Ground height below each foot relative to the body, for uneven ground. */
  ground?: (x: number, z: number) => number;
  /** Where to look, in model space, or null. */
  look?: THREE.Vector3 | null;
}

const materialFor = (layer: Layer, cfg: AvatarConfig): THREE.MeshStandardMaterial => {
  const outfit = new THREE.Color(OUTFIT[cfg.outfitColor]);
  const color: Record<Layer, THREE.ColorRepresentation> = {
    skin: SKIN[cfg.skin], coat: outfit, shirt: '#cfc3a4', trousers: outfit.clone().lerp(new THREE.Color('#5a4c3a'), 0.78), boots: '#5a4230', sole: '#211e1b', hair: HAIR[cfg.hairColor],
    pack: outfit.clone().lerp(new THREE.Color('#6b5638'), 0.6), accent: ACCENT[cfg.accentColor], leather: '#4e3826', metal: '#b9a879', eye: '#ffffff', hat: outfit.clone().lerp(new THREE.Color('#8a7750'), 0.62),
  };
  const weave = 'float weave = sin(vObj.x * 1500.0 + vObj.y * 900.0) * sin(vObj.y * 1500.0 - vObj.z * 900.0); float worn = wFbm(vObj.xy * 16.0 + vObj.zy * 9.0); diffuseColor.rgb *= 0.86 + 0.07 * weave + 0.24 * worn;';
  const detail: Record<Layer, string> = {
    skin: 'diffuseColor.rgb *= 0.95 + 0.09 * wNoise(vObj.xy * 160.0 + vObj.zz * 120.0);',
    coat: weave, shirt: weave, trousers: weave, accent: `${weave} diffuseColor.rgb *= 0.9 + 0.2 * wNoise(vObj.xy * 90.0 + vObj.z * 70.0);`, pack: weave,
    boots: 'diffuseColor.rgb *= 0.7 + 0.5 * wFbm(vObj.xz * 40.0 + vObj.y * 30.0);', sole: '', leather: 'diffuseColor.rgb *= 0.8 + 0.4 * wFbm(vObj.xy * 60.0 + vObj.z * 30.0);', metal: '',
    hair: 'float ang = atan(vObj.x, vObj.z + 0.03); float st = wNoise(vec2(ang * 60.0, vObj.y * 9.0)) * 0.6 + wNoise(vec2(ang * 170.0, vObj.y * 16.0)) * 0.4; diffuseColor.rgb *= 0.62 + 0.85 * st;',
    eye: 'vec2 ep = vec2(abs(vObj.x) - 0.0345, vObj.y - 1.6395); float er = length(ep); vec3 iris = mix(vec3(0.2, 0.105, 0.045), vec3(0.09, 0.045, 0.02), smoothstep(0.004, 0.0078, er)); iris *= 0.8 + 0.5 * wNoise(vec2(atan(ep.y, ep.x) * 9.0, er * 500.0)); diffuseColor.rgb = mix(iris, vec3(0.86, 0.84, 0.8), smoothstep(0.0076, 0.0086, er)); diffuseColor.rgb = mix(vec3(0.01), diffuseColor.rgb, smoothstep(0.0031, 0.0038, er)); diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.011, 0.002, vObj.y - 1.6395)); diffuseColor.rgb += vec3(0.9) * smoothstep(0.0021, 0.0014, length(ep - vec2(-0.003, 0.0034)));',
    hat: weave,
  };
  const rough: Record<Layer, number> = { skin: 0.55, coat: 0.88, shirt: 0.9, trousers: 0.92, boots: 0.6, sole: 0.85, hair: 0.5, pack: 0.85, accent: 0.9, leather: 0.55, metal: 0.35, eye: 0.12, hat: 0.93 };
  const m = new THREE.MeshStandardMaterial({ color: color[layer], roughness: rough[layer], metalness: layer === 'metal' ? 0.85 : 0, vertexColors: layer === 'skin' });
  m.envMapIntensity = 0.55;
  return wild(m, {
    vertexHead: 'varying vec3 vObj;', vertex: 'vObj = position;', fragmentHead: 'varying vec3 vObj;', color: detail[layer],
    // A soft rim keeps the figure readable against dark woodland.
    light: `vec3 eyeV = normalize(cameraPosition - vWild); vec3 nW = inverseTransformDirection(normal, viewMatrix); float rimA = pow(1.0 - max(dot(nW, eyeV), 0.0), 3.0); outgoingLight += diffuseColor.rgb * rimA * (uSunColor * 0.42 + 0.14);${layer === 'skin' ? ' outgoingLight += diffuseColor.rgb * vec3(0.16, 0.05, 0.03) * max(0.0, 0.6 - abs(dot(nW, uSunDir))) * uSunColor;' : ''}`,
  });
};

/** The investigator: a skinned figure that walks, turns, kneels and looks around. */
export class Avatar {
  readonly group = new THREE.Group();
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  private readonly rest = {} as Record<BoneName, THREE.Vector3>;
  private meshes: THREE.SkinnedMesh[] = [];
  private latest = 0;
  private gone = false;
  readonly ready: Promise<void>;
  private readonly skeleton: THREE.Skeleton;
  private phase = 0;
  private gait = 0;
  private run = 0;
  private clock = 0;
  private lean = 0;
  private readonly aim = new THREE.Vector2();
  /** Fires when a foot lands, for sound. */
  onStep: ((side: 0 | 1, speed: number) => void) | null = null;

  constructor(config: AvatarConfig, private readonly step = 0.0098) {
    for (const name of BONES) {
      const b = new THREE.Bone();
      b.name = name;
      this.bones[name] = b;
      const parent = PARENT[name];
      this.rest[name] = parent ? joint(name).sub(joint(parent)) : joint(name);
      b.position.copy(this.rest[name]);
      if (parent) this.bones[parent].add(b);
    }
    this.group.add(this.bones.hips);
    this.group.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(BONES.map((n) => this.bones[n]));
    this.ready = this.setConfig(config);
  }

  /** Swaps in the new look once its surfaces are ready. Later calls win. */
  async setConfig(config: AvatarConfig): Promise<void> {
    const turn = ++this.latest;
    const parts = await buildMeshes(config, this.step);
    if (turn !== this.latest || this.gone) return;
    this.clear();
    this.meshes = parts.map((part) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(part.skinIndex, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(part.skinWeight, 4));
      if (part.color) g.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
      g.setIndex(new THREE.BufferAttribute(part.index, 1));
      const mesh = new THREE.SkinnedMesh(g, materialFor(part.layer, config));
      mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.layers.mask = this.group.layers.mask;
      this.group.add(mesh);
      return mesh;
    });
  }

  private clear(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.removeFromParent();
    }
    this.meshes = [];
  }

  update(dt: number, m: AvatarMotion): void {
    const b = this.bones;
    this.clock += dt;
    const t = this.clock;
    const moving = m.speed > 0.15 ? 1 : 0;
    this.gait = damp(this.gait, moving, 9, dt);
    this.run = damp(this.run, smoothstep(2.4, 4.6, m.speed), 6, dt);
    this.lean = damp(this.lean, clamp(m.turn * 0.07, -0.16, 0.16) * this.gait, 6, dt);
    const g = this.gait * (1 - m.crouch);
    const stride = lerp(0.74, 1.24, this.run) * lerp(0.55, 1, smoothstep(0, 1.6, m.speed));
    const before = this.phase;
    this.phase += (m.speed * dt) / (stride * 2);
    for (const side of [0, 1] as const) if (moving && Math.floor(before + side * 0.5 + 0.98) !== Math.floor(this.phase + side * 0.5 + 0.98)) this.onStep?.(side, m.speed);
    const w = this.phase * Math.PI * 2;
    const c = m.crouch;
    const breath = Math.sin(t * 1.7);
    const sway = Math.sin(t * 0.55);

    // Hips: bounce, sway and drop when kneeling.
    const bounce = g * lerp(0.021, 0.05, this.run) * Math.cos(w * 2 + 0.5);
    const drop = c * 0.43 + g * lerp(0.018, 0.05, this.run);
    let floor = 0;
    if (m.ground) floor = Math.min(0, (m.ground(0.1, 0) + m.ground(-0.1, 0)) / 2);
    b.hips.position.set(sway * 0.012 * (1 - g) + Math.sin(w) * 0.016 * g, 0.95 - drop + bounce + floor * 0.5, c * -0.1 + this.run * 0.02);
    b.hips.rotation.set(lerp(0.03, 0.1, this.run) * g + c * 0.12, Math.sin(w) * 0.09 * g + c * -0.2, Math.cos(w) * 0.03 * g + sway * 0.012 * (1 - g) + this.lean * 0.5);

    // Feet follow a path on the ground; the legs are solved to reach them.
    for (const [i, s] of [[0, 'L'], [1, 'R']] as const) {
      const sign = i === 0 ? 1 : -1;
      const u = (((this.phase + i * 0.5) % 1) + 1) % 1;
      const stance = lerp(0.6, 0.42, this.run);
      let fz: number, fy = 0, pitch = 0;
      if (u < stance) {
        const k = u / stance;
        fz = lerp(0.5, -0.5, k) * stride;
        pitch = k < 0.18 ? lerp(-0.32, 0, k / 0.18) : k > 0.62 ? lerp(0, 0.72, (k - 0.62) / 0.38) : 0;
        fy = pitch > 0 ? pitch * 0.075 : 0;
      } else {
        const k = (u - stance) / (1 - stance);
        const e = k * k * (3 - 2 * k);
        fz = lerp(-0.5, 0.5, e) * stride;
        fy = Math.sin(Math.PI * k) * lerp(0.095, 0.24, this.run) + (1 - k) * 0.05;
        pitch = lerp(0.85, -0.32, smoothstep(0, 0.8, k));
      }
      // Kneeling: left foot forward and flat, right foot back on its toes.
      const kz = i === 0 ? 0.2 : -0.36, ky = i === 0 ? 0 : 0.06, kp = i === 0 ? 0 : 0.95;
      const x = sign * lerp(lerp(0.105, 0.075, g), 0.12, c);
      const z = lerp(lerp(sign * 0.018, fz * 0.92, g), kz, c);
      const lift = m.ground ? clamp(m.ground(x, z), -0.24, 0.24) : 0;
      const y = 0.09 + lerp(fy * g, ky, c) + lift;
      this.solveLeg(s, x, y, z - 0.012, lerp(pitch * g, kp, c));
    }

    // Torso, arms and head.
    b.spine.rotation.set(0.03 + breath * 0.008 + this.run * 0.07 * g + c * 0.3, Math.sin(w) * -0.05 * g, -this.lean * 0.4);
    b.chest.rotation.set(-0.015 + breath * 0.012 + c * 0.2, Math.sin(w) * -0.13 * g + c * 0.16, -Math.cos(w) * 0.022 * g);
    const swing = Math.sin(w) * lerp(0.42, 0.82, this.run) * g;
    const bend = lerp(0.2, 0.36, g) + this.run * 1.0 * g;
    b.upperArmL.rotation.set(lerp(swing + 0.03, -0.9, c), 0, lerp(-0.4 + breath * 0.008, -0.3, c));
    b.upperArmR.rotation.set(lerp(-swing + 0.03, -1.05, c), 0, lerp(0.4 - breath * 0.008, 0.42, c));
    b.foreArmL.rotation.set(lerp(-bend - Math.max(0, -swing) * 0.35, -0.75, c), 0, lerp(-0.06, 0.1, c));
    b.foreArmR.rotation.set(lerp(-bend - Math.max(0, swing) * 0.35, -0.55 + Math.sin(t * 2.6) * 0.09, c), 0, lerp(0.06, -0.06, c));
    b.handL.rotation.set(-0.08, 0, 0.12);
    b.handR.rotation.set(-0.08 - c * 0.3, c * Math.sin(t * 2.1) * 0.12, -0.12);

    let yaw = Math.sin(t * 0.31) * 0.16 * (1 - g), tilt = Math.sin(t * 0.23) * 0.04;
    if (m.look) {
      yaw = clamp(Math.atan2(m.look.x, m.look.z), -1, 1);
      tilt = clamp(-Math.atan2(m.look.y - 1.62, Math.hypot(m.look.x, m.look.z)), -0.5, 0.6);
    }
    this.aim.x = damp(this.aim.x, yaw, 4.5, dt);
    this.aim.y = damp(this.aim.y, tilt + c * 0.32, 4.5, dt);
    b.neck.rotation.set(this.aim.y * 0.4 - b.spine.rotation.x * 0.5, this.aim.x * 0.4 + Math.sin(w) * 0.09 * g, this.lean * -0.3);
    b.head.rotation.set(this.aim.y * 0.6 - b.chest.rotation.x * 0.4, this.aim.x * 0.55 + Math.sin(w) * 0.05 * g, 0);
  }

  private solveLeg(side: 'L' | 'R', x: number, y: number, z: number, pitch: number): void {
    const b = this.bones;
    const thigh = b[`thigh${side}`], shin = b[`shin${side}`], foot = b[`foot${side}`];
    b.hips.updateMatrix();
    const target = new THREE.Vector3(x, y, z).applyMatrix4(b.hips.matrix.clone().invert()).sub(thigh.position);
    const l1 = this.rest[`shin${side}`].length(), l2 = this.rest[`foot${side}`].length();
    const reach = clamp(target.length(), 0.12, l1 + l2 - 0.002);
    // Angle of the straight line to the foot, then bend the knee forward.
    const roll = Math.atan2(target.x, -target.y);
    const down = -Math.hypot(target.x, target.y) * Math.sign(-target.y || 1);
    const line = Math.atan2(target.z, -down);
    const hip = Math.acos(clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1));
    const knee = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - reach * reach) / (2 * l1 * l2), -1, 1));
    const rest = this.rest[`shin${side}`];
    thigh.rotation.set(-(line + hip), 0, roll - Math.atan2(rest.x, -rest.y), 'ZXY');
    shin.rotation.set(knee, 0, 0);
    foot.rotation.set(-(b.hips.rotation.x + thigh.rotation.x + knee) + pitch, 0, -thigh.rotation.z * 0.8);
  }

  dispose(): void {
    this.gone = true;
    this.clear();
    this.group.removeFromParent();
    this.skeleton.dispose();
  }
}
