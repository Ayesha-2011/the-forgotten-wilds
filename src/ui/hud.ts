import { h } from '../core/dom';
import type { InvestigationDef } from '../data/types';
import type { Action, Input } from '../core/input';
import { kbd } from './art';
import { icon, KIND_ICON, KIND_LABEL } from './icons';

export interface Marker {
  id: string;
  x: number;
  y: number;
  /** Off-screen markers sit on the edge and point outwards. */
  edge: boolean;
  text: string;
  label: string;
}

/** The few things shown while exploring. */
export class Hud {
  readonly el: HTMLElement;
  private readonly tally = h('ul', { class: 'tally' });
  private readonly count = h('p', { class: 'hud-count' });
  private readonly goal = h('p', { class: 'hud-goal' });
  private readonly toLab: HTMLButtonElement;
  private readonly prompt = h('button', { class: 'prompt', tabindex: '-1', hidden: true });
  private readonly markers = h('div', { class: 'markers' });
  private readonly help: HTMLElement;
  private promptKey = '';

  constructor(private readonly def: InvestigationDef, input: Input, act: (a: Action) => void) {
    const tool = (a: Action, name: Parameters<typeof icon>[0], label: string, key: string) =>
      h('button', { class: 'tool', title: `${label} (${key})`, 'aria-label': label, tabindex: '-1', onclick: () => act(a) }, icon(name), h('span', null, key));
    this.toLab = h('button', { class: 'btn primary to-lab', hidden: true, tabindex: '-1', onclick: () => act('lab') }, 'Take it all to the lab', kbd('L'));
    this.prompt.addEventListener('click', () => act('interact'));
    this.help = h('div', { class: 'hud-help' }, input.touch
      ? h('p', null, 'Left stick to walk. Drag anywhere else to look around.')
      : [h('p', null, kbd('W'), kbd('A'), kbd('S'), kbd('D'), ' walk'), h('p', null, kbd('Shift'), ' run'), h('p', null, 'Drag, or click, to look around'), h('p', null, kbd('Q'), ' survey for clues')]);
    this.goal.textContent = def.objective;
    this.el = h('div', { class: 'hud' },
      h('section', { class: 'hud-goal-box' }, h('h2', null, def.name), this.goal, this.tally, this.count, this.toLab),
      h('nav', { class: 'hud-tools', 'aria-label': 'Field tools' }, tool('survey', 'survey', 'Survey', 'Q'), tool('notebook', 'notebook', 'Notebook', 'N'), tool('samples', 'case', 'Sample case', 'I'), tool('pause', 'pause', 'Pause', 'Esc')),
      this.markers, this.prompt, this.help, input.touch && input.stickElement());
  }

  setProgress(collected: string[], complete: boolean): void {
    const { evidence } = this.def;
    this.tally.replaceChildren(...evidence.map((e) => {
      const has = collected.includes(e.id);
      return h('li', { class: `${has ? 'has' : ''} ${e.required ? '' : 'extra'}`, title: has ? e.name : `${KIND_LABEL[e.kind]}${e.required ? '' : ' (optional)'}` }, icon(KIND_ICON[e.kind]));
    }));
    const need = evidence.filter((e) => e.required);
    const got = need.filter((e) => collected.includes(e.id)).length;
    const extra = evidence.length - need.length;
    const gotExtra = evidence.filter((e) => !e.required && collected.includes(e.id)).length;
    this.count.textContent = `${got} of ${need.length} clues${gotExtra ? `, ${gotExtra} of ${extra} extra` : ''}`;
    this.toLab.hidden = !complete;
    if (complete) this.goal.textContent = gotExtra < extra ? 'You have what you need. There may be more to find.' : 'Every clue is recorded.';
  }

  setPrompt(p: { label: string; x: number; y: number } | null): void {
    this.prompt.hidden = !p;
    if (!p) return void (this.promptKey = '');
    if (p.label !== this.promptKey) {
      this.promptKey = p.label;
      this.prompt.replaceChildren(kbd('E'), h('span', null, p.label));
    }
    this.prompt.style.transform = `translate(-50%, -100%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  }

  setMarkers(list: Marker[]): void {
    const seen = new Set(list.map((m) => m.id));
    for (const el of [...this.markers.children]) if (!seen.has((el as HTMLElement).dataset.id!)) el.remove();
    const placed: Marker[] = [];
    for (const m of list) {
      // Where markers crowd together, only the first keeps its name.
      const crowded = placed.some((p) => Math.abs(p.x - m.x) < 96 && Math.abs(p.y - m.y) < 44);
      if (!crowded) placed.push(m);
      let el = [...this.markers.children].find((c) => (c as HTMLElement).dataset.id === m.id) as HTMLElement | undefined;
      if (!el) {
        el = h('div', { class: 'marker', 'data-id': m.id }, h('i'), h('span'), h('small'));
        this.markers.append(el);
      }
      el.classList.toggle('edge', m.edge);
      el.classList.toggle('crowded', crowded);
      el.children[1].textContent = m.label;
      el.children[2].textContent = m.text;
      el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
    }
  }

  dismissHelp(): void {
    this.help.classList.add('leaving');
  }

  /** Large name shown on arrival. */
  arrive(): void {
    const el = h('div', { class: 'arrival' }, h('p', null, this.def.chapter), h('h1', null, this.def.name), h('p', null, this.def.environment));
    this.el.append(el);
    setTimeout(() => el.remove(), 5200);
  }

  setVisible(on: boolean): void {
    this.el.classList.toggle('quiet', !on);
  }
}
