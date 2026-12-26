import { AnalysisService } from '../analysis/service';
import { AudioSystem } from '../audio/audio';
import { Avatar } from '../avatar/avatar';
import { BRAND } from '../config/branding';
import { h, wait } from '../core/dom';
import { bus } from '../core/events';
import { ACHIEVEMENTS } from '../data/achievements';
import { getInvestigation, INVESTIGATIONS } from '../data/investigations';
import { FINALE, FIRST_MESSAGE, OPENING } from '../data/story';
import type { InvestigationDef } from '../data/types';
import { Lab } from '../lab/lab';
import { MapScene } from '../map/map-scene';
import { Engine, type View } from '../render/engine';
import { disposeTree } from '../render/shared';
import { Progression } from '../systems/progression';
import { DEFAULT_AVATAR, type Difficulty } from '../config/player';
import { SaveSystem } from '../systems/save';
import type { Decision } from '../systems/scoring';
import { talk } from '../ui/dialogue';
import { MapScreen } from '../ui/map-screen';
import { confirmBox, creator, mainMenu, openPause } from '../ui/menus';
import { openNotebook } from '../ui/notebook';
import { MIRA, portrait } from '../ui/portrait';
import { openReport, resultsScreen } from '../ui/report';
import { Ui } from '../ui/ui';
import { World } from '../world/world';
import { Field } from './field';
import { Input } from '../core/input';
import { Restoration } from './restoration';
import type { Services } from '../app/services';
import { frameShot } from './shots';

const HOME = 'willow-grove';

