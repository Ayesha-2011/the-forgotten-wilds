import { bus } from '../core/events';
import { ACHIEVEMENTS } from '../data/achievements';
import { getInvestigation, INVESTIGATIONS } from '../data/investigations';
import type { InvestigationDef, LocationId } from '../data/types';
import type { Difficulty } from '../config/player';
import type { ActiveInvestigation, InvestigationRecord, SaveSystem } from './save';
import { CITATIONS, scoreInvestigation, supports, type Decision } from './scoring';
import { simulate, type SimResult } from './simulation';

export type LocationStatus = 'locked' | 'available' | 'active' | 'completed';

/** Everything the player has earned, worked out from the save file. */
export class Progression {
  constructor(private readonly saves: SaveSystem) {}

  status(def: InvestigationDef): LocationStatus {
    const { records, active } = this.saves.data;
    if (active?.locationId === def.id) return 'active';
    if (records[def.id]) return 'completed';
    return !def.unlockAfter || records[def.unlockAfter] ? 'available' : 'locked';
  }

  begin(id: LocationId, difficulty: Difficulty): ActiveInvestigation {
    if (this.status(getInvestigation(id)) === 'locked') throw new Error(`${id} is locked`);
    this.saves.data.settings.difficulty = difficulty;
    this.saves.data.active = { locationId: id, difficulty, stage: 'field', collected: [], examined: [], observations: {}, analysis: null, photos: {} };
    this.saves.save();
    return this.saves.data.active;
  }

  collect(evidenceId: string): boolean {
    const active = this.saves.data.active;
    if (!active || active.collected.includes(evidenceId)) return false;
    const def = getInvestigation(active.locationId);
    const evidence = def.evidence.find((e) => e.id === evidenceId);
    if (!evidence) return false;
    active.collected.push(evidenceId);
    this.saves.save();
    bus.emit('evidence:collected', { evidence, first: active.collected.length === 1 });
    this.award('first-discovery');
    if (def.evidence.every((e) => active.collected.includes(e.id))) this.award('evidence-collector');
    return true;
  }

  fieldComplete(): boolean {
    const active = this.saves.data.active;
    return !!active && getInvestigation(active.locationId).evidence.every((e) => !e.required || active.collected.includes(e.id));
  }

  /** Scores the decision, stores the record and unlocks what comes next. */
  complete(decision: Decision): { record: InvestigationRecord; sim: SimResult; unlocked: InvestigationDef | null } {
    const { data } = this.saves;
    const active = data.active;
    if (!active) throw new Error('No investigation is running');
    const def = getInvestigation(active.locationId);
    const sim = simulate(def, decision.actionIds);
    const score = scoreInvestigation(def, { ...active, decision, sim });
    const previous = data.records[def.id];
    const record: InvestigationRecord = {
      locationId: def.id, completedAt: Date.now(), difficulty: active.difficulty, collected: [...active.collected], observations: { ...active.observations },
      analysis: active.analysis, photos: active.photos, decision, score, grade: sim.grade,
      attempts: (previous?.attempts ?? 0) + 1,
      bestTotal: Math.max(previous?.bestTotal ?? 0, score.total),
      solved: (previous?.solved ?? false) || (score.correct && sim.grade === 'good'),
    };
    data.records[def.id] = record;
    data.active = null;
    this.saves.save();

    const chosen = def.actions.filter((a) => decision.actionIds.includes(a.id));
    const linked = INVESTIGATIONS.some((d) => d.id !== def.id && data.records[d.id] && (d.thread.linksTo.includes(def.id) || def.thread.linksTo.includes(d.id)));
    if (score.correct && (def.id === 'willow-grove' || def.id === 'root-valley')) this.award('soil-specialist');
    if (def.id === 'silent-meadow' && sim.grade === 'good') this.award('biodiversity-observer');
    if (chosen.length === def.maxActions && chosen.every((a) => a.quality === 'root-cause')) this.award('restoration-strategist');
    if (score.correct && decision.citedIds.length === CITATIONS && decision.citedIds.every((id) => supports(def, id, decision.diagnosisId))) this.award('careful-reader');
    if (linked) this.award('connected-picture');
    if (INVESTIGATIONS.every((d) => data.records[d.id])) this.award('ecosystem-investigator');
    return { record, sim, unlocked: previous ? null : (INVESTIGATIONS.find((d) => d.unlockAfter === def.id) ?? null) };
  }

  award(id: string): void {
    if (this.saves.data.achievements[id] || !ACHIEVEMENTS.some((a) => a.id === id)) return;
    this.saves.data.achievements[id] = Date.now();
    this.saves.save();
    bus.emit('achievement:unlocked', { id });
  }

  points(): { investigation: number; knowledge: number; completed: number; total: number } {
    const records = Object.values(this.saves.data.records);
    return {
      investigation: records.reduce((sum, r) => sum + r.bestTotal * 10, 0),
      knowledge: records.reduce((sum, r) => sum + r.collected.length * 5 + r.score.lines.find((l) => l.id === 'understanding')!.earned * 3, 0),
      completed: records.length,
      total: INVESTIGATIONS.length,
    };
  }
}
