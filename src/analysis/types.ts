import type { CauseId, LeafClass } from '../data/types';

/** Where a finding came from. The interface always shows this to the player. */
export type AnalysisSource = 'leafnet' | 'live' | 'scenario';

export const SOURCE_LABEL: Record<AnalysisSource, { name: string; short: string; note: string }> = {
  leafnet: { name: 'LeafNet, on-device neural network', short: 'Neural network', note: 'Real machine learning, running in your browser. Trained on synthetic leaves.' },
  live: { name: 'Live AI model', short: 'Live AI', note: 'Written just now by a language model reading your evidence.' },
  scenario: { name: 'Evidence engine, scenario based', short: 'Scenario engine', note: 'Not a language model. It weighs your evidence using probabilities written for this case.' },
};

export interface LeafFinding {
  evidenceId: string;
  ranked: { label: LeafClass; p: number }[];
  attention: number[];
  mapSize: number;
  millis: number;
}

export interface CauseFinding {
  causeId: CauseId;
  title: string;
  /** 0..1 after weighing the submitted evidence. */
  confidence: number;
  supporting: string[];
  against: string[];
}

export interface AnalysisReport {
  /** Which system wrote the explanation. */
  source: Exclude<AnalysisSource, 'leafnet'>;
  model?: string;
  submitted: string[];
  summary: string;
  characteristics: string[];
  causes: CauseFinding[];
  certainty: 'low' | 'moderate' | 'high';
  certaintyNote: string;
  nextSteps: string[];
  explanation: string;
  leaves: LeafFinding[];
}

export interface AnalysisRequest {
  locationId: string;
  evidenceIds: string[];
}
