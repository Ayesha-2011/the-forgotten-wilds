import { BRAND } from '../config/branding';

export interface CinematicBeat {
  text: string;
  emphasis?: boolean;
  shot: 'canopy' | 'station' | 'leaf' | 'stream' | 'bare' | 'track';
  seconds: number;
}

export const OPENING: CinematicBeat[] = [
  { shot: 'canopy', seconds: 6.2, text: `For thirty years, the ${BRAND.network} has listened to these places.` },
  { shot: 'stream', seconds: 5.6, text: 'Stations in every valley, counting leaves, rain and birdsong. For most of that time, nothing much changed.' },
  { shot: 'bare', seconds: 5.6, text: 'Then the records began to thin. A species missing here. A bare patch there.' },
  { shot: 'leaf', seconds: 5, text: 'No storm. No fire. No one reason.' },
  { shot: 'station', seconds: 5, text: 'The researchers gave it a name.' },
  { shot: 'track', seconds: 4.6, text: BRAND.phenomenon, emphasis: true },
];

export const FIRST_MESSAGE = [
  'Investigator, we’ve received a new set of environmental reports from the Withering Forest. Several monitoring stations have recorded unusual changes in vegetation and habitat conditions.',
  'We don’t yet know what’s causing them. Your task is to investigate the affected locations, collect evidence and help us understand what’s happening.',
];

export const FINALE = [
  'I have all four of your reports on my wall now, with string between them. It looks like a map of one place, because it is.',
  'The Quieting was never a single thing. It was four ordinary decisions, made by people who each saw only their own part.',
  'We have opened a new archive for this. We are calling it the Living Record, and yours are the first pages in it.',
];
