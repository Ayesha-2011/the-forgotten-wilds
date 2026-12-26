import { describe, expect, it } from 'vitest';
import { renderLeaf, toNetInput, TRAY } from '../src/analysis/leaf';
import { LeafNet, type PackedModel } from '../src/analysis/leafnet/model';
import weights from '../src/analysis/leafnet/weights.json';
import { INVESTIGATIONS } from '../src/data/investigations';
import { LEAF_CLASSES, type LeafSpecies } from '../src/data/types';
import reference from './fixtures/leafnet-reference.json';

const net = new LeafNet(weights as PackedModel);
const classify = (species: LeafSpecies, symptom: (typeof LEAF_CLASSES)[number], severity: number, seed: number) =>
  net.predict(toNetInput(renderLeaf({ species, symptom, severity, seed }, 128, { background: TRAY }), 128));

describe('LeafNet', () => {
  it('gives the same scores in the browser code as in PyTorch', () => {
    reference.inputs.forEach((b64, n) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const { logits } = net.forward(Float32Array.from(bytes, (v) => v / 255));
      reference.logits[n].forEach((v, i) => expect(logits[i]).toBeCloseTo(v, 1));
    });
  });

  it('recognises every specimen in the game', () => {
    for (const e of INVESTIGATIONS.flatMap((d) => d.evidence)) {
      if (!e.leaf) continue;
      const top = classify(e.leaf.species, e.leaf.symptom, e.leaf.severity, e.leaf.seed).ranked[0];
      expect(top.label, e.id).toBe(e.leaf.symptom);
      expect(top.p, e.id).toBeGreaterThan(0.6);
    }
  });

  it('stays above 95% on leaves it has never seen', () => {
    let right = 0;
    const species: LeafSpecies[] = ['willow', 'knapweed', 'oak', 'pondweed'];
    const total = 112;
    for (let i = 0; i < total; i++) {
      const symptom = LEAF_CLASSES[i % LEAF_CLASSES.length];
      if (classify(species[(i * 5) % 4], symptom, 0.4 + (i % 6) * 0.1, 500_000 + i * 31).ranked[0].label === symptom) right++;
    }
    expect(right / total).toBeGreaterThan(0.95);
  }, 20_000);

  it('returns probabilities and a normalised attention map', () => {
    const r = classify('oak', 'interveinal-chlorosis', 0.8, 3);
    expect(r.ranked.reduce((a, b) => a + b.p, 0)).toBeCloseTo(1, 5);
    expect(r.attention).toHaveLength(r.mapSize ** 2);
    expect(Math.max(...r.attention)).toBeCloseTo(1, 5);
    expect(Math.min(...r.attention)).toBeCloseTo(0, 5);
  });
});
