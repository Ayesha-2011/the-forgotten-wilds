import { h } from '../core/dom';
import type { InvestigationDef } from '../data/types';
import type { Services } from '../app/services';
import type { ActiveInvestigation } from '../systems/save';
import { DIFFICULTY } from '../config/player';
import { CITATIONS, type Decision } from '../systems/scoring';
import { evidenceImage } from '../ui/art';
import { icon } from '../ui/icons';

const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;

/** Diagnosis, evidence and plan on one board, with an optional clock. */
export class DecisionBoard {
  readonly el = h('section', { class: 'board paper', 'aria-label': 'Decision board' });
  private diagnosis: string | null = null;
  private cited = new Set<string>();
  private actions = new Set<string>();
  private left: number | null;
  private started = false;
  private timedOut = false;
  private timer = 0;
  private readonly clockEl = h('div', { class: 'clock', role: 'timer' });
  /** The same time, small, for the bar at the bottom of the lab. */
  readonly mini = h('span', { class: 'mini-clock' }, 'Make your decision');
  private readonly submit = h('button', { class: 'btn primary', onclick: () => this.finish() }, 'Carry out this plan');
  private readonly need = h('p', { class: 'need', 'aria-live': 'polite' });

  constructor(private readonly s: Services, private readonly def: InvestigationDef, private readonly active: ActiveInvestigation, private readonly review: () => void, private readonly done: (d: Decision) => void) {
    this.left = DIFFICULTY[active.difficulty].seconds;
    this.intro();
  }

  get running(): boolean {
    return this.started;
  }

  /** The introduction mentions the analysis, which may have been run since. */
  refresh(): void {
    if (!this.started) this.intro();
  }

  private intro(): void {
    const { active } = this;
    const limit = DIFFICULTY[active.difficulty].seconds;
    const begin = h('button', { class: 'btn primary', onclick: () => this.start() }, limit ? 'Start the clock' : 'Open the board');
    this.el.replaceChildren(h('div', { class: 'board-intro' },
      h('h2', null, 'Decide what happens next'),
      h('p', null, `You will name the cause, point to up to ${CITATIONS} clues that support it, and choose up to ${this.def.maxActions} actions.`),
      h('p', null, limit ? `You are on ${DIFFICULTY[active.difficulty].label}, so you have ${limit >= 120 ? `${limit / 60} minutes` : 'one minute'} once you begin. Your notebook stays open to you, and the clock keeps running while you read it.` : 'You are on Relaxed. Take as long as you like.'),
      !active.analysis && h('p', { class: 'warn-line' }, 'You have not run an analysis yet. You can still decide without one.'),
      begin));
  }

  private start(): void {
    this.started = true;
    this.s.audio.play('open');
    this.render();
    if (this.left === null) return;
    let last = performance.now();
    this.timer = window.setInterval(() => {
      const now = performance.now();
      // The clock stops while the game is paused or hidden.
      if (!document.hidden && !document.querySelector('.pause')) {
        const before = this.left!;
        this.left = Math.max(0, before - (now - last) / 1000);
        if (Math.ceil(before) !== Math.ceil(this.left) && this.left < 10.5) this.s.audio.play('tick');
        this.showClock();
        if (this.left <= 0) this.expire();
      }
      last = now;
    }, 200);
  }

  private showClock(): void {
    const low = this.left !== null && this.left < 21;
    const text = this.left !== null ? clock(Math.ceil(this.left)) : this.timedOut ? 'Overtime' : 'No time limit';
    this.clockEl.textContent = text;
    this.clockEl.classList.toggle('low', low);
    this.mini.textContent = this.left !== null ? `${text} left` : 'Make your decision';
    this.mini.classList.toggle('low', low);
  }

  private render(): void {
    const { def, active } = this;
    const found = def.evidence.filter((e) => active.collected.includes(e.id));
    const toggle = (set: Set<string>, id: string, max: number, input: HTMLInputElement) => {
      if (input.checked && set.size >= max) {
        input.checked = false;
        this.s.audio.play('warn');
        this.need.textContent = `You can choose ${max} at most. Clear one first.`;
        return;
      }
      if (input.checked) set.add(id); else set.delete(id);
      this.s.audio.play('click');
      this.check();
    };
    this.showClock();
    this.el.replaceChildren(
      h('header', { class: 'board-top' }, h('div', null, h('h2', null, def.name), h('p', null, def.objective)), this.clockEl, h('button', { class: 'btn', onclick: () => this.review() }, icon('notebook'), 'Review evidence')),
      h('div', { class: 'board-cols' },
        h('fieldset', null, h('legend', null, 'What is causing it?'), def.diagnoses.map((d) => h('label', { class: 'option' },
          h('input', { type: 'radio', name: 'diagnosis', checked: this.diagnosis === d.id, onchange: () => { this.diagnosis = d.id; this.s.audio.play('click'); this.check(); } }), h('span', null, h('b', null, d.title), h('small', null, d.detail))))),
        h('fieldset', null, h('legend', null, `Which clues show it? Up to ${CITATIONS}`), h('div', { class: 'cites' }, found.map((e) => h('label', { class: 'cite' },
          h('input', { type: 'checkbox', checked: this.cited.has(e.id), onchange: (ev: Event) => toggle(this.cited, e.id, CITATIONS, ev.target as HTMLInputElement) }), evidenceImage(e, active.photos), h('span', null, e.name))))),
        h('fieldset', null, h('legend', null, `What should be done? Up to ${def.maxActions}`), def.actions.map((a) => h('label', { class: 'option' },
          h('input', { type: 'checkbox', checked: this.actions.has(a.id), onchange: (ev: Event) => toggle(this.actions, a.id, def.maxActions, ev.target as HTMLInputElement) }), h('span', null, h('b', null, a.title), h('small', null, a.detail)))))),
      h('footer', { class: 'board-foot' }, this.need, this.submit));
    this.check();
  }

  private missing(): string | null {
    if (!this.diagnosis) return 'Choose a cause.';
    if (!this.cited.size) return 'Point to at least one clue.';
    if (!this.actions.size) return 'Choose at least one action.';
    return null;
  }

  private check(): void {
    const m = this.missing();
    this.submit.disabled = !!m;
    this.need.textContent = m ?? 'Ready when you are.';
  }

  /** Running out of time never ends the game. */
  private expire(): void {
    clearInterval(this.timer);
    this.left = null;
    this.timedOut = true;
    this.s.audio.play('warn');
    const m = this.missing();
    const box = h('div', { class: 'modal', role: 'alertdialog', 'aria-label': 'Time is up' }, h('div', { class: 'modal-card paper' },
      h('h2', null, 'Time is up'),
      h('p', null, 'The board has been marked incomplete, and your report will say the decision came after the deadline. The site is still waiting, so nothing is lost.'),
      m && h('p', { class: 'faint' }, `To submit now you would still need to finish the board. ${m}`),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Reconsider without a clock'), h('button', { class: 'btn', disabled: !!m, onclick: () => { close(); this.finish(); } }, 'Submit what I have'))));
    const close = this.s.ui.open(box, { dismissable: false });
    this.showClock();
  }

  private finish(): void {
    if (this.missing()) return;
    this.stop();
    this.s.audio.play('stamp');
    this.done({ diagnosisId: this.diagnosis!, citedIds: [...this.cited], actionIds: [...this.actions], timedOut: this.timedOut });
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
