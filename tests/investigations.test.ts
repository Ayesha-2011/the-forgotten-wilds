import { describe, expect, it } from 'vitest';
import { scenarioReport } from '../src/analysis/evidence-engine';
import { AnalysisService } from '../src/analysis/service';
import { INVESTIGATIONS } from '../src/data/investigations';
import { supports } from '../src/systems/scoring';
import { indicatorValue, simulate } from '../src/systems/simulation';

describe.each(INVESTIGATIONS)('$name', (def) => {
  const answer = def.diagnoses.find((d) => d.correct)!;
  const roots = def.actions.filter((a) => a.quality === 'root-cause').map((a) => a.id);

  it('is complete and consistent', () => {
    expect(def.diagnoses.filter((d) => d.correct)).toHaveLength(1);
    expect(def.evidence.filter((e) => e.required).length).toBeGreaterThanOrEqual(4);
    expect(def.evidence.some((e) => !e.required)).toBe(true);
    expect(new Set(def.evidence.map((e) => e.id)).size).toBe(def.evidence.length);
    for (const e of def.evidence) {
      for (const d of def.diagnoses) expect(e.likelihood[d.id], `${e.id} vs ${d.id}`).toBeGreaterThan(0);
      for (const r of e.readings ?? []) {
        expect(r.value).toBeGreaterThanOrEqual(r.scale[0]);
        expect(r.value).toBeLessThanOrEqual(r.scale[1]);
      }
      expect(Math.hypot(...e.position)).toBeLessThan(44);
    }
    expect(def.facts.length).toBeGreaterThanOrEqual(3);
    expect(def.facts.length).toBeLessThanOrEqual(5);
  });

  it('has enough evidence to justify the right answer', () => {
    expect(def.evidence.filter((e) => e.required && supports(def, e.id, answer.id)).length).toBeGreaterThanOrEqual(3);
  });

  it('is solved by the full evidence but stays honest about doubt', async () => {
    const service = new AnalysisService();
    const items = def.evidence.filter((e) => e.required);
    const leaves = await Promise.all(items.filter((i) => i.leaf).map((i) => service.classify(i)));
    const report = scenarioReport(def, items, leaves);
    expect(report.causes[0].causeId).toBe(answer.id);
    expect(report.causes[0].confidence).toBeLessThanOrEqual(0.94);
    expect(report.causes.reduce((a, c) => a + c.confidence, 0)).toBeLessThanOrEqual(1.001);
    // One leaf alone must never be presented as a confident diagnosis.
    const single = scenarioReport(def, items.filter((i) => i.leaf), leaves);
    expect(single.certainty).toBe('low');
  });

  it('rewards fixing the cause, not the symptom', () => {
    expect(roots).toHaveLength(2);
    expect(simulate(def, roots).grade).toBe('good');
    // Half a plan helps at best. Seed sown under a mower, for example, does nothing.
    const halves = roots.map((id) => simulate(def, [id]).grade);
    expect(halves).not.toContain('good');
    expect(halves).toContain('partial');
    for (const a of def.actions.filter((x) => x.quality !== 'root-cause')) expect(simulate(def, [a.id]).grade, a.id).toBe('poor');
    expect(simulate(def, []).points).toEqual(simulate(def, []).baseline);
  });

  it('moves every indicator into the healthy range with the right plan', () => {
    const start = simulate(def, roots).points[0];
    const end = simulate(def, roots).points.at(-1)!;
    for (const ind of def.indicators) {
      expect(indicatorValue(def, ind, start)).toBe(ind.from);
      const v = indicatorValue(def, ind, end);
      expect(v, ind.label).toBeGreaterThanOrEqual(ind.normal[0]);
      expect(v, ind.label).toBeLessThanOrEqual(ind.normal[1]);
      const inside = ind.from >= ind.normal[0] && ind.from <= ind.normal[1];
      expect(inside, `${ind.label} starts outside`).toBe(false);
    }
  });
});

it('no two investigations share a cause or a fix', () => {
  const causes = INVESTIGATIONS.map((d) => d.diagnoses.find((x) => x.correct)!.id);
  expect(new Set(causes).size).toBe(causes.length);
  const fixes = INVESTIGATIONS.flatMap((d) => d.actions.filter((a) => a.quality === 'root-cause').map((a) => a.id));
  expect(new Set(fixes).size).toBe(fixes.length);
});
