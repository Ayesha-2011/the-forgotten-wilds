import { CHOICES, SWATCHES } from '../avatar/palette';
import { BRAND } from '../config/branding';
import { bus } from '../core/events';
import { h } from '../core/dom';
import type { Services } from '../app/services';
import { DEFAULT_AVATAR, DIFFICULTY, type AvatarConfig, type Difficulty, type Quality, type Settings } from '../config/player';
import { drawsWithoutGraphicsCard } from '../render/quality';
import { icon } from './icons';

export interface MenuActions {
  start: () => void;
  resume: (() => void) | null;
  map: (() => void) | null;
  resumeNote: string;
}

export function mainMenu(s: Services, a: MenuActions): HTMLElement {
  const item = (label: string, note: string, fn: (() => void) | null, focus = false) => fn && h('li', null, h('button', { onclick: () => { s.audio.unlock(); s.audio.play('click'); fn(); }, onpointerenter: () => s.audio.play('hover'), autofocus: focus }, h('b', null, label), note && h('small', null, note)));
  return h('main', { class: 'title' },
    h('div', { class: 'title-mark' }, h('h1', null, ...BRAND.titleLines.map((l) => h('span', null, l))), h('p', null, BRAND.tagline),
      drawsWithoutGraphicsCard(s.engine.renderer.getContext() as WebGL2RenderingContext) && h('p', { class: 'title-note' }, 'Your browser is not using your graphics card, so the game may run slowly. Search for “graphics acceleration” in the browser’s settings, turn it on, then restart the browser.')),
    h('nav', { 'aria-label': 'Main menu' }, h('ul', { class: 'title-menu' },
      item('Continue', a.resumeNote, a.resume, true),
      item(a.resume || a.map ? 'New investigation' : 'Start investigation', '', a.start, !a.resume),
      item('World map', '', a.map),
      item('Settings', '', () => openSettings(s)),
      item('Credits', '', () => openCredits(s)))));
}

function sheet(s: Services, title: string, cls: string, ...body: (Node | string | null)[]): () => void {
  const close = h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => shut() }, icon('close'));
  const el = h('div', { class: 'modal', role: 'dialog', 'aria-label': title, onclick: (e: Event) => { if (e.target === el) shut(); } }, h('div', { class: `modal-card paper ${cls}` }, h('header', { class: 'modal-top' }, h('h2', null, title), close), ...body));
  s.audio.play('open');
  const shut = s.ui.open(el, { onClose: () => s.audio.play('close') });
  return shut;
}

export function confirmBox(s: Services, title: string, text: string, yes: string, danger = false): Promise<boolean> {
  return new Promise((done) => {
    let answer = false;
    const el = h('div', { class: 'modal', role: 'alertdialog', 'aria-label': title }, h('div', { class: 'modal-card paper small' }, h('h2', null, title), h('p', null, text),
      h('div', { class: 'row' }, h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { answer = true; close(); } }, yes), h('button', { class: 'btn', autofocus: true, onclick: () => close() }, 'Go back'))));
    const close = s.ui.open(el, { onClose: () => done(answer) });
  });
}

export function openSettings(s: Services): void {
  const { settings } = s.saves.data;
  const changed = () => {
    s.saves.save();
    bus.emit('settings:changed', undefined);
  };
  const slider = (key: 'master' | 'music' | 'ambience' | 'effects' | 'lookSpeed', label: string, max = 1) => {
    const out = h('output', null, `${Math.round(settings[key] * 100)}%`);
    return h('label', { class: 'set-row' }, h('span', null, label), h('input', { type: 'range', min: key === 'lookSpeed' ? 0.3 : 0, max, step: 0.05, value: settings[key], oninput: (e: Event) => { settings[key] = Number((e.target as HTMLInputElement).value); out.textContent = `${Math.round(settings[key] * 100)}%`; changed(); } }), out);
  };
  const check = (key: 'muted' | 'invertY' | 'reducedMotion', label: string) =>
    h('label', { class: 'set-row check' }, h('span', null, label), h('input', { type: 'checkbox', checked: settings[key], onchange: (e: Event) => { settings[key] = (e.target as HTMLInputElement).checked; changed(); } }));
  const pick = <K extends 'quality' | 'difficulty'>(key: K, label: string, options: [Settings[K], string][]) =>
    h('fieldset', { class: 'set-row pick' }, h('legend', null, label), h('div', { class: 'segments' }, options.map(([v, text]) => h('label', null, h('input', { type: 'radio', name: key, checked: settings[key] === v, onchange: () => { settings[key] = v; changed(); if (key === 'quality') s.engine.setQuality(v as Quality); } }), h('span', null, text)))));
  sheet(s, 'Settings', 'settings',
    h('div', { class: 'set-cols' },
      h('section', null, h('h3', null, 'Sound'), slider('master', 'Overall'), slider('music', 'Music'), slider('ambience', 'Ambience'), slider('effects', 'Effects'), check('muted', 'Mute everything')),
      h('section', null, h('h3', null, 'Picture and controls'),
        pick('quality', 'Graphics', [['auto', 'Auto'], ['lowest', 'Lowest'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]),
        h('p', { class: 'faint' }, 'Auto suits your device and adjusts as you play. Trees and shadows change the next time a place loads.'),
        slider('lookSpeed', 'Look speed', 2), check('invertY', 'Invert vertical look'), check('reducedMotion', 'Reduce camera movement')),
      h('section', null, h('h3', null, 'Decision timer'), pick('difficulty', 'Usual setting', Object.entries(DIFFICULTY).map(([k, d]) => [k as Difficulty, d.label])), h('p', { class: 'faint' }, 'You can change this before each investigation.')),
      h('section', null, h('h3', null, 'Your progress'), h('p', { class: 'faint' }, s.saves.persistent ? 'Saved in this browser, on this device.' : 'This browser is not letting the game save. Progress will be lost when you close the page.'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!(await confirmBox(s, 'Erase your progress?', 'This removes your investigator, reports and achievements from this browser. It cannot be undone.', 'Erase everything', true))) return;
          s.saves.reset();
          location.reload();
        } }, 'Erase progress'))));
}

