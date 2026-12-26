import { lerp } from './noise';

/** Red, green and blue from 0 to 1, or 0 to 255 where pictures are written. */
export type Rgb = [number, number, number];

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
