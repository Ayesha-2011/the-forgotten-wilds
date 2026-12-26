import { bus } from '../core/events';
import { h } from '../core/dom';
import type { EvidenceDef, InvestigationDef } from '../data/types';
import type { Services } from '../game/services';
import type { ActiveInvestigation } from '../systems/save';
import { labSamples, type Decision } from '../systems/scoring';
import { formatReading } from '../analysis/evidence-engine';
import { evidenceImage, kbd, readingRow } from '../ui/art';
import { icon, type IconName } from '../ui/icons';
import { analysisPanel } from './analysis-panel';
import { DecisionBoard } from './decision';
import { LabScene, type Station } from './lab-scene';
import { microscopePanel } from './microscope';

const NAMES: Record<Station, string> = { desk: 'Samples', microscope: 'Microscope', analyser: 'Analyser', computer: 'Computer', board: 'Decision board', notebook: 'Notebook' };
const ICONS: Record<Station, IconName> = { desk: 'case', microscope: 'lens', analyser: 'water', computer: 'lab', board: 'plan', notebook: 'notebook' };

export interface LabHooks {
  openNotebook: (tab: 'mission' | 'samples' | 'clues') => void;
  pause: () => void;
  decided: (d: Decision) => void;
}

/** First-person laboratory: look closer, measure, ask the computer, decide. */
export class Lab {
  readonly scene: LabScene;
  readonly el: HTMLElement;
  private readonly bar = h('nav', { class: 'lab-bar', 'aria-label': 'Workstations' });
  private readonly panel = h('div', { class: 'lab-panel' });
  private readonly tip = h('div', { class: 'lab-tip', hidden: true });
  private readonly items: EvidenceDef[];
  private readonly samples: EvidenceDef[];
  private readonly decision: DecisionBoard;
  private stopPanel: (() => void) | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly s: Services, private readonly def: InvestigationDef, private readonly active: ActiveInvestigation, outside: string | null, private readonly hooks: LabHooks) {
    this.items = def.evidence.filter((e) => active.collected.includes(e.id));
    this.samples = labSamples(def, active.collected);
    this.scene = new LabScene(s.engine, def, this.items, active.photos ?? {}, outside);
    this.decision = new DecisionBoard(s, def, active, () => hooks.openNotebook('clues'), hooks.decided);
    this.el = h('div', { class: 'lab' },
      h('header', { class: 'lab-top' }, h('div', null, h('h2', null, 'Field laboratory'), h('p', null, `${def.name}, ${def.code}`)),
        h('div', { class: 'hud-tools' }, h('button', { class: 'tool', 'aria-label': 'Notebook', title: 'Notebook (N)', onclick: () => hooks.openNotebook('samples') }, icon('notebook'), h('span', null, 'N')), h('button', { class: 'tool', 'aria-label': 'Pause', title: 'Pause (Esc)', onclick: () => hooks.pause() }, icon('pause'), h('span', null, 'Esc')))),
      this.panel, this.tip, this.bar);
    this.listen();
    this.go('desk');
  }

  private listen(): void {
    const canvas = this.s.engine.canvas;
    const at = (e: PointerEvent) => [(e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1] as const;
    const move = (e: PointerEvent) => {
      this.scene.pointer.set(...at(e));
      const hit = e.target === canvas ? this.scene.pick(...at(e)) : null;
      const p = hit && hit !== this.scene.station ? this.scene.anchor() : null;
      canvas.style.cursor = p ? 'pointer' : '';
      this.tip.hidden = !p;
      if (p) {
        this.tip.textContent = NAMES[hit!];
        this.tip.style.transform = `translate(-50%, -100%) translate(${p.x}px, ${p.y}px)`;
      }
    };
    const click = (e: PointerEvent) => {
      const hit = this.scene.pick(...at(e));
      if (hit === 'notebook') this.hooks.openNotebook('samples');
      else if (hit) this.go(hit);
      else if (this.scene.station !== 'desk') this.go('desk');
    };
    const key = (e: KeyboardEvent) => {
      if (this.s.ui.blocked || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Escape') {
        // With the clock running, Escape has to stop it rather than walk away from it.
        if (this.scene.station === 'desk' || this.decision.running) this.hooks.pause();
        else this.go('desk');
      } else if (e.code === 'KeyN' || e.code === 'KeyI') this.hooks.openNotebook('samples');
      else if (/^Digit[1-5]$/.test(e.code)) this.go((['desk', 'microscope', 'analyser', 'computer', 'board'] as const)[Number(e.code[5]) - 1]);
      else return;
      e.preventDefault();
    };
    addEventListener('pointermove', move);
    canvas.addEventListener('click', click as EventListener);
    addEventListener('keydown', key);
    this.offs.push(() => removeEventListener('pointermove', move), () => canvas.removeEventListener('click', click as EventListener), () => removeEventListener('keydown', key), () => (canvas.style.cursor = ''));
  }

  private seen = (id: string) => this.active.examined.includes(id);

  private examined(e: EvidenceDef): void {
    if (this.seen(e.id)) return;
    this.active.examined.push(e.id);
    this.s.saves.save();
    this.s.audio.play('record');
    bus.emit('lab:observed', { evidenceId: e.id });
    this.drawBar();
  }

  go(station: Station): void {
    if (this.decision.running && station !== 'board') this.s.ui.toast('The clock is still running', 'Come back to the board to finish.');
    this.scene.go(station);
    this.stopPanel?.();
    this.stopPanel = null;
    this.tip.hidden = true;
    this.s.audio.play(station === 'desk' ? 'close' : station === 'microscope' ? 'glass' : 'open');
    if (station === 'board') this.decision.refresh();
    this.panel.className = `lab-panel at-${station}`;
    this.panel.replaceChildren(...this.content(station));
    this.drawBar();
  }

  private content(station: Station): HTMLElement[] {
    if (station === 'desk') return [this.deskPanel()];
    if (station === 'microscope') {
      const items = this.items.filter((e) => e.microscope);
      if (!items.length) return [h('p', { class: 'lab-note paper' }, 'Nothing here needs the microscope.')];
      const p = microscopePanel(items, this.seen, (e) => this.examined(e), (v) => this.scene.turnKnob(v));
      this.stopPanel = p.stop;
      return [p.el];
    }
    if (station === 'analyser') return [this.analyserPanel()];
    if (station === 'computer') return [analysisPanel(this.s, this.def, this.active, (v) => this.scene.showScreen(v), () => this.drawBar())];
    return [this.decision.el];
  }

  private deskPanel(): HTMLElement {
    const left = this.samples.filter((e) => !this.seen(e.id)).length;
    return h('section', { class: 'desk-panel paper' }, h('h2', null, 'What you brought back'),
      h('p', null, left ? `${left === this.samples.length ? 'Your' : 'Some'} samples have not been examined yet. Start with a microscope slide or a reading.` : 'Every sample is examined. Ask the computer for a second opinion, or go to the decision board.'),
      h('ul', { class: 'desk-list' }, this.items.map((e) => {
        const to: Station | null = e.mode !== 'sample' ? null : e.microscope && !this.seen(e.id) ? 'microscope' : e.readings ? 'analyser' : e.microscope ? 'microscope' : null;
        return h('li', null, evidenceImage(e, this.active.photos), h('div', null, h('b', null, e.name), h('p', null, this.seen(e.id) || e.mode === 'observe' ? e.labNote : 'Waiting to be examined.')), to && h('button', { class: 'btn small', onclick: () => this.go(to) }, NAMES[to]));
      })));
  }

  private analyserPanel(): HTMLElement {
    const items = this.items.filter((e) => e.readings?.length && e.mode === 'sample');
    if (!items.length) return h('p', { class: 'lab-note paper' }, 'None of these samples can be measured here.');
    let current = items.find((e) => !this.seen(e.id)) ?? items[0];
    const out = h('div', { class: 'an-readings' });
    const tabs = h('div', { class: 'tabs', role: 'radiogroup', 'aria-label': 'Sample' });
    const run = h('button', { class: 'btn primary', onclick: () => void measure() }, 'Measure this sample');
    let turn = 0;
    const load = (e: EvidenceDef) => {
      current = e;
      turn++;
      const done = this.seen(e.id);
      tabs.replaceChildren(...items.map((i) => h('button', { class: 'tab', role: 'radio', 'aria-checked': String(i === current), onclick: () => load(i) }, i.name)));
      out.replaceChildren(...(done ? e.readings!.map((r) => readingRow(r)) : [h('p', null, 'The probe is clean and ready. Each reading is shown next to the range you would expect in this habitat.')]));
      run.hidden = done;
      this.scene.showDisplay(done ? 'DONE' : 'READY');
    };
    const measure = async () => {
      const mine = ++turn;
      run.hidden = true;
      out.replaceChildren();
      for (const r of current.readings!) {
        this.scene.showDisplay(r.label.toUpperCase().slice(0, 16));
        this.s.audio.play('scan');
        await new Promise((done) => setTimeout(done, 620));
        if (mine !== turn || !out.isConnected) return;
        this.scene.showDisplay(formatReading(r));
        out.append(readingRow(r));
      }
      this.examined(current);
      out.append(h('p', { class: 'note' }, current.labNote));
    };
    load(current);
    return h('section', { class: 'analyser-panel paper' }, h('h2', null, 'Soil and water analyser'), items.length > 1 && tabs, out, run);
  }

  private drawBar(): void {
    const slides = this.items.filter((e) => e.microscope), probes = this.items.filter((e) => e.readings?.length && e.mode === 'sample');
    const count = (list: EvidenceDef[]) => `${list.filter((e) => this.seen(e.id)).length} of ${list.length}`;
    const notes: Partial<Record<Station, string>> = { desk: `${this.items.length} items`, microscope: count(slides), analyser: count(probes), computer: this.active.analysis ? 'Report ready' : 'Not run', board: '' };
    this.bar.replaceChildren(...(['desk', 'microscope', 'analyser', 'computer', 'board'] as const).map((id, i) => h('button', { class: 'station', 'aria-current': this.scene.station === id ? 'true' : null, onclick: () => this.go(id) }, icon(ICONS[id]), h('span', null, h('b', null, NAMES[id]), h('small', null, id === 'board' ? this.decision.mini : notes[id])), kbd(String(i + 1)))));
  }

  end(): void {
    this.stopPanel?.();
    this.decision.stop();
    this.offs.forEach((f) => f());
  }
}
