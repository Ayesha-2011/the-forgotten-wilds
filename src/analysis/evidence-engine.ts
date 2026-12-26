import type { EvidenceDef, InvestigationDef, Reading } from '../data/types';
import { LEAF_CLASS_LABEL } from './leaf';
import type { AnalysisReport, CauseFinding, LeafFinding } from './types';

/**
 * Scenario-based analysis. Each clue carries P(clue | cause) for every candidate
 * cause; this combines them with Bayes' rule and explains the result. Plant
 * samples count only as much as LeafNet is sure about what it sees.
 */
export function weighEvidence(def: InvestigationDef, items: EvidenceDef[], leaves: LeafFinding[]): CauseFinding[] {
  const TEMPER = 0.62; // Clues at one site are related, so they are not fully independent.
  const logs = def.diagnoses.map((d) => {
    let log = Math.log(d.prior);
    for (const item of items) log += TEMPER * Math.log(clueLikelihood(item, d.id, leaves));
    return log;
  });
  const max = Math.max(...logs);
  const weights = logs.map((l) => Math.exp(l - max));
  const total = weights.reduce((a, b) => a + b, 0);
  return def.diagnoses
    .map((d, i) => ({
      causeId: d.id,
      title: d.title,
      confidence: Math.min(0.94, weights[i] / total),
      supporting: items.filter((e) => leaning(def, e, d.id) > 1.35).map((e) => e.id),
      against: items.filter((e) => leaning(def, e, d.id) < 0.5).map((e) => e.id),
    }))
    .sort((a, b) => b.confidence - a.confidence);
}

function clueLikelihood(item: EvidenceDef, cause: string, leaves: LeafFinding[]): number {
  const base = item.likelihood[cause] ?? 0.5;
  const leaf = leaves.find((l) => l.evidenceId === item.id);
  if (!item.leaf || !leaf) return base;
  const sure = leaf.ranked.find((r) => r.label === item.leaf!.symptom)?.p ?? 0;
  return sure * base + (1 - sure) * 0.5;
}

/** How much more likely a clue is under one cause than under the others. */
export function leaning(def: InvestigationDef, item: EvidenceDef, cause: string): number {
  const others = def.diagnoses.filter((d) => d.id !== cause).map((d) => item.likelihood[d.id] ?? 0.5);
  return (item.likelihood[cause] ?? 0.5) / (others.reduce((a, b) => a + b, 0) / others.length);
}

export function outOfRange(r: Reading): 'low' | 'high' | null {
  return r.value < r.normal[0] ? 'low' : r.value > r.normal[1] ? 'high' : null;
}

export function formatReading(r: Reading): string {
  const value = r.value.toLocaleString('en-GB', { minimumFractionDigits: r.digits ?? 0, maximumFractionDigits: r.digits ?? 1 });
  return r.unit ? `${value}${r.unit.startsWith('%') ? '' : ' '}${r.unit}` : value;
}

const list = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export function scenarioReport(def: InvestigationDef, items: EvidenceDef[], leaves: LeafFinding[]): AnalysisReport {
  const causes = weighEvidence(def, items, leaves);
  const readings = items.flatMap((e) => e.readings ?? []);
  const unusual = readings.filter((r) => outOfRange(r));
  const normal = readings.filter((r) => !outOfRange(r));
  const [top, second] = causes;
  const missing = def.evidence.filter((e) => e.required && !items.some((i) => i.id === e.id));
  const nameOf = (id: string) => lower(def.evidence.find((e) => e.id === id)!.name);

  const characteristics = [
    ...leaves.map((l) => {
      const item = items.find((i) => i.id === l.evidenceId)!;
      return `${item.name}: ${lower(LEAF_CLASS_LABEL[l.ranked[0].label])} (${Math.round(l.ranked[0].p * 100)}% match).`;
    }),
    ...unusual.map((r) => `${r.label} is ${outOfRange(r) === 'low' ? 'below' : 'above'} the expected range at ${formatReading(r)}.`),
    ...(normal.length ? [`Within the expected range: ${list(normal.map((r) => lower(r.label)))}.`] : []),
  ];

  const gap = top.confidence - second.confidence;
  const certainty = missing.length > 1 || gap < 0.18 ? 'low' : top.confidence > 0.78 && missing.length === 0 ? 'high' : 'moderate';
  const certaintyNote =
    certainty === 'low'
      ? missing.length > 1
        ? 'Too few samples to separate the possible causes. Treat this as a first impression.'
        : 'Two explanations fit this evidence almost equally well.'
      : certainty === 'moderate'
        ? 'One explanation fits better than the others, but the evidence does not rule them all out.'
        : 'The evidence points mostly one way. It still describes this site only, on the day you sampled it.';

  const nextSteps: string[] = [];
  if (missing.length) nextSteps.push(`Add what you have not submitted: ${list(missing.map((m) => lower(m.name)))}.`);
  if (second.against.length) nextSteps.push(`Check “${lower(second.title)}” against the ${nameOf(second.against[0])}.`);
  else nextSteps.push(`Look for a clue that would separate “${lower(top.title)}” from “${lower(second.title)}”.`);
  nextSteps.push('Compare an affected spot with a healthy one before you decide.');

  const explanation = [
    unusual.length ? `The strongest signals are ${list(unusual.slice(0, 3).map((r) => `${lower(r.label)} (${formatReading(r)})`))}.` : 'None of the submitted readings are outside the expected range, which is itself useful.',
    top.supporting.length ? `This pattern is consistent with ${lower(top.title)}, supported by the ${list(top.supporting.slice(0, 3).map(nameOf))}.` : `The pattern leans toward ${lower(top.title)}, but no single clue supports it strongly.`,
    top.against.length ? `However, the ${list(top.against.slice(0, 2).map(nameOf))} does not fit it well.` : '',
  ].filter(Boolean).join(' ');

  return {
    source: 'scenario',
    submitted: items.map((i) => i.id),
    summary: `${items.length} ${items.length === 1 ? 'item' : 'items'} from ${def.name}: ${list(items.map((i) => lower(i.name)))}.`,
    characteristics, causes, certainty, certaintyNote, nextSteps, explanation, leaves,
  };
}