/** Moves the player from screen to screen. Each screen cleans up after itself. */
export class Game {
  readonly s: Services;
  private world: World | null = null;
  private view: View | null = null;
  private avatar: Avatar | null = null;
  private outside: string | null = null;
  /** Current 3D session, exposed for automated checks. */
  field: Field | null = null;
  lab: Lab | null = null;
  map: MapScreen | null = null;
  screen = 'boot';
  private busy = false;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    const saves = new SaveSystem(safeStorage());
    const ui = new Ui(root);
    this.s = {
      engine: new Engine(canvas, saves.data.settings.quality), saves, ui, progress: new Progression(saves), audio: new AudioSystem(saves.data.settings),
      input: new Input(canvas), analysis: new AnalysisService(), portraits: { mira: '', player: '' },
    };
    bus.on('settings:changed', () => this.s.audio.apply(saves.data.settings));
    bus.on('achievement:unlocked', ({ id }) => {
      const a = ACHIEVEMENTS.find((x) => x.id === id)!;
      setTimeout(() => { ui.toast(a.title, a.how, 'good'); this.s.audio.play('unlock'); }, 900);
    });
    bus.on('toast', (t) => ui.toast(t.title, t.body, t.tone));
    for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => this.s.audio.unlock());
  }

  async boot(): Promise<void> {
    const { active } = this.s.saves.data;
    // Build the place the player is most likely to see next.
    const first = active ? getInvestigation(active.locationId) : getInvestigation(HOME);
    const faces = Promise.resolve();
    await this.load(first, BRAND.title);
    await faces;
    const { engine, saves } = this.s;
    this.s.portraits.mira = await portrait(engine, MIRA, '#5d6a58');
    this.s.portraits.player = await portrait(engine, saves.data.avatar ?? DEFAULT_AVATAR, '#6a6f58');
    this.menu();
  }

  // ---- shared helpers ----------------------------------------------------

  /** Closes the running session, whatever it was. */
  private leave(): void {
    this.field?.end();
    this.lab?.end();
    this.map?.end();
    this.field = this.lab = this.map = null;
    this.s.input.setEnabled(false);
    if (this.world) this.world.onUpdate = null;
    if (this.avatar) this.avatar.group.removeFromParent();
    this.s.audio.setLife(1);
  }

  private show(view: View): void {
    const old = this.view;
    this.view = view;
    this.s.engine.setView(view);
    if (old && old !== view && old !== this.world) old.dispose();
  }

  /** Runs a change of scene behind a fade, and ignores clicks made meanwhile. */
  private async cut(work: () => Promise<void> | void, seconds = 0.45): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.s.engine.fade(0, seconds);
      await work();
      await wait(60);
      await this.s.engine.warm();
      void this.s.engine.fade(1, seconds * 1.6);
    } finally {
      this.busy = false;
    }
  }

  private async load(def: InvestigationDef, title: string = def.name): Promise<World> {
    if (this.world?.def.id === def.id) {
      this.world.overview(false);
      return this.world;
    }
    const fill = h('i');
    const label = h('p', null, 'Starting');
    this.s.ui.show(h('div', { class: 'loading', role: 'status' }, h('h1', null, title), h('div', { class: 'load-bar' }, fill), label));
    await wait(40);
    const old = this.world;
    this.world = null;
    if (this.view === old) this.view = null;
    this.s.engine.view = null;
    old?.dispose();
    this.world = await World.build(def, this.s.engine, (share, text) => {
      fill.style.width = `${share * 100}%`;
      label.textContent = text;
    });
    return this.world;
  }

  private async figure(): Promise<Avatar> {
    if (!this.avatar) this.avatar = new Avatar(this.s.saves.data.avatar ?? DEFAULT_AVATAR, this.s.engine.quality.figure);
    await this.avatar.ready;
    return this.avatar;
  }

  private pause(where: string): void {
    const { input } = this.s;
    input.setEnabled(false);
    openPause(this.s, { where, leaveLabel: 'Leave for the map', leave: () => void this.toMap(), menu: () => void this.toMenu(), onClose: () => { if (this.field) input.setEnabled(true); } });
  }

  // ---- screens -----------------------------------------------------------

  private menu(): void {
    this.leave();
    this.screen = 'menu';
    const { s } = this;
    const world = this.world!;
    const { data } = s.saves;
    world.health = 1;
    this.show(world);
    let t = 0;
    const slow = data.settings.reducedMotion ? 0 : 1;
    world.onUpdate = (dt) => {
      t += dt * slow;
      const { start } = world.def;
      const x = start.x + 1.6 + Math.sin(t * 0.05) * 1.3, z = start.z - 1 + Math.cos(t * 0.04) * 1.2;
      world.camera.position.set(x, world.terrain.height(x, z) + 1.75 + Math.sin(t * 0.09) * 0.12, z);
      const lx = start.x - 5.4 + Math.sin(t * 0.033) * 1.4, lz = start.z - 20;
      world.camera.lookAt(lx, world.terrain.height(lx, lz) + 3.6, lz);
      if (world.camera.fov !== 50) { world.camera.fov = 50; world.camera.updateProjectionMatrix(); }
      world.focus.set(x, 0, z - 14);
    };
    s.audio.ambience(world.spec.sound);
    s.audio.music('menu');
    const { active } = data;
    const def = active && getInvestigation(active.locationId);
    const started = !!data.avatar;
    s.ui.show(mainMenu(s, {
      resume: def ? () => void this.resume() : started ? () => void this.toMap() : null,
      resumeNote: def ? `${def.name}, ${active.stage === 'lab' ? 'in the lab' : 'in the field'}` : started ? 'To the map' : '',
      map: started ? () => void this.toMap() : null,
      start: () => void this.begin(),
    }));
    void s.engine.warm().then(() => s.engine.fade(1, 1.1));
  }

  private async toMenu(): Promise<void> {
    await this.cut(async () => {
      this.leave();
      if (!this.world) await this.load(getInvestigation(HOME), BRAND.title);
      this.menu();
    });
  }

  private async begin(): Promise<void> {
    if (this.s.saves.data.avatar) return this.toMap();
    await this.cut(() => this.openCreator(true));
  }

  private async openCreator(first: boolean): Promise<void> {
    const { s } = this;
    this.leave();
    this.screen = 'creator';
    const world = this.world ?? (await this.load(getInvestigation(HOME)));
    const figure = await this.figure();
    world.health = 1;
    this.show(world);
    const { start } = world.def;
    const x = start.x, z = start.z - 3;
    figure.group.visible = true;
    world.scene.add(figure.group);
    let turn = 0.35, spin = 0, drag: number | null = null;
    const down = (e: PointerEvent) => (drag = e.clientX);
    const move = (e: PointerEvent) => { if (drag !== null) { spin += (e.clientX - drag) * 0.011; drag = e.clientX; } };
    const up = () => (drag = null);
    s.engine.canvas.addEventListener('pointerdown', down);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    world.onUpdate = (dt) => {
      turn += spin * Math.min(1, dt * 9);
      spin *= 1 - Math.min(1, dt * 9);
      const y = world.terrain.height(x, z);
      figure.group.position.set(x, y, z);
      figure.group.rotation.y = turn;
      figure.update(dt, { speed: 0, turn: 0, crouch: 0 });
      const wide = world.camera.aspect > 1.05;
      const d = wide ? 3.5 : 4.6;
      world.camera.position.set(x + 0.25, y + 1.32, z + d);
      world.camera.lookAt(x + (wide ? 0.82 * Math.min(1, world.camera.aspect / 1.5) : 0), y + (wide ? 0.96 : 0.35), z);
      if (world.camera.fov !== 40) { world.camera.fov = 40; world.camera.updateProjectionMatrix(); }
      world.focus.set(x, y, z);
    };
    const off = () => { s.engine.canvas.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    s.audio.music('menu');
    s.ui.show(creator(s, first ? null : s.saves.data.avatar, (c) => figure.setConfig(c), async (c) => {
      s.saves.data.avatar = c;
      s.saves.save();
      s.audio.play('good');
      await figure.setConfig(c);
      s.portraits.player = await portrait(s.engine, c, '#6a6f58');
      if (first && !s.saves.data.introSeen) await this.intro();
      else await this.toMap();
    }, () => {
      if (s.saves.data.avatar) void figure.setConfig(s.saves.data.avatar);
      void (first ? this.toMenu() : this.toMap());
    }), off);
  }

  /** Six short shots with captions. Any key or the button skips them. */
  private async intro(): Promise<void> {
    const { s } = this;
    if (this.world?.def.id !== HOME) await this.load(getInvestigation(HOME));
    let skipped = false, stop: () => void = () => {};
    const caption = h('p', { class: 'caption', 'aria-live': 'polite' });
    const skip = () => { skipped = true; stop(); };
    const el = h('main', { class: 'cinematic' }, caption, h('button', { class: 'btn skip', onclick: skip }, 'Skip'));
    const key = (e: KeyboardEvent) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); skip(); } };
    await this.cut(() => {
      this.leave();
      this.screen = 'intro';
      this.show(this.world!);
      s.ui.show(el, () => removeEventListener('keydown', key));
      frameShot(this.world!, OPENING[0].shot, 0);
      s.audio.music('field');
      s.audio.ambience('woodland');
    }, 0.6);
    addEventListener('keydown', key);
    for (const [i, beat] of OPENING.entries()) {
      if (skipped) break;
      caption.replaceChildren(h('span', { class: beat.emphasis ? 'big' : '' }, beat.text));
      await new Promise<void>((next) => {
        stop = next;
        let t = 0, leaving = false;
        this.world!.onUpdate = (dt) => {
          t += dt / beat.seconds;
          frameShot(this.world!, beat.shot, Math.min(1, t));
          if (t > 0.9 && !leaving && !skipped && i < OPENING.length - 1) { leaving = true; void s.engine.fade(0, beat.seconds * 0.09); }
          if (t >= 1) next();
        };
      });
      if (!skipped) void s.engine.fade(1, 0.5);
    }
    // From here on, Enter belongs to the conversation again.
    removeEventListener('keydown', key);
    caption.replaceChildren();
    void s.engine.fade(1, 0.4);
    s.saves.data.introSeen = true;
    s.saves.save();
    el.querySelector('.skip')?.remove();
    await talk(s, FIRST_MESSAGE, 'I’m ready');
    caption.replaceChildren(h('span', { class: 'big' }, 'Your first investigation begins.'));
    s.audio.play('unlock');
    await wait(2300);
    await this.toMap(HOME);
  }

  async toMap(select?: string): Promise<void> {
    await this.cut(async () => {
      this.leave();
      this.screen = 'map';
      const { s } = this;
      const { records } = s.saves.data;
      s.ui.show(h('div', { class: 'loading slim', role: 'status' }, h('p', null, 'Unrolling the map')));
      await wait(40);
      const scene = new MapScene(s.engine, INVESTIGATIONS.map((d) => ({ id: d.id, status: s.progress.status(d), health: records[d.id] ? { good: 1, partial: 0.55, poor: 0.15 }[records[d.id].grade] : 0.12 })));
      this.show(scene);
      this.map = new MapScreen(s, scene, {
        start: (d, level) => void this.start(d, level), resume: () => void this.resume(), menu: () => void this.toMenu(), creator: () => void this.cut(() => this.openCreator(false)),
      });
      const base = scene.update.bind(scene);
      const { map } = this;
      scene.update = (dt) => { base(dt); map.track(); };
      s.ui.show(this.map.el);
      s.audio.ambience('map');
      s.audio.music('map');
      if (select) setTimeout(() => this.map === map && map.select(select), 900);
    });
    if (!this.s.saves.data.finaleSeen && INVESTIGATIONS.every((d) => this.s.saves.data.records[d.id])) {
      this.s.saves.data.finaleSeen = true;
      this.s.saves.save();
      await wait(1300);
      await talk(this.s, FINALE, 'Close the file');
    }
  }

  private async start(def: InvestigationDef, level: Difficulty): Promise<void> {
    const { s } = this;
    if (s.saves.data.active && s.saves.data.active.locationId !== def.id && !(await confirmBox(s, 'Leave the other site?', `Your unfinished work at ${getInvestigation(s.saves.data.active.locationId).name} will be discarded.`, 'Start here'))) return;
    await talk(s, def.briefing, 'Travel to the site');
    s.progress.begin(def.id, level);
    await this.toField(def, true);
  }

  async resume(): Promise<void> {
    const { active } = this.s.saves.data;
    if (!active) return this.toMap();
    const def = getInvestigation(active.locationId);
    if (active.stage === 'lab') await this.toLab(def);
    else await this.toField(def, false);
  }

  private async toField(def: InvestigationDef, first: boolean): Promise<void> {
    await this.cut(async () => {
      const { s } = this;
      this.leave();
      this.screen = 'field';
      const [world, figure] = await Promise.all([this.load(def), this.figure()]);
      const active = s.saves.data.active!;
      world.health = 0.19;
      this.show(world);
      this.field = new Field(s, def, world, figure, active, {
        openNotebook: (tab) => { s.input.setEnabled(false); openNotebook(s, def, active, tab, () => this.field && s.input.setEnabled(true)); },
        pause: () => this.pause(def.name),
        toLab: () => void this.sendToLab(def),
      });
      s.ui.show(this.field.hud.el);
      s.audio.setLife(0.45);
      s.audio.ambience(world.spec.sound);
      s.audio.music('field');
      this.field.begin(first);
    });
  }

  private async sendToLab(def: InvestigationDef): Promise<void> {
    if (this.busy) return;
    this.s.saves.data.active!.stage = 'lab';
    this.s.saves.save();
    await this.toLab(def);
  }

  private async toLab(def: InvestigationDef): Promise<void> {
    await this.cut(async () => {
      const { s } = this;
      const { world } = this;
      const active = s.saves.data.active!;
      this.leave();
      this.screen = 'lab';
      this.outside = world?.def.id === def.id ? this.windowView(world) : null;
      s.ui.show(h('div', { class: 'loading slim', role: 'status' }, h('p', null, 'Setting up the bench')));
      await wait(40);
      this.lab = new Lab(s, def, active, this.outside, {
        openNotebook: (tab) => openNotebook(s, def, active, tab),
        pause: () => this.pause('Field laboratory'),
        decided: (d) => void this.restore(def, d),
      });
      this.show(this.lab.scene);
      s.ui.show(this.lab.el);
      s.audio.ambience('lab');
      s.audio.music('lab');
    });
  }

  /** A photo of the site for the laboratory window. */
  private windowView(world: World): string {
    const { start } = world.def;
    this.show(world);
    world.camera.fov = 46;
    world.camera.position.set(start.x + 1.5, world.terrain.height(start.x, start.z) + 2.1, start.z - 2);
    world.camera.lookAt(start.x - 4, world.terrain.height(start.x - 4, start.z - 20) + 2.8, start.z - 20);
    world.camera.updateProjectionMatrix();
    world.focus.set(start.x, 0, start.z - 12);
    // The screen is faded out, so brighten only the copy.
    return this.s.engine.capture(1024, 630, 0.8);
  }

  private async restore(def: InvestigationDef, decision: Decision): Promise<void> {
    await this.cut(async () => {
      const { s } = this;
      this.leave();
      this.screen = 'restoration';
      const world = await this.load(def);
      const { record, sim, unlocked } = s.progress.complete(decision);
      const run = new Restoration(s, def, world, sim, record, () => {
        run.leave();
        s.audio.play(record.grade === 'poor' ? 'poor' : 'good');
        this.screen = 'results';
        const again = () => void this.start(def, record.difficulty);
        s.ui.show(resultsScreen(record, unlocked, { report: () => openReport(s, record), map: () => void this.toMap(unlocked?.id), again }));
        if (unlocked) setTimeout(() => s.audio.play('unlock'), 1700);
        setTimeout(() => this.screen === 'results' && void talk(s, [record.grade === 'good' ? def.debrief.good : def.debrief.poor, ...(unlocked ? [`${unlocked.name} has sent in a report I would like you to see.`] : [])]), 1500);
      });
      this.show(world);
      run.enter();
      s.ui.show(run.el);
      s.audio.ambience(world.spec.sound);
      s.audio.music('restore');
    }, 0.7);
  }

  /** Frees everything. Used by the hot-reload in development. */
  dispose(): void {
    this.leave();
    this.view?.dispose();
    if (this.world) disposeTree(this.world.scene);
  }
}

/** Private windows can refuse storage. The game then runs without saving. */
function safeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    localStorage.getItem(BRAND.storageKey);
    return localStorage;
  } catch {
    const memory = new Map<string, string>();
    return { getItem: (k) => memory.get(k) ?? null, setItem: () => { throw new Error('Storage is not available'); }, removeItem: (k) => void memory.delete(k) };
  }
}
