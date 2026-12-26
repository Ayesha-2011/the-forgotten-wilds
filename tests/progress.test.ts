import { describe, expect, it } from 'vitest';
import { parseLiveAnalysis } from '../src/analysis/validate';
import { getInvestigation, INVESTIGATIONS } from '../src/data/investigations';
import { buildReport } from '../src/systems/field-report';
import { Progression } from '../src/systems/progression';
import { SaveSystem } from '../src/systems/save';
import { supports, type Decision } from '../src/systems/scoring';
import { memoryStore, newSave } from './helpers';

function bestDecision(id: string): Decision {
  const def = getInvestigation(id);
  const cause = def.diagnoses.find((d) => d.correct)!.id;
  return {
    diagnosisId: cause, timedOut: false,
    citedIds: def.evidence.filter((e) => supports(def, e.id, cause)).slice(0, 3).map((e) => e.id),
    actionIds: def.actions.filter((a) => a.quality === 'root-cause').map((a) => a.id),
  };
}

function play(progress: Progression, saves: SaveSystem, id: string, decision = bestDecision(id), thorough = true) {
  const active = progress.begin(id, 'standard');
  const def = getInvestigation(id);
  for (const e of def.evidence) if (thorough || e.required) progress.collect(e.id);
  if (thorough) {
    active.examined = def.evidence.map((e) => e.id);
    for (const e of def.evidence) if (e.leaf) active.observations[e.id] = e.leaf.symptom;
  }
  saves.save();
  return progress.complete(decision);
}

describe('progression', () => {
  it('unlocks the four locations in order and awards everything for a perfect run', () => {
    const { saves } = newSave();
    const progress = new Progression(saves);
    INVESTIGATIONS.forEach((def, i) => {
      INVESTIGATIONS.forEach((d, j) => expect(progress.status(d)).toBe(j < i ? 'completed' : j === i ? 'available' : 'locked'));
      const { record, unlocked } = play(progress, saves, def.id);
      expect(record.score.total).toBe(100);
      expect(record.score.rating).toBe('Outstanding');
      expect(unlocked?.id).toBe(INVESTIGATIONS[i + 1]?.id);
    });
    expect(Object.keys(saves.data.achievements)).toHaveLength(8);
  });

  it('refuses to start a locked location', () => {
    const { saves } = newSave();
    expect(() => new Progression(saves).begin('root-valley', 'relaxed')).toThrow(/locked/);
  });

  it('only counts evidence once and knows when fieldwork is done', () => {
    const { saves } = newSave();
    const progress = new Progression(saves);
    progress.begin('willow-grove', 'relaxed');
    expect(progress.collect('wg-leaf')).toBe(true);
    expect(progress.collect('wg-leaf')).toBe(false);
    expect(progress.collect('made-up')).toBe(false);
    expect(progress.fieldComplete()).toBe(false);
    for (const e of getInvestigation('willow-grove').evidence) if (e.required) progress.collect(e.id);
    expect(progress.fieldComplete()).toBe(true);
  });

  it('does not reward a lucky guess without lab work or evidence', () => {
    const { saves } = newSave();
    const { record } = play(new Progression(saves), saves, 'willow-grove', { ...bestDecision('willow-grove'), citedIds: [] }, false);
    expect(record.score.correct).toBe(true);
    expect(record.score.total).toBeLessThan(65);
  });

  it('still moves the story on after a wrong answer, and keeps the best score', () => {
    const { saves } = newSave();
    const progress = new Progression(saves);
    const wrong = play(progress, saves, 'willow-grove', { diagnosisId: 'drought', citedIds: ['wg-leaf'], actionIds: ['irrigate', 'fungicide'], timedOut: false });
    expect(wrong.record.score.rating).toBe('Unresolved');
    expect(wrong.record.grade).toBe('poor');
    expect(progress.status(getInvestigation('silent-meadow'))).toBe('available');
    const right = play(progress, saves, 'willow-grove');
    expect(right.unlocked).toBeNull();
    expect(right.record.attempts).toBe(2);
    expect(right.record.bestTotal).toBe(100);
    expect(play(progress, saves, 'willow-grove', { ...bestDecision('willow-grove'), actionIds: ['irrigate'] }).record.bestTotal).toBe(100);
  });
});

describe('saving', () => {
  it('survives a refresh in the middle of an investigation', () => {
    const { store, saves } = newSave();
    const progress = new Progression(saves);
    progress.begin('willow-grove', 'challenge');
    progress.collect('wg-soil');
    const reloaded = new SaveSystem(store);
    expect(reloaded.data.active?.collected).toEqual(['wg-soil']);
    expect(reloaded.data.settings.difficulty).toBe('challenge');
  });

  it('starts clean when the stored data is damaged', () => {
    const store = memoryStore();
    store.setItem('forgotten-wilds/save', '{broken');
    expect(new SaveSystem(store).data.records).toEqual({});
  });

  it('drops photos before losing progress when storage is full', () => {
    const store = memoryStore(20_000);
    const saves = new SaveSystem(store);
    const { record } = play(new Progression(saves), saves, 'willow-grove');
    record.before = record.after = 'x'.repeat(50_000);
    saves.save();
    expect(saves.persistent).toBe(true);
    expect(new SaveSystem(store).data.records['willow-grove'].score.total).toBe(100);
  });
});

describe('reports', () => {
  it('describes what the player did', () => {
    const { saves } = newSave();
    const { record } = play(new Progression(saves), saves, 'willow-grove');
    const report = buildReport(record);
    expect(report.decision.correct).toBe(true);
    expect(report.evidence.filter((e) => e.cited)).toHaveLength(3);
    expect(report.findings.source).toBe('None');
    expect(report.reflection).toMatch(/\?$/);
  });
});

describe('live AI answers', () => {
  const def = getInvestigation('willow-grove');
  const ok = {
    model: 'm', summary: 's', explanation: 'e', characteristics: ['a'], nextSteps: ['b'],
    causes: def.diagnoses.map((d) => ({ causeId: d.id, confidence: 0.25 })),
  };
  it('accepts a complete answer and refuses anything malformed', () => {
    expect(parseLiveAnalysis(ok, def)).not.toBeNull();
    expect(parseLiveAnalysis(null, def)).toBeNull();
    expect(parseLiveAnalysis({ ...ok, causes: ok.causes.slice(1) }, def)).toBeNull();
    expect(parseLiveAnalysis({ ...ok, causes: [{ causeId: 'aliens', confidence: 1 }] }, def)).toBeNull();
    expect(parseLiveAnalysis({ ...ok, causes: ok.causes.map((c) => ({ ...c, confidence: 4 })) }, def)).toBeNull();
    expect(parseLiveAnalysis({ ...ok, explanation: 'x'.repeat(5000) }, def)).toBeNull();
  });
});
