/**
 * The shape of an investigation. Everything that makes one location different
 * from another lives in data of this shape; the game systems only read it.
 */
export type LocationId = string;
export type CauseId = string;
export type EvidenceKind = 'plant' | 'soil' | 'water' | 'habitat';

export const LEAF_CLASSES = [
  'healthy',
  'marginal-scorch',
  'interveinal-chlorosis',
  'uniform-yellowing',
  'purpling',
  'mechanical-damage',
  'algal-film',
] as const;
export type LeafClass = (typeof LEAF_CLASSES)[number];

export type LeafSpecies = 'willow' | 'knapweed' | 'oak' | 'pondweed';

export interface LeafSpec {
  species: LeafSpecies;
  symptom: LeafClass;
  /** 0..1, how strongly the symptom shows. */
  severity: number;
  seed: number;
}

export interface Reading {
  key: string;
  label: string;
  value: number;
  unit: string;
  /** The range expected for this habitat. */
  normal: [number, number];
  scale: [number, number];
  digits?: number;
  note: string;
}

export type MicroscopeView = 'stomata-closed' | 'stomata-open' | 'torn-tissue' | 'pale-chloroplasts' | 'algae-cells' | 'root-stunted' | 'soil-crust';

export interface EvidenceDef {
  id: string;
  /** Label on the sample container. */
  tag: string;
  kind: EvidenceKind;
  name: string;
  /** Prop to build in the world. */
  prop: string;
  position: [number, number];
  /** Facing, radians. */
  turn?: number;
  required: boolean;
  /** Sample goes in a container and to the lab; observation is recorded on the spot. */
  mode: 'sample' | 'observe';
  prompt: string;
  /** What the investigator writes down when finding it. */
  fieldNote: string;
  /** What it turns out to mean, shown after lab work. */
  labNote: string;
  leaf?: LeafSpec;
  microscope?: { view: MicroscopeView; finding: string };
  readings?: Reading[];
  /** P(seeing this evidence | cause). Read by the evidence engine. */
  likelihood: Record<CauseId, number>;
  /** Strong enough to cite when making the diagnosis. */
  key: boolean;
}

export interface DiagnosisOption {
  id: CauseId;
  title: string;
  detail: string;
  correct: boolean;
  /** Shown afterwards: why the evidence does or does not fit. */
  feedback: string;
  /** Prior weight in the evidence engine. */
  prior: number;
}

export interface ActionEffect {
  /** Permanently removes this share of the pressure over the simulation. */
  relief: number;
  /** Short-lived boost to growing conditions. */
  boost?: number;
  /** Extra monthly loss to vegetation. */
  harmPlants?: number;
  /** Extra monthly loss to biodiversity. */
  harmLife?: number;
  /** Speeds up plant recovery once conditions allow it. */
  planting?: number;
}

export interface RestorationAction {
  id: string;
  title: string;
  detail: string;
  quality: 'root-cause' | 'supporting' | 'stopgap' | 'ineffective' | 'harmful';
  effect: ActionEffect;
  feedback: string;
}

export interface OutcomeIndicator {
  label: string;
  unit: string;
  from: number;
  to: number;
  normal: [number, number];
  digits?: number;
  /** Simulation variable that drives it. */
  source: 'conditions' | 'plants' | 'life' | 'pressure';
}

export interface InvestigationDef {
  id: LocationId;
  order: number;
  code: string;
  name: string;
  environment: string;
  chapter: string;
  blurb: string;
  objective: string;
  briefing: string[];
  arrival: string;
  /** What Mira says when all the required evidence is in. */
  evidenceReady: string;
  problem: string;
  biome: string;
  affected: { x: number; z: number; r: number };
  start: { x: number; z: number; heading: number };
  evidence: EvidenceDef[];
  diagnoses: DiagnosisOption[];
  actions: RestorationAction[];
  maxActions: number;
  indicators: OutcomeIndicator[];
  outcome: { good: string; partial: string; poor: string };
  /** How this site connects to the wider mystery. */
  thread: { title: string; text: string; linksTo: LocationId[] };
  debrief: { good: string; poor: string };
  facts: string[];
  reflection: string;
  unlockAfter: LocationId | null;
}
