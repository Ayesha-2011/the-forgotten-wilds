/** What a player can choose. Kept apart from saving, so drawing and sound do not depend on storage. */

export type Difficulty = 'relaxed' | 'standard' | 'challenge';
export type Quality = 'auto' | 'lowest' | 'low' | 'medium' | 'high';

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
