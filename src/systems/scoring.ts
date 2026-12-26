import { leaning } from '../analysis/evidence-engine';
import type { InvestigationDef, LeafClass } from '../data/types';
import type { SimResult } from './simulation';

export interface Decision {
  diagnosisId: string;
  citedIds: string[];
  actionIds: string[];
  timedOut: boolean;
}

export interface ScoreInput {
  collected: string[];
  examined: string[];
  observations: Record<string, LeafClass>;
  decision: Decision;
  sim: SimResult;
}

export interface ScoreLine {
  id: 'diagnosis' | 'evidence' | 'restoration' | 'understanding' | 'completion';
  label: string;
  earned: number;
  max: number;
  note: string;
}

export interface ScoreCard {
  lines: ScoreLine[];
  total: number;
  rating: 'Outstanding' | 'Strong' | 'Sound' | 'Unresolved';
  correct: boolean;
}

export const CITATIONS = 3;

/** Evidence that genuinely favours a cause over the other explanations. */
export function supports(def: InvestigationDef, evidenceId: string, causeId: string): boolean {
  const item = def.evidence.find((e) => e.id === evidenceId);
  return !!item && leaning(def, item, causeId) > 1.35;
}

/** Samples with something to look at in the lab. */
export const labSamples = (def: InvestigationDef, collected: string[]) => def.evidence.filter((e) => e.mode === 'sample' && collected.includes(e.id));

export function scoreInvestigation(def: InvestigationDef, input: ScoreInput): ScoreCard {
  const { decision } = input;
  const answer = def.diagnoses.find((d) => d.correct)!;
  const correct = decision.diagnosisId === answer.id;
  const good = decision.citedIds.filter((id) => supports(def, id, decision.diagnosisId)).length;
  const stray = decision.citedIds.length - good;

  const evidence = Math.max(0, Math.round((good / CITATIONS) * 25) - stray * 3);
  const chosen = def.actions.filter((a) => decision.actionIds.includes(a.id));
  const worth = { 'root-cause': 12.5, supporting: 4, stopgap: 3, ineffective: 0, harmful: -5 } as const;
  const restoration = Math.max(0, Math.min(25, Math.round(chosen.reduce((sum, a) => sum + worth[a.quality], 0))));

  const samples = labSamples(def, input.collected);
  const examinedShare = samples.length ? samples.filter((e) => input.examined.includes(e.id)).length / samples.length : 0;
  const leaves = def.evidence.filter((e) => e.leaf && input.observations[e.id]);
  const observed = leaves.length ? leaves.filter((e) => input.observations[e.id] === e.leaf!.symptom).length / leaves.length : 0;
  const understanding = Math.round(examinedShare * 6 + observed * 4);

  const optional = def.evidence.filter((e) => !e.required);
  const found = optional.filter((e) => input.collected.includes(e.id)).length;
  const completion = Math.round(6 + (optional.length ? (found / optional.length) * 4 : 4));

  const lines: ScoreLine[] = [
    { id: 'diagnosis', label: 'Diagnosis', earned: correct ? 30 : 5, max: 30, note: correct ? 'Your diagnosis matches what is happening at the site.' : 'The evidence points to a different cause.' },
    { id: 'evidence', label: 'Use of evidence', earned: correct ? evidence : Math.min(8, evidence), max: 25, note: stray ? `${stray} of the clues you cited ${stray === 1 ? 'does' : 'do'} not support your diagnosis.` : `${good} supporting ${good === 1 ? 'clue' : 'clues'} cited.` },
    { id: 'restoration', label: 'Restoration plan', earned: restoration, max: 25, note: { good: 'Your plan deals with the cause.', partial: 'Your plan deals with part of the cause.', poor: 'Your plan leaves the cause in place.' }[input.sim.grade] },
    { id: 'understanding', label: 'Lab work', earned: understanding, max: 10, note: `${Math.round(examinedShare * 100)}% of samples examined.` },
    { id: 'completion', label: 'Fieldwork', earned: completion, max: 10, note: optional.length ? `${found} of ${optional.length} optional clues found.` : 'All evidence found.' },
  ];
  const total = lines.reduce((sum, l) => sum + l.earned, 0);
  const rating = !correct ? 'Unresolved' : total >= 88 ? 'Outstanding' : total >= 70 ? 'Strong' : 'Sound';
  return { lines, total, rating, correct };
}
