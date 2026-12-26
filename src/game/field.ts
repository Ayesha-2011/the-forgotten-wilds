import * as THREE from 'three';
import type { Avatar } from '../avatar/avatar';
import type { Surface } from '../audio/audio';
import { clamp, damp, lerp, smoothstep } from '../core/noise';
import type { EvidenceDef, InvestigationDef } from '../data/types';
import { G } from '../render/shared';
import type { ActiveInvestigation } from '../systems/save';
import { radio } from '../ui/dialogue';
import { examineCard } from '../ui/examine';
import { Hud, type Marker } from '../ui/hud';
import type { World } from '../world/world';
import type { Action } from '../core/input';
import type { Services } from '../app/services';

const WALK = 2.15;
const RUN = 4.7;
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface FieldHooks {
  openNotebook: (tab: 'mission' | 'samples') => void;
  pause: () => void;
  toLab: () => void;
}

/** Third-person exploration of one location. */
export class Field {
  readonly hud: Hud;
  private readonly pos = new THREE.Vector3();
  private readonly vel = new THREE.Vector2();
  private readonly from = new THREE.Vector3();
  private heading: number;
  private yaw: number;
  private pitch = 0.16;
  private dist = 3.5;
  private reach = 3.5;
  private idleLook = 9;
  private walked = 0;
  private near: EvidenceDef | null = null;
  private focus: { e: EvidenceDef; t: number; eye: THREE.Vector3; look: THREE.Vector3; startPos: THREE.Vector3; startQuat: THREE.Quaternion; close: () => void; crouch: boolean } | null = null;
  private returning: { t: number; pos: THREE.Vector3; quat: THREE.Quaternion } | null = null;
  private arrival = 0;
  private revealed = 0;
  private cooldown = 0;
  private crouch = 0;
  private readonly v = new THREE.Vector3();

  constructor(private readonly s: Services, readonly def: InvestigationDef, readonly world: World, private readonly avatar: Avatar, private readonly active: ActiveInvestigation, private readonly hooks: FieldHooks) {
    const { start } = def;
    this.pos.set(start.x, world.terrain.height(start.x, start.z), start.z);
    this.heading = start.heading;
    this.yaw = start.heading;
    this.hud = new Hud(def, s.input, (a) => this.act(a));
    this.hud.setProgress(active.collected, s.progress.fieldComplete());
    world.scene.add(avatar.group);
    avatar.group.visible = true;
    avatar.onStep = (_side, speed) => s.audio.step(this.surface(), speed);
    world.onUpdate = (dt) => this.update(dt);
    s.input.onAction = (a) => this.act(a);
  }

  /** Opening shot, then control. */
  begin(first: boolean): void {
    this.arrival = this.s.saves.data.settings.reducedMotion ? 0 : 1;
    this.hud.arrive();
    this.s.input.setEnabled(true);
    if (first) setTimeout(() => this.alive && radio(this.s, this.hud.el, this.def.arrival), 5600);
  }

  private alive = true;
  end(): void {
    this.alive = false;
    this.s.input.setEnabled(false);
    this.s.input.onAction = null;
    this.world.onUpdate = null;
    this.avatar.onStep = null;
    this.avatar.group.removeFromParent();
    G.uPlayer.value.set(0, -99, 0);
  }

  private surface(): Surface {
    const { terrain } = this.world;
    const level = terrain.spec.waterLevel;
    if (level !== null && this.pos.y < level - 0.02) return 'water';
    if (terrain.pathDistance(this.pos.x, this.pos.z) < 0.7) return 'path';
    return level !== null && this.pos.y < level + 0.16 ? 'mud' : 'grass';
  }

  act(a: Action): void {
    const { s } = this;
    if (this.focus) {
      if (a === 'interact') this.take();
      else if (a === 'pause') this.leaveFocus();
      return;
    }
    if (s.ui.blocked) return;
    if (a === 'interact' && this.near) this.examine(this.near);
    else if (a === 'survey') this.survey();
    else if (a === 'notebook') this.hooks.openNotebook('mission');
    else if (a === 'samples') this.hooks.openNotebook('samples');
    else if (a === 'pause') this.hooks.pause();
    else if (a === 'lab') {
      if (s.progress.fieldComplete()) this.hooks.toLab();
      else s.ui.toast('Not yet', 'Some of the clues the lab needs are still out here.', 'warn');
    }
  }

  private survey(): void {
    if (this.cooldown > 0) return;
    this.cooldown = 2.4;
    this.revealed = 11;
    this.world.survey(this.pos);
    this.s.audio.play('survey');
    if (this.def.evidence.every((e) => this.active.collected.includes(e.id))) this.s.ui.toast('Nothing left to find here', 'Every clue at this site is in your notebook.');
  }

