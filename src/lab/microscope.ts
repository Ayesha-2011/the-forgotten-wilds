import { h } from '../core/dom';
import { clamp } from '../core/noise';
import type { EvidenceDef } from '../data/types';
import { slide } from './microscope-art';

/** The view through the eyepiece. Turning the focus until the slide is sharp reveals the finding. */
export function microscopePanel(items: EvidenceDef[], seen: (id: string) => boolean, onFocus: (e: EvidenceDef) => void, onTurn: (v: number) => void): { el: HTMLElement; stop: () => void } {
  let current = items.find((e) => !seen(e.id)) ?? items[0];
  let focus = 0.5, target = 0.5, held = 0, done = false, x = 0, y = 0, zoom = 1.25;
  const canvas = h('canvas', { width: 560, height: 560 });
  const g = canvas.getContext('2d')!;
  const finding = h('p', { class: 'scope-finding', 'aria-live': 'polite' });
  const hint = h('p', { class: 'scope-hint' });
  const slider = h('input', { type: 'range', min: 0, max: 1, step: 0.002, value: 0.5, 'aria-label': 'Focus', oninput: () => { focus = Number(slider.value); onTurn(focus); } });
  const list = h('div', { class: 'scope-slides', role: 'radiogroup', 'aria-label': 'Slides' });
  const eyepiece = h('div', { class: 'eyepiece', title: 'Drag to move the slide' }, canvas);
  const mags = h('div', { class: 'scope-mag', role: 'group', 'aria-label': 'Magnification' });
  const setZoom = (z: number) => {
    zoom = z;
    mags.replaceChildren(...([[1.25, '×100'], [2.3, '×400']] as const).map(([v, label]) => h('button', { class: 'btn small', 'aria-pressed': String(zoom === v), onclick: () => setZoom(v) }, label)));
  };
  setZoom(1.25);

  const load = (e: EvidenceDef) => {
    current = e;
    // Each slide starts out of focus, at a different place on the dial.
    const n = [...e.id].reduce((a, c) => a + c.charCodeAt(0), 0);
    target = 0.24 + ((n * 37) % 100) / 190;
    focus = target > 0.5 ? target - 0.42 : target + 0.42;
    done = seen(e.id);
    if (done) focus = target;
    held = 0;
    slider.value = String(focus);
    finding.textContent = done ? e.microscope!.finding : '';
    hint.textContent = done ? '' : 'Turn the focus until the cells are sharp.';
    list.replaceChildren(...items.map((i) => h('button', { class: 'slide', role: 'radio', 'aria-checked': String(i === current), onclick: () => load(i) }, h('code', null, i.tag), h('span', null, i.name), seen(i.id) && h('small', null, 'Examined'))));
  };
  load(current);

  let grab: { x: number; y: number } | null = null;
  eyepiece.addEventListener('pointerdown', (e) => {
    grab = { x: e.clientX, y: e.clientY };
    eyepiece.setPointerCapture(e.pointerId);
  });
  eyepiece.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const k = 1 / eyepiece.clientWidth / zoom;
    x -= (e.clientX - grab.x) * k;
    y -= (e.clientY - grab.y) * k;
    grab = { x: e.clientX, y: e.clientY };
  });
  eyepiece.addEventListener('pointerup', () => (grab = null));
  eyepiece.addEventListener('wheel', (e) => {
    e.preventDefault();
    focus = clamp(focus + Math.sign(e.deltaY) * 0.012);
    slider.value = String(focus);
    onTurn(focus);
  }, { passive: false });

  let last = performance.now(), frame = 0;
  const draw = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const off = Math.abs(focus - target);
    const n = 560, size = n / zoom;
    const lim = Math.max(0, (1 - 1 / zoom) / 2);
    x = clamp(x, -lim, lim);
    y = clamp(y, -lim, lim);
    const breathe = Math.sin(now * 0.0007) * 1.4;
    g.fillStyle = '#e8e6d4';
    g.fillRect(0, 0, n, n);
    g.filter = `blur(${Math.max(0, off - 0.012) * 78}px) brightness(${1.06 - off * 0.25}) saturate(${1 - off * 0.6})`;
    g.drawImage(slide(current.microscope!.view), (n - size) / 2 + x * n + breathe, (n - size) / 2 + y * n, size, size, -12, -12, n + 24, n + 24);
    g.filter = 'none';
    const v = g.createRadialGradient(n / 2, n / 2, n * 0.28, n / 2, n / 2, n * 0.5);
    v.addColorStop(0, 'rgba(255,250,220,0)');
    v.addColorStop(0.8, 'rgba(30,24,10,.16)');
    v.addColorStop(1, 'rgba(8,8,4,.72)');
    g.fillStyle = v;
    g.fillRect(0, 0, n, n);
    if (!done) {
      held = off < 0.03 ? held + dt : 0;
      if (held > 0.45) {
        done = true;
        onFocus(current);
        const id = current.id;
        load(items.find((i) => i.id === id)!);
      }
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);

  const el = h('section', { class: 'scope', 'aria-label': 'Microscope' },
    h('div', { class: 'scope-left' }, h('h2', null, 'Microscope'), list, mags),
    eyepiece,
    h('div', { class: 'scope-right' }, h('label', { class: 'focus-dial' }, h('span', null, 'Focus'), slider), hint, finding));
  return { el, stop: () => cancelAnimationFrame(frame) };
}
