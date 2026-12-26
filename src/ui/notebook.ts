import { LEAF_CLASS_LABEL } from '../analysis/leaf';
import { h } from '../core/dom';
import { LEAF_CLASSES, type InvestigationDef, type LeafClass } from '../data/types';
import type { Services } from '../game/services';
import type { ActiveInvestigation } from '../systems/save';
import { evidenceImage, leafImage, readingRow } from './art';
import { icon, KIND_LABEL } from './icons';

export type NotebookTab = 'mission' | 'clues' | 'samples' | 'observations' | 'guide';
const TABS: [NotebookTab, string][] = [['mission', 'Mission'], ['clues', 'Clues'], ['samples', 'Sample case'], ['observations', 'Observations'], ['guide', 'Leaf guide']];

/** What each symptom usually means, without saying which one applies here. */
const GUIDE: Record<LeafClass, string> = {
  healthy: 'Even colour and firm edges. Always worth having one to compare with.',
  'marginal-scorch': 'The edges are furthest from the water supply, so they dry first. Water is not reaching the leaf fast enough.',
  'interveinal-chlorosis': 'Veins stay green while the space between them yellows. Often iron or manganese that the roots cannot take up.',
  'uniform-yellowing': 'The whole leaf pales, oldest leaves first. Often too little nitrogen.',
  purpling: 'Purple pigment builds up when growth slows. Often cold, or too little phosphorus.',
  'mechanical-damage': 'Clean tears with healthy tissue right beside them. Something cut, bit or crushed it.',
  'algal-film': 'A coating on the surface that blocks light. The leaf underneath may be alive.',
};

export function openNotebook(s: Services, def: InvestigationDef, active: ActiveInvestigation, tab: NotebookTab, onClose?: () => void): void {
  const found = def.evidence.filter((e) => active.collected.includes(e.id));
  const examined = (id: string) => active.examined.includes(id);
  const nothing = (text: string) => h('p', { class: 'empty' }, text);
  const pages: Record<NotebookTab, () => (Node | null)[]> = {
    mission: () => {
      const need = def.evidence.filter((e) => e.required);
      const got = need.filter((e) => active.collected.includes(e.id));
      const samples = found.filter((e) => e.mode === 'sample');
      const goals: [string, boolean][] = [
        [`Record every key clue (${got.length} of ${need.length})`, got.length === need.length],
        [`Examine the samples in the lab (${samples.filter((e) => examined(e.id)).length} of ${def.evidence.filter((e) => e.mode === 'sample' && e.required).length} needed)`, got.length === need.length && samples.filter((e) => e.required).every((e) => examined(e.id))],
        ['Run an analysis', !!active.analysis], ['Decide on a cause and a plan', false],
      ];
      return [h('p', { class: 'chapter' }, def.chapter), h('h2', null, def.name), h('p', { class: 'lead' }, def.objective), ...def.briefing.map((b) => h('p', null, b)), h('ul', { class: 'goals' }, goals.map(([t, ok]) => h('li', { class: ok ? 'ok' : '' }, icon(ok ? 'tick' : 'walk'), t)))];
    },
    clues: () => [h('h2', null, 'Clues'), found.length ? h('div', { class: 'clues' }, found.map((e) => h('article', null, evidenceImage(e, active.photos), h('div', null, h('h3', null, e.name, h('code', null, e.tag)), h('p', { class: 'note' }, e.fieldNote), (e.mode === 'observe' || examined(e.id)) && h('p', null, e.labNote), (e.mode === 'observe' || examined(e.id)) && e.readings?.map((r) => readingRow(r, false)))))) : nothing('Nothing yet. Walk the site, and press Q to survey for clues.')],
    samples: () => {
      const items = found.filter((e) => e.mode === 'sample');
      return [h('h2', null, 'Sample case'), items.length ? h('div', { class: 'jars' }, items.map((e) => h('article', null, evidenceImage(e, active.photos), h('h3', null, e.name), h('code', null, e.tag), h('p', null, KIND_LABEL[e.kind]), h('p', { class: `status ${examined(e.id) ? 'ok' : ''}` }, examined(e.id) ? 'Examined in the lab' : active.stage === 'lab' ? 'On the bench' : 'In the case')))) : nothing('The case is empty. Plants, soil and water you collect travel in here.')];
    },
    observations: () => {
      const leaves = found.filter((e) => e.leaf);
      return [h('h2', null, 'What you saw'), leaves.length ? h('div', { class: 'clues' }, leaves.map((e) => h('article', null, evidenceImage(e), h('div', null, h('h3', null, e.name), h('p', null, active.observations[e.id] ? `You wrote: “${LEAF_CLASS_LABEL[active.observations[e.id]]}”.` : 'You did not write down what you saw.'), examined(e.id) && e.microscope && h('p', { class: 'note' }, e.microscope.finding))))) : nothing('Look closely at a leaf and choose what you see. Your own reading is kept here, next to the computer’s.')];
    },
    guide: () => [h('h2', null, 'Reading a leaf'), h('p', null, 'The same mark can have more than one cause. Use this with the soil, the water and the place itself.'), h('div', { class: 'guide' }, LEAF_CLASSES.map((c) => h('article', null, h('img', { src: leafImage({ species: c === 'algal-film' ? 'pondweed' : 'oak', symptom: c, severity: c === 'healthy' ? 0 : 0.75, seed: 71 }, 200), alt: '' }), h('div', null, h('h3', null, LEAF_CLASS_LABEL[c]), h('p', null, GUIDE[c])))))],
  };
  const page = h('div', { class: 'page', tabindex: '0' });
  const tabs = h('div', { class: 'book-tabs', role: 'tablist' });
  const show = (id: NotebookTab) => {
    tabs.replaceChildren(...TABS.map(([t, label]) => h('button', { role: 'tab', 'aria-selected': String(t === id), autofocus: t === id, onclick: () => { s.audio.play('page'); show(t); } }, label)));
    page.replaceChildren(...pages[id]().filter((n): n is Node => !!n));
    page.scrollTop = 0;
  };
  show(tab);
  const el = h('div', { class: 'modal', role: 'dialog', 'aria-label': 'Field notebook', onclick: (e: Event) => { if (e.target === el) close(); } }, h('div', { class: 'book' }, tabs, page, h('button', { class: 'icon-btn book-close', 'aria-label': 'Close notebook', onclick: () => close() }, icon('close'))));
  s.audio.play('page');
  const key = (e: KeyboardEvent) => { if (e.code === 'KeyN' || e.code === 'KeyI') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  addEventListener('keydown', key, true);
  const close = s.ui.open(el, { onClose: () => { removeEventListener('keydown', key, true); s.audio.play('close'); onClose?.(); } });
}
