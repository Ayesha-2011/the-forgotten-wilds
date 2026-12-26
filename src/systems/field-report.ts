import { LEAF_CLASS_LABEL } from '../analysis/leaf';
import { SOURCE_LABEL } from '../analysis/types';
import { getInvestigation } from '../data/investigations';
import type { InvestigationRecord } from './save';
import { simulate } from './simulation';

export interface FieldReport {
  code: string;
  title: string;
  date: string;
  summary: string;
  problem: string;
  evidence: { tag: string; name: string; note: string; cited: boolean }[];
  findings: { text: string; source: string };
  leafNotes: string[];
  decision: { diagnosis: string; correct: boolean; feedback: string; actions: { title: string; feedback: string; quality: string }[]; timedOut: boolean };
  outcome: string;
  grade: InvestigationRecord['grade'];
  facts: string[];
  reflection: string;
  thread: { title: string; text: string };
}

/** Assembles the written report from what the player actually did. */
export function buildReport(record: InvestigationRecord): FieldReport {
  const def = getInvestigation(record.locationId);
  const diagnosis = def.diagnoses.find((d) => d.id === record.decision.diagnosisId)!;
  const sim = simulate(def, record.decision.actionIds);
  const collected = def.evidence.filter((e) => record.collected.includes(e.id));
  const a = record.analysis;
  return {
    code: `${def.code}/${String(record.attempts).padStart(2, '0')}`,
    title: def.name,
    date: new Date(record.completedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    summary: `${def.name}, ${def.environment.toLowerCase()}. The task: ${def.objective.charAt(0).toLowerCase()}${def.objective.slice(1)} ${collected.length} pieces of evidence were recorded on site and compared in the laboratory.`,
    problem: def.problem,
    evidence: collected.map((e) => ({ tag: e.tag, name: e.name, note: e.labNote, cited: record.decision.citedIds.includes(e.id) })),
    findings: a ? { text: a.explanation, source: a.source === 'live' && a.model ? `${SOURCE_LABEL.live.name} (${a.model})` : SOURCE_LABEL[a.source].name } : { text: 'No analysis was run before the decision was made.', source: 'None' },
    leafNotes: (a?.leaves ?? []).map((l) => {
      const item = def.evidence.find((e) => e.id === l.evidenceId)!;
      const seen = record.observations[l.evidenceId];
      return `${item.name}: LeafNet saw “${LEAF_CLASS_LABEL[l.ranked[0].label].toLowerCase()}” (${Math.round(l.ranked[0].p * 100)}%).${seen ? ` You recorded “${LEAF_CLASS_LABEL[seen].toLowerCase()}”.` : ''}`;
    }),
    decision: {
      diagnosis: diagnosis.title, correct: diagnosis.correct, feedback: diagnosis.feedback, timedOut: record.decision.timedOut,
      actions: def.actions.filter((x) => record.decision.actionIds.includes(x.id)).map((x) => ({ title: x.title, feedback: x.feedback, quality: x.quality })),
    },
    outcome: def.outcome[sim.grade],
    grade: sim.grade,
    facts: def.facts,
    reflection: def.reflection,
    thread: def.thread,
  };
}