export function openCredits(s: Services): void {
  const row = (a: string, b: string) => h('div', { class: 'credit' }, h('dt', null, a), h('dd', null, b));
  sheet(s, 'Credits', 'credits',
    h('p', null, `${BRAND.title} was made for CrackleHacks 2026, on the theme of plants.`),
    h('dl', null,
      row('A game by', 'Ayesha-2011'),
      row('Landscapes, plants, characters and sounds', 'Generated by the game’s own code. No downloaded models, photos or recordings.'),
      row('LeafNet', 'A small neural network trained for this game on synthetic leaf pictures.'),
      row('Built with', 'Three.js, Vite and TypeScript'),
      row('Typefaces', 'IM Fell Double Pica by Igino Marini. Alegreya and Alegreya Sans by Juan Pablo del Peral. Martian Mono by Evil Martians.')),
    h('p', { class: 'faint' }, 'The places, the people and the Wilds Research Network are fictional. The plant science is simplified but real.'));
}

/** Character creator controls. The figure itself stands in the 3D scene. */
export function creator(s: Services, start: AvatarConfig | null, onChange: (c: AvatarConfig) => Promise<void>, onDone: (c: AvatarConfig) => void, onBack: () => void): HTMLElement {
  let cfg: AvatarConfig = { ...(start ?? DEFAULT_AVATAR) };
  const form = h('div', { class: 'creator-form' });
  const busy = h('p', { class: 'creator-busy', 'aria-live': 'polite' });
  let pending = 0;
  const set = (patch: Partial<AvatarConfig>) => {
    cfg = { ...cfg, ...patch };
    s.audio.play('click');
    const mine = ++pending;
    busy.textContent = 'Changing…';
    void onChange(cfg).then(() => { if (mine === pending) busy.textContent = ''; });
  };
  const draw = () => {
    form.replaceChildren(
      ...CHOICES.map((c) => h('fieldset', null, h('legend', null, c.label), h('div', { class: 'segments' }, c.options.map((o) => h('label', null, h('input', { type: 'radio', name: c.key, checked: cfg[c.key] === o.value, onchange: () => set({ [c.key]: o.value }) }), h('span', null, o.label)))))),
      h('div', { class: 'swatch-cols' }, SWATCHES.map((c) => h('fieldset', null, h('legend', null, c.label), h('div', { class: 'swatches' }, c.colors.map((color, i) => h('label', { title: c.names[i] }, h('input', { type: 'radio', name: c.key, 'aria-label': c.names[i], checked: cfg[c.key] === i, onchange: () => set({ [c.key]: i }) }), h('i', { style: { background: color } }))))))));
  };
  draw();
  const shuffle = () => {
    const any = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    set(Object.fromEntries([...CHOICES.map((c) => [c.key, any(c.options).value]), ...SWATCHES.map((c) => [c.key, Math.floor(Math.random() * c.colors.length)])]) as Partial<AvatarConfig>);
    draw();
  };
  return h('main', { class: 'creator' }, h('section', { class: 'paper' }, h('h1', null, 'Your investigator'), h('p', null, 'Drag to turn around.'), form,
    h('footer', null, h('button', { class: 'btn primary', onclick: () => onDone(cfg) }, start ? 'Save changes' : 'Begin'), h('button', { class: 'btn', onclick: shuffle }, 'Surprise me'), h('button', { class: 'btn', onclick: onBack }, 'Back')), busy));
}

export function openPause(s: Services, a: { where: string; leaveLabel: string; leave: () => void; menu: () => void; onClose: () => void }): void {
  const el = h('div', { class: 'modal pause', role: 'dialog', 'aria-label': 'Paused' }, h('div', { class: 'pause-card' }, h('h2', null, 'Paused'), h('p', null, a.where),
    h('ul', { class: 'title-menu' },
      h('li', null, h('button', { autofocus: true, onclick: () => close() }, h('b', null, 'Resume'))),
      h('li', null, h('button', { onclick: () => openSettings(s) }, h('b', null, 'Settings'))),
      h('li', null, h('button', { onclick: a.leave }, h('b', null, a.leaveLabel), h('small', null, 'Your progress is saved'))),
      h('li', null, h('button', { onclick: a.menu }, h('b', null, 'Main menu'))))));
  s.audio.play('open');
  const close = s.ui.open(el, { onClose: () => { s.audio.play('close'); a.onClose(); } });
}
