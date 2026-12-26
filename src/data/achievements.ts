export interface AchievementDef {
  id: string;
  title: string;
  how: string;
  glyph: 'compass' | 'jar' | 'soil' | 'bee' | 'plan' | 'web' | 'lens' | 'thread';
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-discovery', title: 'First Field Discovery', how: 'Record your first piece of evidence.', glyph: 'compass' },
  { id: 'evidence-collector', title: 'Evidence Collector', how: 'Find every clue at a location, including the optional ones.', glyph: 'jar' },
  { id: 'soil-specialist', title: 'Soil Specialist', how: 'Correctly explain a problem that began in the soil.', glyph: 'soil' },
  { id: 'biodiversity-observer', title: 'Biodiversity Observer', how: 'Bring the sound back to the Silent Meadow.', glyph: 'bee' },
  { id: 'restoration-strategist', title: 'Restoration Strategist', how: 'Choose a plan that deals only with the root cause.', glyph: 'plan' },
  { id: 'careful-reader', title: 'Careful Reader', how: 'Cite only evidence that supports your diagnosis.', glyph: 'lens' },
  { id: 'connected-picture', title: 'The Connected Picture', how: 'Link two locations in the Living Record.', glyph: 'thread' },
  { id: 'ecosystem-investigator', title: 'Ecosystem Investigator', how: 'Complete all four investigations in the Withering Forest.', glyph: 'web' },
];
