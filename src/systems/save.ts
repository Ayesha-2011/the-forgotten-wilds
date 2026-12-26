import type { AnalysisReport } from '../analysis/types';
import { BRAND } from '../config/branding';
import { DEFAULT_AVATAR, type AvatarConfig, type Difficulty, type Settings } from '../config/player';
import type { LeafClass, LocationId } from '../data/types';
import type { Decision, ScoreCard } from './scoring';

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