  // ---- examining a clue -------------------------------------------------

  private toWorld(e: EvidenceDef, local: [number, number, number]): THREE.Vector3 {
    const prop = this.world.props.get(e.id)!;
    const [x, z] = e.position;
    const y = this.world.terrain.height(x, z);
    return new THREE.Vector3(...local).applyAxisAngle(new THREE.Vector3(0, 1, 0), prop.object.rotation.y).add(new THREE.Vector3(x, y, z));
  }

  private examine(e: EvidenceDef): void {
    const { s, world, active } = this;
    const prop = world.props.get(e.id)!;
    const eye = this.toWorld(e, prop.eye);
    const ground = Math.max(world.terrain.height(eye.x, eye.z), world.terrain.spec.waterLevel ?? -99);
    eye.y = Math.max(eye.y, ground + 0.22);
    s.input.look.x = s.input.look.y = 0;
    this.heading = Math.atan2(e.position[0] - this.pos.x, e.position[1] - this.pos.z);
    this.vel.set(0, 0);
    this.hud.setVisible(false);
    s.audio.play('open');
    const card = examineCard({
      evidence: e, collected: active.collected.includes(e.id), observed: active.observations[e.id],
      onObserve: (c) => {
        active.observations[e.id] = c;
        s.saves.save();
        s.audio.play('click');
      },
      onTake: () => this.take(),
      onLeave: () => this.leaveFocus(),
    });
    const close = s.ui.open(card, { passive: true, onClose: () => this.focus && this.leaveFocus() });
    if (document.pointerLockElement) {
      s.input.setEnabled(false);
      s.input.setEnabled(true);
    }
    this.focus = { e, t: 0, eye, look: this.toWorld(e, prop.look), startPos: world.camera.position.clone(), startQuat: world.camera.quaternion.clone(), close, crouch: prop.look[1] < 1.05 };
  }

  private leaveFocus(): void {
    const f = this.focus;
    if (!f) return;
    this.focus = null;
    f.close();
    this.returning = { t: 0, pos: this.world.camera.position.clone(), quat: this.world.camera.quaternion.clone() };
    this.avatar.group.visible = true;
    this.hud.setVisible(true);
    this.s.audio.play('close');
  }

  private take(): void {
    const f = this.focus;
    if (!f || this.active.collected.includes(f.e.id)) return this.leaveFocus();
    const { s, active, def } = this;
    // The photo is the close-up itself, without the investigator in it.
    this.avatar.group.visible = false;
    this.aim(f.eye, f.look);
    if (!f.e.leaf) (active.photos ??= {})[f.e.id] = s.engine.capture(300, 225, 0.72);
    const before = s.progress.fieldComplete();
    s.progress.collect(f.e.id);
    s.audio.play(f.e.mode === 'sample' ? 'collect' : 'record');
    s.ui.toast(f.e.mode === 'sample' ? 'Sample collected' : 'Observation recorded', f.e.name, 'good');
    this.hud.setProgress(active.collected, s.progress.fieldComplete());
    this.leaveFocus();
    if (!before && s.progress.fieldComplete()) setTimeout(() => this.alive && radio(s, this.hud.el, def.evidenceReady), 1500);
  }

  // ---- each frame -------------------------------------------------------

