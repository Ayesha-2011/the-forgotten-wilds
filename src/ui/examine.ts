import { LEAF_CLASS_LABEL } from '../analysis/leaf';
import { h } from '../core/dom';
import { hashString, Rng } from '../core/rng';
import { LEAF_CLASSES, type EvidenceDef, type LeafClass } from '../data/types';
import { kbd, leafImage, readingRow } from './art';
import { icon, KIND_ICON, KIND_LABEL } from './icons';

/** Four plausible answers, the same four every time for one leaf. */
export function leafChoices(e: EvidenceDef): LeafClass[] {
  const rng = new Rng(hashString(e.id));
  const answer = e.leaf!.symptom;
  return rng.shuffle([answer, ...rng.shuffle(LEAF_CLASSES.filter((c) => c !== answer)).slice(0, 3)]);
}

export interface ExamineOptions {
  evidence: EvidenceDef;
  collected: boolean;
  observed?: LeafClass;
  onObserve: (c: LeafClass) => void;
  onTake: () => void;
  onLeave: () => void;
}

/** The card beside a clue: what the investigator notices, before any lab work. */
export function examineCard(o: ExamineOptions): HTMLElement {
  const e = o.evidence;
  const sample = e.mode === 'sample';
  let chosen = o.observed;
  const take = h('button', { class: 'btn primary', autofocus: true, onclick: () => o.onTake() }, sample ? 'Collect the sample' : 'Record it', kbd('E'));
  const choices = e.leaf && h('fieldset', { class: 'choices' }, h('legend', null, 'What do you see?'),
    ...leafChoices(e).map((c) => h('label', null,
      h('input', { type: 'radio', name: 'leaf', value: c, checked: chosen === c, disabled: o.collected, onchange: () => { chosen = c; o.onObserve(c); } }),
      h('span', null, LEAF_CLASS_LABEL[c]))));
  return h('aside', { class: 'examine paper', role: 'dialog', 'aria-label': e.name },
    h('header', null, icon(KIND_ICON[e.kind]), h('span', null, `${KIND_LABEL[e.kind]}, ${sample ? 'sample' : 'observation'}`), h('code', null, e.tag)),
    h('h2', null, e.name),
    e.leaf && h('img', { class: 'examine-leaf', src: leafImage(e.leaf, 360), alt: 'The leaf, laid flat' }),
    h('p', { class: 'note' }, e.fieldNote),
    !sample && e.readings?.map((r) => readingRow(r)),
    choices,
    h('footer', null,
      o.collected ? h('p', { class: 'done' }, icon('tick'), sample ? 'In your sample case' : 'In your notebook') : take,
      h('button', { class: 'btn', onclick: () => o.onLeave() }, o.collected ? 'Close' : 'Leave it', kbd('Esc'))));
}
