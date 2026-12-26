import type { Quality } from '../config/player';

export interface QualityLevel {
  name: Exclude<Quality, 'auto'>;
  /** Highest device pixel ratio used. */
  pixelRatio: number;
  shadow: number;
  surface: number;
  terrain: number;
  grass: number;
  grassReach: number;
  treeDetail: number;
  /** Share of small plants that are placed. */
  cover: number;
  reflection: number;
  ao: 'off' | 'half' | 'full';
  bloom: boolean;
  shafts: number;
  smaa: boolean;
}

export const QUALITY: Record<Exclude<Quality, 'auto'>, QualityLevel> = {
  low: { name: 'low', pixelRatio: 0.85, shadow: 1024, surface: 512, terrain: 150, grass: 0.22, grassReach: 26, treeDetail: 0.35, cover: 0.45, reflection: 0, ao: 'off', bloom: false, shafts: 0, smaa: false },
  medium: { name: 'medium', pixelRatio: 1, shadow: 2048, surface: 1024, terrain: 220, grass: 0.5, grassReach: 34, treeDetail: 0.65, cover: 0.75, reflection: 384, ao: 'half', bloom: true, shafts: 14, smaa: true },
  high: { name: 'high', pixelRatio: 1.25, shadow: 3072, surface: 1024, terrain: 300, grass: 0.85, grassReach: 44, treeDetail: 1, cover: 1, reflection: 640, ao: 'half', bloom: true, shafts: 22, smaa: true },
  ultra: { name: 'ultra', pixelRatio: 1.75, shadow: 4096, surface: 2048, terrain: 380, grass: 1.3, grassReach: 58, treeDetail: 1.15, cover: 1.2, reflection: 1024, ao: 'full', bloom: true, shafts: 34, smaa: true },
};

/** First guess from the graphics card name. Frame-rate scaling corrects it later. */
export function detectQuality(gl: WebGL2RenderingContext): Exclude<Quality, 'auto'> {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '').toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(name)) return 'low';
  if (/rtx|radeon rx|apple m\d|arc a|geforce gtx 1[06]/.test(name)) return 'high';
  if (/mobile|mali|adreno|powervr|hd graphics|uhd/.test(name)) return 'low';
  return 'medium';
}