  private update(dt: number): void {
    const { s, world, avatar } = this;
    const { input } = s;
    const still = !!this.focus || s.ui.blocked;
    input.update();
    this.cooldown -= dt;
    this.revealed -= dt;

    if (!still) {
      const k = 0.0024 * s.saves.data.settings.lookSpeed;
      if (input.look.x || input.look.y) this.idleLook = 0;
      else this.idleLook += dt;
      this.yaw -= input.look.x * k;
      this.pitch = clamp(this.pitch + input.look.y * k * (s.saves.data.settings.invertY ? -1 : 1), -0.32, 1.05);
      this.reach = clamp(this.reach + input.zoom * 0.35, 2.1, 5.8);
    }
    input.look.x = input.look.y = input.zoom = 0;

    // Movement follows the camera.
    const mx = still ? 0 : input.move.x, my = still ? 0 : input.move.y;
    const amount = Math.hypot(mx, my);
    const wet = world.terrain.spec.waterLevel !== null && this.pos.y < world.terrain.spec.waterLevel - 0.05;
    const speed = (input.run ? RUN : WALK) * (wet ? 0.62 : 1) * amount;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = sin * my - cos * mx, wz = cos * my + sin * mx;
    this.vel.x = damp(this.vel.x, (wx / (amount || 1)) * speed, amount ? 7 : 10, dt);
    this.vel.y = damp(this.vel.y, (wz / (amount || 1)) * speed, amount ? 7 : 10, dt);
    this.from.copy(this.pos);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.y * dt;
    world.resolve(this.pos, 0.3, this.from);
    const real = Math.hypot(this.pos.x - this.from.x, this.pos.z - this.from.z) / Math.max(dt, 1e-4);
    this.walked += real * dt;
    if (this.walked > 9) this.hud.dismissHelp();
    this.pos.y = damp(this.pos.y, world.terrain.height(this.pos.x, this.pos.z), 14, dt);

    const before = this.heading;
    const target = this.focus ? this.heading : amount > 0.05 ? Math.atan2(wx, wz) : this.heading;
    const shown = avatar.group.rotation.y;
    if (amount > 0.05) this.heading += angle(target - this.heading) * (1 - Math.exp(-9 * dt));
    avatar.group.rotation.y = shown + angle(this.heading - shown) * (1 - Math.exp(-12 * dt));
    avatar.group.position.copy(this.pos);
    // The camera drifts back behind the walker when nobody is steering it.
    if (amount > 0.3 && this.idleLook > 1.3 && my > -0.2) this.yaw += angle(this.heading - this.yaw) * (1 - Math.exp(-0.9 * dt * Math.min(1, this.idleLook - 1.3)));

    this.crouch = damp(this.crouch, this.focus?.crouch ? 1 : 0, 5.5, dt);
    const h = avatar.group.rotation.y, sh = Math.sin(h), ch = Math.cos(h);
    let look: THREE.Vector3 | null = null;
    const watch = this.focus?.look ?? (this.near ? this.toWorld(this.near, world.props.get(this.near.id)!.look) : null);
    if (watch) {
      const dx = watch.x - this.pos.x, dz = watch.z - this.pos.z;
      look = this.v.set(dx * ch - dz * sh, watch.y - this.pos.y, dx * sh + dz * ch);
      if (look.z < 0.1) look = null;
    }
    avatar.update(dt, {
      speed: real > 0.08 ? real : 0, turn: angle(this.heading - before) / Math.max(dt, 1e-3), crouch: this.crouch, look,
      ground: (x, z) => world.terrain.height(this.pos.x + x * ch + z * sh, this.pos.z - x * sh + z * ch) - this.pos.y,
    });
    G.uPlayer.value.copy(this.pos);
    world.focus.copy(this.pos);
    this.moveCamera(dt, real);
    this.findNear(still);
    this.updateMarkers(still);
  }

  private aim(eye: THREE.Vector3, look: THREE.Vector3): void {
    const c = this.world.camera;
    c.position.copy(eye);
    c.lookAt(look);
    c.updateMatrixWorld();
  }

  private readonly want = new THREE.Vector3();
  private readonly wantQuat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  private moveCamera(dt: number, speed: number): void {
    const { world } = this;
    const cam = world.camera;
    const { terrain } = world;
    const f = this.focus;
    if (f) {
      f.t = Math.min(1, f.t + dt / (this.s.saves.data.settings.reducedMotion ? 0.01 : 0.95));
      const e = smoothstep(0, 1, f.t);
      this.aim(f.eye, f.look);
      this.wantQuat.copy(cam.quaternion);
      cam.position.lerpVectors(f.startPos, f.eye, e);
      cam.quaternion.slerpQuaternions(f.startQuat, this.wantQuat, e);
      cam.fov = lerp(cam.fov, 44, e * 0.2);
      cam.updateProjectionMatrix();
      if (f.t > 0.72) this.avatar.group.visible = false;
      return;
    }
    // Over the shoulder, on an arm that shortens when something is in the way.
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const side = 0.36;
    const px = this.pos.x - cy * side, py = this.pos.y + 1.52, pz = this.pos.z + sy * side;
    const dx = -sy * cp, dy = sp, dz = -cy * cp;
    let reach = this.reach;
    for (const c of world.colliders) {
      const ox = c.x - px, oz = c.z - pz;
      const along = (ox * dx + oz * dz) / Math.max(cp * cp, 0.05);
      if (along < 0 || along > reach + 0.6) continue;
      const gap = Math.hypot(ox - dx * along, oz - dz * along);
      if (gap < c.r * 0.9 + 0.12) reach = Math.min(reach, Math.max(0.9, along - c.r - 0.25));
    }
    this.dist = damp(this.dist, reach, reach < this.dist ? 14 : 3, dt);
    this.want.set(px + dx * this.dist, py + dy * this.dist, pz + dz * this.dist);
    this.want.y = Math.max(this.want.y, terrain.height(this.want.x, this.want.z) + 0.34, (terrain.spec.waterLevel ?? -99) + 0.3);
    this.euler.set(-this.pitch, this.yaw + Math.PI, 0);
    this.wantQuat.setFromEuler(this.euler);

    if (this.arrival > 0) {
      this.arrival = Math.max(0, this.arrival - dt / 4.6);
      const a = smoothstep(0, 1, this.arrival);
      this.want.x += dx * a * 7;
      this.want.z += dz * a * 7;
      this.want.y += a * 4.2;
      this.euler.x -= a * 0.16;
      this.wantQuat.setFromEuler(this.euler);
      if (Math.hypot(this.s.input.move.x, this.s.input.move.y) > 0.1) this.arrival = Math.max(0, this.arrival - dt * 0.8);
    }
    const r = this.returning;
    if (r) {
      r.t = Math.min(1, r.t + dt / 0.75);
      const e = smoothstep(0, 1, r.t);
      cam.position.lerpVectors(r.pos, this.want, e);
      cam.quaternion.slerpQuaternions(r.quat, this.wantQuat, e);
      if (r.t >= 1) this.returning = null;
    } else {
      cam.position.copy(this.want);
      cam.quaternion.copy(this.wantQuat);
    }
    const fov = 52 + smoothstep(2.6, 4.6, speed) * 5;
    if (Math.abs(cam.fov - fov) > 0.02) {
      cam.fov = damp(cam.fov, fov, 5, dt);
      cam.updateProjectionMatrix();
    }
    this.avatar.group.visible = this.dist > 0.95 || this.arrival > 0;
  }

