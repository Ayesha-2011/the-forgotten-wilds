import type { InvestigationDef } from '../data/types';

/** What the live AI server is allowed to contribute. Anything else is refused. */
export interface LiveAnalysis {
  model: string;
  summary: string;
  characteristics: string[];
  explanation: string;
  nextSteps: string[];
  causes: { causeId: string; confidence: number }[];
}

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const texts = (v: unknown, count: number, max: number): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= count && v.every((x) => text(x, max));

export function parseLiveAnalysis(value: unknown, def: InvestigationDef): LiveAnalysis | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!text(v.model, 80) || !text(v.summary, 600) || !text(v.explanation, 1600)) return null;
  if (!texts(v.characteristics, 8, 300) || !texts(v.nextSteps, 5, 300) || !Array.isArray(v.causes)) return null;
  const known = new Set(def.diagnoses.map((d) => d.id));
  const causes: LiveAnalysis['causes'] = [];
  for (const c of v.causes as unknown[]) {
    const { causeId, confidence } = (c ?? {}) as Record<string, unknown>;
    if (typeof causeId !== 'string' || !known.has(causeId) || typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) return null;
    causes.push({ causeId, confidence });
  }
  if (causes.length !== known.size || new Set(causes.map((c) => c.causeId)).size !== known.size) return null;
  return { model: v.model, summary: v.summary, characteristics: v.characteristics, explanation: v.explanation, nextSteps: v.nextSteps, causes };
}
