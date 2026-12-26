import type { InvestigationDef, LocationId } from '../types';
import { forgottenWetlands } from './forgotten-wetlands';
import { rootValley } from './root-valley';
import { silentMeadow } from './silent-meadow';
import { willowGrove } from './willow-grove';

/** Add a location by writing one data file and listing it here. */
export const INVESTIGATIONS: InvestigationDef[] = [willowGrove, silentMeadow, rootValley, forgottenWetlands];

const byId = new Map(INVESTIGATIONS.map((d) => [d.id, d]));

export function getInvestigation(id: LocationId): InvestigationDef {
  const def = byId.get(id);
  if (!def) throw new Error(`Unknown investigation: ${id}`);
  return def;
}