  private findNear(still: boolean): void {
    let best: EvidenceDef | null = null, bestD = Infinity;
    if (!still && this.arrival < 0.35) {
      for (const e of this.def.evidence) {
        const dx = e.position[0] - this.pos.x, dz = e.position[1] - this.pos.z;
        const d = Math.hypot(dx, dz);
        const facing = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / Math.max(d, 0.01);
        const size = Math.max(0, ...(this.world.props.get(e.id)?.colliders ?? []).map((c) => Math.hypot(c.x, c.z) + c.r));
        if (d < 2.3 + size && (facing > -0.1 || d < 1.4) && d - facing * 0.4 < bestD) {
          best = e;
          bestD = d - facing * 0.4;
        }
      }
    }
    if (best && best !== this.near) this.s.audio.play('hover');
    this.near = best;
    if (!best) return this.hud.setPrompt(null);
    const p = this.project(this.toWorld(best, this.world.props.get(best.id)!.look).add(new THREE.Vector3(0, 0.32, 0)));
    const has = this.active.collected.includes(best.id);
    this.hud.setPrompt({ label: has ? 'Look again' : best.prompt, x: clamp(p.x, 120, innerWidth - 120), y: clamp(p.y, 90, innerHeight - 60) });
  }

  private project(p: THREE.Vector3): { x: number; y: number; behind: boolean } {
    const cam = this.world.camera;
    cam.updateMatrixWorld();
    const v = p.clone().applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > -0.1;
    v.applyMatrix4(cam.projectionMatrix);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind };
  }

  private updateMarkers(still: boolean): void {
    if (this.revealed <= 0 || still) return this.hud.setMarkers([]);
    const list: Marker[] = [];
    for (const e of this.def.evidence) {
      if (this.active.collected.includes(e.id) || e === this.near) continue;
      const d = Math.hypot(e.position[0] - this.pos.x, e.position[1] - this.pos.z);
      const p = this.project(this.toWorld(e, this.world.props.get(e.id)!.look).add(new THREE.Vector3(0, 0.6, 0)));
      let { x, y } = p;
      if (p.behind) {
        x = x > innerWidth / 2 ? 0 : innerWidth;
        y = innerHeight * 0.6;
      }
      const cx = clamp(x, 70, innerWidth - 70), cy = clamp(y, 110, innerHeight - 110);
      list.push({ id: e.id, x: cx, y: cy, edge: p.behind || cx !== x, text: `${Math.round(d)} m`, label: e.required ? 'Clue' : 'Something else' });
    }
    this.hud.setMarkers(list);
  }

  /** For automated checks: stand next to a clue. */
  teleport(id: string): void {
    const e = this.def.evidence.find((x) => x.id === id)!;
    const [x, z] = e.position;
    const a = Math.atan2(this.def.start.x - x, this.def.start.z - z);
    this.pos.set(x + Math.sin(a) * 1.9, 0, z + Math.cos(a) * 1.9);
    this.pos.y = this.world.terrain.height(this.pos.x, this.pos.z);
    this.heading = this.yaw = a + Math.PI;
    this.arrival = 0;
    this.returning = null;
  }
}
