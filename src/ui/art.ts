import { renderLeaf, TRAY } from '../analysis/leaf';
import { formatReading, outOfRange } from '../analysis/evidence-engine';
import { h } from '../core/dom';
import type { EvidenceDef, LeafSpec, Reading } from '../data/types';
import { icon, KIND_ICON } from './icons';

const cache = new Map<string, string>();

/** The specimen as a picture. Drawn by the same code that feeds LeafNet. */
export function leafImage(spec: LeafSpec, size = 300, tray = false): string {
  const key = JSON.stringify([spec, size, tray]);
  let url = cache.get(key);
  if (!url) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const data = renderLeaf(spec, size, { background: tray ? TRAY : null });
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), size, size), 0, 0);
    cache.set(key, (url = c.toDataURL('image/png')));
  }
  return url;
}

/** Best picture available for a clue: the leaf itself, the photo taken on site, or a symbol. */
export function evidenceImage(e: EvidenceDef, photos?: Record<string, string>): HTMLElement {
  if (e.leaf) return h('img', { class: 'shot leaf', src: leafImage(e.leaf), alt: e.name });
  const photo = photos?.[e.id];
  return photo ? h('img', { class: 'shot', src: photo, alt: e.name }) : h('div', { class: 'shot blank' }, icon(KIND_ICON[e.kind]));
}

/** A measured value on its scale, with the expected range marked. */
export function readingRow(r: Reading, note = true): HTMLElement {
  const pos = (v: number) => `${Math.min(100, Math.max(0, ((v - r.scale[0]) / (r.scale[1] - r.scale[0])) * 100))}%`;
  const off = outOfRange(r);
  const digits = { minimumFractionDigits: 0, maximumFractionDigits: r.digits ?? 1 };
  return h('div', { class: `reading ${off ?? 'normal'}` },
    h('div', { class: 'reading-top' }, h('span', null, r.label), h('b', null, formatReading(r))),
    h('div', { class: 'gauge', role: 'img', 'aria-label': `${r.label} ${formatReading(r)}, expected ${r.normal[0]} to ${r.normal[1]}` },
      h('i', { class: 'range', style: { left: pos(r.normal[0]), width: `calc(${pos(r.normal[1])} - ${pos(r.normal[0])})` } }),
      h('i', { class: 'needle', style: { left: pos(r.value) } })),
    h('div', { class: 'reading-foot' }, h('span', null, off ? (off === 'low' ? 'Below expected' : 'Above expected') : 'Expected'), h('span', null, `Expected ${r.normal[0].toLocaleString('en-GB', digits)} to ${r.normal[1].toLocaleString('en-GB', digits)}${r.unit ? ` ${r.unit}` : ''}`)),
    note && h('p', null, r.note));
}

export const kbd = (key: string) => h('kbd', null, key);
