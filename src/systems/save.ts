import type { AnalysisReport } from '../analysis/types';
import { BRAND } from '../config/branding';
import type { LeafClass, LocationId } from '../data/types';
import type { Decision, ScoreCard } from './scoring';

export type Difficulty = 'relaxed' | 'standard' | 'challenge';
export type Quality = 'auto' | 'low' | 'medium' | 'high' | 'ultra';

export const DIFFICULTY: Record<Difficulty, { label: string; seconds: number | null; note: string }> = {
  relaxed: { label: 'Relaxed', seconds: null, note: 'No timer. The analyser ranks every explanation.' },
  standard: { label: 'Standard', seconds: 180, note: 'Three minutes to decide. The analyser shows its two best guesses.' },
  challenge: { label: 'Challenge', seconds: 60, note: 'One minute. The analyser reports signals but names no cause.' },
};

export interface AvatarConfig {
  build: 'slim' | 'medium' | 'broad';
  skin: number;
  hair: 'short' | 'bob' | 'bun' | 'curly' | 'headscarf';
  hairColor: number;
  outfit: 'field-jacket' | 'parka' | 'vest';
  outfitColor: number;
  hat: 'none' | 'ranger' | 'beanie';
  pack: 'expedition' | 'satchel' | 'sample-case';
  accentColor: number;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  build: 'medium', skin: 2, hair: 'bob', hairColor: 1, outfit: 'field-jacket', outfitColor: 0, hat: 'ranger', pack: 'expedition', accentColor: 0,
};

export interface Settings {
  quality: Quality;
  master: number;
  music: number;
  ambience: number;
  effects: number;
  muted: boolean;
  difficulty: Difficulty;
  lookSpeed: number;
  invertY: boolean;
  reducedMotion: boolean;
}

export type Stage = 'field' | 'lab';

export interface ActiveInvestigation {
  locationId: LocationId;
  difficulty: Difficulty;
  stage: Stage;
  collected: string[];
  examined: string[];
  observations: Record<string, LeafClass>;
  analysis: AnalysisReport | null;
  /** Small pictures taken at each clue. */
  photos?: Record<string, string>;
}

export interface InvestigationRecord {
  locationId: LocationId;
  completedAt: number;
  difficulty: Difficulty;
  collected: string[];
  observations: Record<string, LeafClass>;
  analysis: AnalysisReport | null;
  decision: Decision;
  score: ScoreCard;
  grade: 'good' | 'partial' | 'poor';
  attempts: number;
  bestTotal: number;
  /** Everything correct at least once. */
  solved: boolean;
  photos?: Record<string, string>;
  before?: string;
  after?: string;
}

export interface SaveData {
  version: 1;
  avatar: AvatarConfig | null;
  introSeen: boolean;
  finaleSeen: boolean;
  settings: Settings;
  active: ActiveInvestigation | null;
  records: Record<LocationId, InvestigationRecord>;
  achievements: Record<string, number>;
}

export function freshSave(): SaveData {
  return {
    version: 1,
    avatar: null,
    introSeen: false,
    finaleSeen: false,
    settings: { quality: 'auto', master: 0.8, music: 0.6, ambience: 0.8, effects: 0.8, muted: false, difficulty: 'standard', lookSpeed: 1, invertY: false, reducedMotion: false },
    active: null,
    records: {},
    achievements: {},
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class SaveSystem {
  data: SaveData;
  /** False when the browser refuses storage, for example in private windows. */
  persistent = true;

  constructor(private readonly store: Store) {
    this.data = this.read();
  }

  private read(): SaveData {
    const fresh = freshSave();
    try {
      const raw = this.store.getItem(BRAND.storageKey);
      if (!raw) return fresh;
      const saved = JSON.parse(raw) as Partial<SaveData>;
      if (saved.version !== 1) return fresh;
      return { ...fresh, ...saved, avatar: saved.avatar ? { ...DEFAULT_AVATAR, ...saved.avatar } : null, settings: { ...fresh.settings, ...saved.settings } } as SaveData;
    } catch {
      return fresh;
    }
  }

  save(): void {
    try {
      this.store.setItem(BRAND.storageKey, JSON.stringify(this.data));
      this.persistent = true;
    } catch {
      // Most likely full. Photos are the only large part, so try without them.
      try {
        const slim = structuredClone(this.data);
        for (const r of Object.values(slim.records)) {
          delete r.photos;
          delete r.before;
          delete r.after;
        }
        this.store.setItem(BRAND.storageKey, JSON.stringify(slim));
      } catch {
        this.persistent = false;
      }
    }
  }

  reset(): void {
    const { settings } = this.data;
    this.data = { ...freshSave(), settings };
    this.save();
  }
}
