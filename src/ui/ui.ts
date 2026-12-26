import { h } from '../core/dom';

export interface OverlayOptions {
  /** Called when the overlay closes, however that happened. */
  onClose?: () => void;
  /** Escape closes it. True unless set. */
  dismissable?: boolean;
  /** Lets the 3D view stay interactive behind it. */
  passive?: boolean;
}

interface Overlay {
  el: HTMLElement;
  options: OverlayOptions;
  returnTo: Element | null;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex="0"]';

/** Owns everything drawn with HTML: one screen at a time, with overlays above it. */
export class Ui {
  private readonly stage = h('div', { class: 'stage' });
  private readonly layers = h('div', { class: 'layers' });
  readonly toasts = h('div', { class: 'toasts', 'aria-live': 'polite' });
  private overlays: Overlay[] = [];
  private leave: (() => void) | null = null;

  constructor(root: HTMLElement) {
    root.append(this.stage, this.layers, this.toasts);
    addEventListener('keydown', (e) => {
      const top = this.overlays[this.overlays.length - 1];
      if (!top) return;
      if (e.key === 'Escape' && top.options.dismissable !== false) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close(top.el);
      } else if (e.key === 'Tab') this.trap(e, top.el);
    }, true);
  }

  /** Replaces the current screen and closes any overlays. */
  show(el: HTMLElement | null, onLeave?: () => void): void {
    while (this.overlays.length) this.close(this.overlays[this.overlays.length - 1].el);
    this.leave?.();
    this.leave = onLeave ?? null;
    this.stage.replaceChildren(...(el ? [el] : []));
  }

  open(el: HTMLElement, options: OverlayOptions = {}): () => void {
    this.overlays.push({ el, options, returnTo: document.activeElement });
    this.layers.append(el);
    (el.querySelector<HTMLElement>('[autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
    return () => this.close(el);
  }

  close(el: HTMLElement): void {
    const i = this.overlays.findIndex((o) => o.el === el);
    if (i < 0) return;
    const [o] = this.overlays.splice(i, 1);
    el.classList.add('leaving');
    el.setAttribute('inert', '');
    setTimeout(() => el.remove(), 220);
    if (o.returnTo instanceof HTMLElement && o.returnTo.isConnected) o.returnTo.focus({ preventScroll: true });
    o.options.onClose?.();
  }

  /** True while something is covering the game. */
  get blocked(): boolean {
    return this.overlays.some((o) => !o.options.passive);
  }

  toast(title: string, body = '', tone: 'info' | 'good' | 'warn' = 'info'): void {
    const el = h('div', { class: `toast ${tone}` }, h('strong', null, title), body && h('span', null, body));
    this.toasts.append(el);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild!.remove();
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 300);
    }, 4600);
  }

  private trap(e: KeyboardEvent, el: HTMLElement): void {
    const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!el.contains(document.activeElement)) first.focus();
    else if (e.shiftKey && document.activeElement === first) last.focus();
    else if (!e.shiftKey && document.activeElement === last) first.focus();
    else return;
    e.preventDefault();
  }
}
