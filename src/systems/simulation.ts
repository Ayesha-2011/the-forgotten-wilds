import { clamp, lerp } from '../core/noise';
import type { InvestigationDef, OutcomeIndicator, RestorationAction } from '../data/types';

/**
 * A small monthly ecosystem model. Four quantities between 0 and 1:
 *   pressure   how strongly the original problem still acts
 *   conditions how good soil or water is for growing
 *   plants     vegetation health
 *   life       everything that depends on the plants
 * Restoration actions change the pressure, and the rest follows over time.
 */
export interface SimPoint {
  month: number;
  pressure: number;
  conditions: number;
  plants: number;
  life: number;
}

export interface SimResult {
  points: SimPoint[];
  /** The same months with nothing done. */
  baseline: SimPoint[];
  score: number;
  grade: 'good' | 'partial' | 'poor';
}

export const SIM_MONTHS = 24;
const START: SimPoint = { month: 0, pressure: 1, conditions: 0.1, plants: 0.3, life: 0.16 };

function run(actions: RestorationAction[]): SimPoint[] {
  const sum = (f: (e: RestorationAction['effect']) => number | undefined) => actions.reduce((a, x) => a + (f(x.effect) ?? 0), 0);
  const target = clamp(1 - sum((e) => e.relief), 0.03, 1.25);
  const boost = sum((e) => e.boost);
  const planting = Math.min(1, sum((e) => e.planting));
  const harmPlants = sum((e) => e.harmPlants);
  const harmLife = sum((e) => e.harmLife);
  const points: SimPoint[] = [START];
  let p = START;
  for (let month = 1; month <= SIM_MONTHS; month++) {
    // The plan starts in October, so growth peaks around months 8 and 20.
    const season = 0.25 + 0.95 * Math.max(0, Math.sin(((month - 4) / 12) * Math.PI * 2 - Math.PI / 6));
    const pressure = lerp(p.pressure, target, 0.17);
    const lift = month <= 7 ? boost : boost * Math.exp(-(month - 7) * 0.55);
    const conditions = lerp(p.conditions, clamp(1 - pressure * 0.94 + lift, 0.02, 1), 0.34);
    const ceiling = Math.pow(conditions, 0.75);
    const rate = ceiling > p.plants ? 0.2 * season * (1 + planting) : 0.085;
    const plants = clamp(p.plants + (ceiling - p.plants) * rate - harmPlants, 0.03, 1);
    const support = clamp(plants * 0.72 + conditions * 0.28 + planting * 0.05);
    const life = clamp(p.life + (support - p.life) * (support > p.life ? 0.15 : 0.1) - harmLife, 0.02, 1);
    p = { month, pressure, conditions, plants, life };
    points.push(p);
  }
  return points;
}

const last = (points: SimPoint[]) => points[points.length - 1];

export function simulate(def: InvestigationDef, actionIds: string[]): SimResult {
  const points = run(def.actions.filter((a) => actionIds.includes(a.id)));
  const end = last(points);
  const ideal = last(idealRun(def));
  const score = clamp((end.plants * 0.55 + end.life * 0.45 - 0.12) / (ideal.plants * 0.55 + ideal.life * 0.45 - 0.12));
  return { points, baseline: run([]), score, grade: score >= 0.8 ? 'good' : score >= 0.42 ? 'partial' : 'poor' };
}

function idealRun(def: InvestigationDef): SimPoint[] {
  return run(def.actions.filter((a) => a.quality === 'root-cause').slice(0, def.maxActions));
}

/** Converts a simulated state into the real unit shown to the player. */
export function indicatorValue(def: InvestigationDef, ind: OutcomeIndicator, point: SimPoint): number {
  const ideal = last(idealRun(def));
  const a = START[ind.source];
  const b = ideal[ind.source];
  const value = lerp(ind.from, ind.to, clamp((point[ind.source] - a) / (b - a), -0.25, 1.08));
  return Number(Math.max(0, value).toFixed(ind.digits ?? 0));
}

/** 0..1 value that drives how the world looks. */
export function visualHealth(point: SimPoint): number {
  return clamp((point.plants * 0.7 + point.life * 0.3 - 0.12) / 0.72);
}
