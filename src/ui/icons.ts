import { svg } from '../core/dom';
import type { EvidenceKind } from '../data/types';

const line = (d: string) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;

const ART = {
  notebook: line('M6 3.5h11.5a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6zM6 3.5v17M9.5 8h6M9.5 11.5h6M4 7h3M4 12h3M4 17h3'),
  case: line('M4 8.5h16v10.5H4zM9 8.5V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2.5M4 13h16M12 11.7v2.6'),
  pause: line('M9 5.5v13M15 5.5v13'),
  survey: '<circle cx="12" cy="12" r="2" fill="currentColor"/>' + line('M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14'),
  lab: line('M9.5 4h5M10.5 4v6L5.8 18.2A1.2 1.2 0 0 0 6.9 20h10.2a1.2 1.2 0 0 0 1.1-1.8L13.5 10V4M8 15h8'),
  back: line('M14.5 5.5L8 12l6.5 6.5'),
  close: line('M6.5 6.5l11 11M17.5 6.5l-11 11'),
  tick: line('M5 12.5l4.5 4.5L19 7.5'),
  lock: line('M6.5 11h11v8.5h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3'),
  plant: line('M12 20.5V11M12 13c-5 0-7-3-7-7.5 4.8 0 7 2.6 7 7.500M12 11c0-4 2-6.500 6.500-6.500C18.500 8.800 16.500 11 12 11'),
  soil: line('M8 3.500h8v17H8zM8 8h8M8 13h8M10.500 10.500h.01M13.500 15.500h.01M10.500 17.500h.01'),
  water: line('M12 3.500c3.600 4.600 5.500 7.500 5.500 10.300a5.500 5.500 0 0 1-11 0C6.500 11 8.400 8.100 12 3.500M9.300 14a2.800 2.800 0 0 0 2.200 2.700'),
  habitat: line('M3.500 19.500h17M6 19.500l4-9 3 6 2-3.500 3.500 6.500M15.500 6.500a1.800 1.800 0 1 0 .01 0'),
  compass: line('M12 3.500a8.500 8.500 0 1 0 .01 0M15.500 8.500l-2 5-5 2 2-5z'),
  jar: line('M8 7.500h8c1 1 1.500 2 1.500 3.500v7.500a1.500 1.500 0 0 1-1.500 1.500H8a1.500 1.500 0 0 1-1.500-1.500V11c0-1.500.5-2.500 1.500-3.500M8.500 4.500h7v3h-7M6.500 14h11'),
  bee: line('M12 9c2.200 0 3.200 1.800 3.200 4.500S14 19 12 19.500c-2-.5-3.200-3.300-3.200-6S9.800 9 12 9M9 13h6M9.200 16h5.600M10.800 9L9.500 6.500M13.200 9l1.300-2.500M9 11C6 11 4 9.500 4 7.700 6.500 7.200 8.500 8.500 9.700 10M15 11c3 0 5-1.500 5-3.300-2.500-.5-4.500.8-5.700 2.300'),
  plan: line('M4.500 5.500h15v13h-15zM8 14l3-4 2.500 2.500L16.500 9M4.500 9H7'),
  web: line('M12 4v16M5 8l14 8M19 8L5 16M12 7.500l4 2.300v4.500l-4 2.200-4-2.200V9.800z'),
  lens: line('M10.500 4.500a6 6 0 1 0 .01 0M15 15l5 5M8 10.500h5'),
  thread: line('M5 6.500a1.500 1.500 0 1 0 .01 0M19 14.500a1.500 1.500 0 1 0 .01 0M6.500 8c3 .5 9-1 9 2.500s-8 2-8 5 6 3 10 1.500'),
  walk: line('M12 4a1.500 1.500 0 1 0 .01 0M12 8.500l-2.500 5L12 16v4.500M12 8.500l3 3 2.500.5M9.500 13.500L7 20M12 8.500L8 10l-1 3'),
} as const;

export type IconName = keyof typeof ART;
export const icon = (name: IconName, cls = '') => svg('0 0 24 24', ART[name], `icon ${cls}`);
export const KIND_ICON: Record<EvidenceKind, IconName> = { plant: 'plant', soil: 'soil', water: 'water', habitat: 'habitat' };
export const KIND_LABEL: Record<EvidenceKind, string> = { plant: 'Plant', soil: 'Soil', water: 'Water', habitat: 'Site record' };
