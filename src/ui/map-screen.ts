import { h } from '../core/dom';
import { getInvestigation, INVESTIGATIONS } from '../data/investigations';
import type { InvestigationDef } from '../data/types';
import { WORLDS } from '../data/worlds';
import type { Services } from '../game/services';
import type { MapScene } from '../map/map-scene';
import { SITES } from '../map/map-scene';
import { DIFFICULTY, type Difficulty } from '../systems/save';
import { icon } from './icons';
import { openSettings } from './menus';
import { openProgress, openReport } from './report';

const STATUS = { locked: 'Locked', available: 'Ready to visit', active: 'In progress', completed: 'Investigated' } as const;

export interface MapHooks {
  start: (def: InvestigationDef, d: Difficulty) => void;
  resume: () => void;
  menu: () => void;
  creator: () => void;
}

/** Labels, pins and mission cards over the relief model. */
export class MapScreen {
  readonly el: HTMLElement;
  private readonly labels = h('div', { class: 'map-labels' });
  private readonly card = h('div', { class: 'map-card-slot' });
  private readonly pins: { el: HTMLElement; x: number; z: number; lift: number }[] = [];
  private selected: string | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly s: Services, private readonly scene: MapScene, private readonly hooks: MapHooks) {
    for (const d of INVESTIGATIONS) {
      const st = s.progress.status(d), at = SITES[d.id];
      const el = h('button', { class: `pin ${st}`, onclick: () => this.select(d.id) }, h('b', null, d.name), h('small', null, st === 'locked' && icon('lock'), STATUS[st]));
      this.pins.push({ el, x: at.x, z: at.z, lift: 2.15 });
    }
    for (const w of WORLDS) if (!w.playable) {
      const el = h('div', { class: 'pin future' }, h('b', null, w.name), h('small', null, 'Future expedition'));
      this.pins.push({ el, x: w.at[0], z: w.at[1], lift: 1.6 });
    }
    this.labels.append(...this.pins.map((p) => p.el));
    const p = s.progress.points();
    this.el = h('main', { class: 'map' },
      h('header', { class: 'map-top' }, h('div', null, h('h1', null, 'The Withering Forest'), h('p', null, p.completed ? `${p.completed} of ${p.total} places investigated` : 'Four places have stopped behaving as they should.')),
        h('nav', { 'aria-label': 'Map tools' }, h('button', { class: 'btn', onclick: () => openProgress(s) }, 'Field record'), h('button', { class: 'btn', onclick: hooks.creator }, 'Investigator'), h('button', { class: 'btn', onclick: () => openSettings(s) }, 'Settings'), h('button', { class: 'btn', onclick: hooks.menu }, 'Main menu'))),
      this.labels, this.card);
    const move = (e: PointerEvent) => scene.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !s.ui.blocked && this.selected) this.select(null); };
    const click = () => this.select(null);
    addEventListener('pointermove', move);
    addEventListener('keydown', key);
    s.engine.canvas.addEventListener('click', click);
    this.offs.push(() => removeEventListener('pointermove', move), () => removeEventListener('keydown', key), () => s.engine.canvas.removeEventListener('click', click));
  }

  /** Called every frame so labels stay on their places. */
  track(): void {
    for (const p of this.pins) {
      const at = this.scene.project(p.x, p.z, p.lift);
      const off = at.x < -80 || at.x > innerWidth + 80 || at.y < (this.selected ? 150 : 40) || at.y > innerHeight + 40;
      p.el.style.visibility = off ? 'hidden' : '';
      p.el.style.transform = `translate(-50%, -100%) translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    }
  }

  select(id: string | null): void {
    if (id === this.selected) return;
    this.selected = id;
    this.scene.focus(id);
    this.el.classList.toggle('zoomed', !!id);
    this.s.audio.play(id ? 'open' : 'close');
    this.card.replaceChildren(...(id ? [this.mission(getInvestigation(id))] : []));
    this.card.querySelector<HTMLElement>('button.primary')?.focus({ preventScroll: true });
  }

  private mission(d: InvestigationDef): HTMLElement {
    const { s, hooks } = this;
    const st = s.progress.status(d), record = s.saves.data.records[d.id], { active, settings } = s.saves.data;
    let level: Difficulty = settings.difficulty;
    const other = active && active.locationId !== d.id ? getInvestigation(active.locationId) : null;
    const note = h('p', { class: 'faint' }, DIFFICULTY[level].note);
    const required = d.evidence.filter((e) => e.required).length;
    const got = st === 'active' ? d.evidence.filter((e) => e.required && active!.collected.includes(e.id)).length : 0;
    const begin = () => hooks.start(d, level);
    return h('aside', { class: 'mission paper', 'aria-label': d.name },
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => this.select(null) }, icon('close')),
      h('p', { class: 'chapter' }, d.chapter), h('h2', null, d.name), h('p', { class: 'env' }, d.environment),
      h('p', null, d.blurb),
      h('dl', null, h('dt', null, 'Objective'), h('dd', null, d.objective), h('dt', null, 'Status'), h('dd', null, st === 'active' ? (active!.stage === 'lab' ? 'Samples are in the lab' : `${got} of ${required} key clues recorded`) : STATUS[st]), h('dt', null, 'To finish'), h('dd', null, `Record ${required} key clues, examine them, then decide`), record && [h('dt', null, 'Best score'), h('dd', null, `${record.bestTotal} of 100`)]),
      st === 'locked'
        ? h('p', { class: 'locked-note' }, icon('lock'), `Opens when you finish ${getInvestigation(d.unlockAfter!).name}.`)
        : [st !== 'active' && h('fieldset', { class: 'levels' }, h('legend', null, 'Decision timer'), h('div', { class: 'segments' }, (Object.keys(DIFFICULTY) as Difficulty[]).map((k) => h('label', null, h('input', { type: 'radio', name: 'level', checked: k === level, onchange: () => { level = k; note.textContent = DIFFICULTY[k].note; s.audio.play('click'); } }), h('span', null, DIFFICULTY[k].label)))), note),
          other && h('p', { class: 'warn-line' }, `Starting here will discard your unfinished work at ${other.name}.`),
          h('div', { class: 'row' }, st === 'active' ? h('button', { class: 'btn primary', onclick: hooks.resume }, active!.stage === 'lab' ? 'Return to the lab' : 'Return to the field') : h('button', { class: 'btn primary', onclick: begin }, record ? 'Investigate again' : 'Start investigation'), record && h('button', { class: 'btn', onclick: () => openReport(s, record) }, 'Read the report'))]);
  }

  end(): void {
    this.offs.forEach((f) => f());
  }
}
