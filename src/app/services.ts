import type { AnalysisService } from '../analysis/service';
import type { AudioSystem } from '../audio/audio';
import type { Engine } from '../render/engine';
import type { Progression } from '../systems/progression';
import type { SaveSystem } from '../systems/save';
import type { Ui } from '../ui/ui';
import type { Input } from '../core/input';

/** What every screen may use. Passed in, so nothing reaches for globals. */
export interface Services {
  engine: Engine;
  saves: SaveSystem;
  progress: Progression;
  audio: AudioSystem;
  ui: Ui;
  input: Input;
  analysis: AnalysisService;
  /** Pictures drawn once at start-up. */
  portraits: { mira: string; player: string };
}
