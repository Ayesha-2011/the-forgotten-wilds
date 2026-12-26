import { h } from '../core/dom';
import { lerp, smoothstep } from '../core/noise';
import type { InvestigationDef } from '../data/types';
import { G } from '../render/shared';
import type { InvestigationRecord } from '../systems/save';
import { indicatorValue, SIM_MONTHS, visualHealth, type SimPoint, type SimResult } from '../systems/simulation';
import type { World } from '../world/world';
import type { Services } from '../app/services';

const SECONDS = 15;

/** Two simulated years at the site, seen from above. */
export class Restoration {
  readonly el: HTMLElement;
  private readonly date = h('p', { class: 'resto-date' });
  private readonly fill = h('i');
  private readonly rows: { el: HTMLElement; bar: HTMLElement; def: InvestigationDef['indicators'][number] }[];
  private t = -1.1;
  private speed = 1;
  private finished = false;
  private side = 0;

  constructor(private readonly s: Services, private readonly def: InvestigationDef, private readonly world: World, private readonly sim: SimResult, private readonly record: InvestigationRecord, private readonly done: () => void) {
    this.rows = def.indicators.map((i) => {
      const el = h('b'), bar = h('u');
      return { el, bar, def: i };
    });
    this.el = h('div', { class: 'resto' },
      h('header', null, h('h1', null, def.name), this.date),
      h('ul', { class: 'resto-stats' }, this.rows.map((r) => h('li', null, h('span', null, r.def.label), r.el, h('i', null, r.bar)))),
      h('footer', null, h('div', { class: 'resto-line', role: 'presentation' }, this.fill, h('span', null, 'Your plan begins'), h('span', null, 'One year'), h('span', null, 'Two years')), h('button', { class: 'btn', onclick: () => (this.speed = 7) }, 'Skip ahead')));
    world.overview(true);
    this.show(sim.points[0], 0);
    world.health = visualHealth(sim.points[0]);
    world.onUpdate = (dt) => this.update(dt);
    this.side = this.clearest();
    this.frame(0);
  }

  /** Haze that looks right at eye level hides the site from up here. */
  enter(): void {
    G.uFog.value.x *= 0.16;
  }

  /** Finds the side of the site with the fewest trees in the way and no glare from the sun. */
  private clearest(): number {
    const { affected } = this.def;
    const sun = G.uSunDir.value;
    let best = 0.72, least = Infinity;
    for (let i = 0; i < 24; i++) {
      const turn = (i / 24) * Math.PI * 2;
      const dx = Math.sin(turn), dz = Math.cos(turn);
      let cost = Math.max(0, -(dx * sun.x + dz * sun.z)) * 1.4;
      for (const c of this.world.colliders) {
        if (c.r < 0.2 || c.r > 0.8) continue;
        const x = c.x - affected.x, z = c.z - affected.z;
        // Beyond this distance the camera looks over the crowns.
        const along = x * dx + z * dz;
        if (along < 3 || along > 24) continue;
        cost += Math.max(0, 1 - Math.abs(x * dz - z * dx) / 9) * (along > 9 ? 1.3 : 0.7);
      }
      if (cost < least) {
        least = cost;
        best = turn;
      }
    }
    return best;
  }

  private frame(share: number): void {
    const { affected } = this.def;
    const cam = this.world.camera;
    const turn = this.side + (this.s.saves.data.settings.reducedMotion ? 0 : (share - 0.5) * 0.16);
    const d = 47 * Math.max(1, 1.35 / cam.aspect);
    const up = 0.62;
    const y = this.world.terrain.height(affected.x, affected.z);
    cam.position.set(affected.x + Math.sin(turn) * Math.cos(up) * d, y + Math.sin(up) * d, affected.z + Math.cos(turn) * Math.cos(up) * d);
    cam.lookAt(affected.x, y + 1.5, affected.z);
    if (cam.fov !== 30) {
      cam.fov = 30;
      cam.updateProjectionMatrix();
    }
    this.world.focus.set(affected.x, y, affected.z);
  }

  private at(month: number): SimPoint {
    const p = this.sim.points;
    const i = Math.min(SIM_MONTHS - 1, Math.floor(month)), k = month - i;
    const a = p[i], b = p[i + 1];
    return { month, pressure: lerp(a.pressure, b.pressure, k), conditions: lerp(a.conditions, b.conditions, k), plants: lerp(a.plants, b.plants, k), life: lerp(a.life, b.life, k) };
  }

  private show(point: SimPoint, month: number): void {
    const m = Math.min(SIM_MONTHS, Math.floor(month + 0.001));
    this.date.textContent = m >= SIM_MONTHS ? 'Two simulated years on' : m < 1 ? 'Before your plan' : `Month ${m} of ${SIM_MONTHS}`;
    this.fill.style.width = `${(month / SIM_MONTHS) * 100}%`;
    for (const r of this.rows) {
      const v = indicatorValue(this.def, r.def, point);
      r.el.textContent = `${v.toLocaleString('en-GB', { maximumFractionDigits: r.def.digits ?? 0, minimumFractionDigits: r.def.digits ?? 0 })}${r.def.unit ? (r.def.unit.startsWith('%') ? r.def.unit : ` ${r.def.unit}`) : ''}`;
      const a = Math.min(r.def.from, r.def.to), b = Math.max(r.def.from, r.def.to);
      r.bar.style.width = `${Math.max(2, Math.min(100, ((v - a * 0.8) / (b * 1.05 - a * 0.8)) * 100))}%`;
      r.bar.classList.toggle('good', v >= r.def.normal[0] && v <= r.def.normal[1]);
    }
  }

  private update(dt: number): void {
    if (this.finished) return;
    const before = this.t;
    this.t += Math.min(dt, 0.05) * this.speed;
    if (before < -0.5 && this.t >= -0.5) this.record.before = this.photo(0);
    if (this.t < 0) return;
    const share = Math.min(1, this.t / SECONDS);
    const month = share * SIM_MONTHS;
    const p = this.at(month);
    this.world.health = visualHealth(p);
    this.s.audio.setLife(p.life);
    this.show(p, month);
    this.frame(smoothstep(0, 1, share));
    if (share < 1) return;
    this.finished = true;
    // Rendering again inside a frame is not safe, so the photo waits a moment.
    setTimeout(() => {
      this.record.after = this.photo(0);
      this.world.onUpdate = null;
      this.s.saves.save();
      this.done();
    }, this.speed > 1 ? 300 : 1500);
  }

  /** Both photos use one camera position, so they line up. */
  private photo(share: number): string {
    this.frame(share);
    this.world.camera.updateMatrixWorld();
    return this.s.engine.capture(880, 495, 0.8, true);
  }

  leave(): void {
    this.world.onUpdate = null;
  }
}
