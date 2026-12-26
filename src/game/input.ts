import { h } from '../core/dom';
import { clamp } from '../core/noise';

export type Action = 'interact' | 'survey' | 'notebook' | 'samples' | 'pause' | 'lab';

const KEYS: Record<string, Action> = { KeyE: 'interact', Enter: 'interact', KeyQ: 'survey', KeyN: 'notebook', Tab: 'notebook', KeyI: 'samples', Escape: 'pause', KeyP: 'pause', KeyL: 'lab' };

/** Keyboard, mouse and touch, reduced to a direction, a look delta and a few actions. */
export class Input {
  /** x to the right, y forward, length at most 1. */
  readonly move = { x: 0, y: 0 };
  readonly look = { x: 0, y: 0 };
  run = false;
  zoom = 0;
  enabled = false;
  onAction: ((a: Action) => void) | null = null;
  readonly touch = matchMedia('(pointer: coarse)').matches;
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private drag: { id: number; x: number; y: number; moved: number } | null = null;
  private expectUnlock = false;

  constructor(private readonly surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
      const action = KEYS[e.code];
      if (action) {
        e.preventDefault();
        if (!e.repeat) this.onAction?.(action);
      } else if (/^(Key[WASD]|Arrow|Shift|Space)/.test(e.code)) {
        this.keys.add(e.code);
        if (!e.code.startsWith('Shift')) e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    });
    addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement === surface) this.turn(e.movementX, e.movementY);
      else if (this.drag?.id === e.pointerId) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        this.drag.moved += Math.abs(dx) + Math.abs(dy);
        this.turn(dx * 1.6, dy * 1.6);
      }
    });
    const release = (e: PointerEvent) => {
      if (this.drag?.id !== e.pointerId) return;
      // A click without a drag captures the mouse, as players expect.
      if (this.enabled && this.drag.moved < 5 && e.pointerType === 'mouse' && !document.pointerLockElement) this.capture();
      this.drag = null;
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    surface.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.zoom += Math.sign(e.deltaY);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      // Escape releases the mouse before the page sees the key, so treat it as pause.
      if (!document.pointerLockElement && this.enabled && !this.expectUnlock) this.onAction?.('pause');
      this.expectUnlock = false;
    });
  }

  private turn(dx: number, dy: number): void {
    this.look.x += clamp(dx, -160, 160);
    this.look.y += clamp(dy, -160, 160);
  }

  private capture(): void {
    // Some browsers and embedded views refuse. Dragging still works there.
    try {
      void Promise.resolve(this.surface.requestPointerLock() as unknown as Promise<void>).catch(() => {});
    } catch { /* dragging still works */ }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.clear();
      if (document.pointerLockElement) {
        this.expectUnlock = true;
        document.exitPointerLock();
      }
    }
  }

  private clear(): void {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
    this.look.x = this.look.y = 0;
    this.drag = null;
  }

  update(): void {
    const k = this.keys;
    const on = (...codes: string[]) => (codes.some((c) => k.has(c)) ? 1 : 0);
    let x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.stick.x;
    let y = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    this.move.x = this.enabled ? x : 0;
    this.move.y = this.enabled ? y : 0;
    this.run = k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.94;
  }

  /** On-screen stick for touch screens. */
  stickElement(): HTMLElement {
    const knob = h('div', { class: 'stick-knob' });
    const base = h('div', { class: 'stick', 'aria-hidden': 'true' }, knob);
    const set = (e: PointerEvent) => {
      const r = base.getBoundingClientRect();
      const dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
      const l = Math.max(1, Math.hypot(dx, dy));
      this.stick.x = dx / l;
      this.stick.y = -dy / l;
      knob.style.transform = `translate(${(dx / l) * 34}px, ${(dy / l) * 34}px)`;
    };
    const stop = () => {
      this.stick.x = this.stick.y = 0;
      knob.style.transform = '';
    };
    base.addEventListener('pointerdown', (e) => {
      base.setPointerCapture(e.pointerId);
      set(e);
    });
    base.addEventListener('pointermove', (e) => base.hasPointerCapture(e.pointerId) && set(e));
    base.addEventListener('pointerup', stop);
    base.addEventListener('pointercancel', stop);
    return base;
  }
}
