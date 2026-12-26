import { h } from '../core/dom';
import { BRAND } from '../config/branding';
import type { Services } from '../game/services';

/** A message from Dr. Sen that waits for the player. */
export function talk(s: Services, lines: string[], done?: string): Promise<void> {
  return new Promise((resolve) => {
    let i = 0, shown = 0, timer = 0;
    const text = h('p', { class: 'talk-text' });
    const next = h('button', { class: 'btn primary', autofocus: true, onclick: () => advance() }, 'Continue');
    const count = h('span', { class: 'talk-count' });
    const box = h('div', { class: 'talk', role: 'dialog', 'aria-label': `Message from ${BRAND.coordinator}` },
      h('div', { class: 'talk-card', onclick: (e: Event) => { if (!(e.target as Element).closest('button')) advance(); } },
        h('img', { src: s.portraits.mira, alt: '' }),
        h('div', { class: 'talk-body' }, h('h2', null, BRAND.coordinator, h('small', null, BRAND.network)), text, h('div', { class: 'talk-foot' }, count, next))));
    const type = () => {
      const line = lines[i];
      shown = Math.min(line.length, shown + 2);
      text.replaceChildren(line.slice(0, shown), h('span', { class: 'ghost' }, line.slice(shown)));
      if (shown < line.length) timer = window.setTimeout(type, 16);
    };
    const start = () => {
      shown = s.saves.data.settings.reducedMotion ? lines[i].length : 0;
      count.textContent = lines.length > 1 ? `${i + 1} of ${lines.length}` : '';
      next.textContent = i === lines.length - 1 ? (done ?? 'Continue') : 'Continue';
      s.audio.play('message');
      type();
    };
    const advance = () => {
      clearTimeout(timer);
      if (shown < lines[i].length) {
        shown = lines[i].length;
        return type();
      }
      s.audio.play('click');
      if (++i < lines.length) start();
      else close();
    };
    const close = s.ui.open(box, { onClose: () => { clearTimeout(timer); resolve(); } });
    start();
  });
}

/** A radio message that plays while the player keeps walking. */
export function radio(s: Services, host: HTMLElement, line: string): void {
  host.querySelectorAll('.radio').forEach((e) => e.remove());
  const el = h('div', { class: 'radio', role: 'status' }, h('img', { src: s.portraits.mira, alt: '' }), h('div', null, h('strong', null, BRAND.coordinator), h('p', null, line)));
  host.append(el);
  s.audio.play('message');
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 400);
  }, 3500 + line.length * 55);
}
