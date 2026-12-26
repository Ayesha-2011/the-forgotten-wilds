import type { Quality } from '../config/player';

export type QualityName = Exclude<Quality, 'auto'>;

export interface QualityLevel {
  name: QualityName;
  /** Highest device pixel ratio used, and the most pixels drawn at once. */
  pixelRatio: number;
  pixels: number;
  /** Shadow map width, 0 for none. */
  shadow: number;
  /** Ground cells across each 32 m tile. */
  terrain: number;
  /** Tufts for each square metre, and how far away they are drawn. */
  grass: number;
  grassReach: number;
  /** Blades in a tuft. */
  blades: number;
  /** Smoothness of tree crowns and rocks. */
  detail: 0 | 1 | 2;
  /** Leafy twigs on trees. At 0 their crowns are smooth shapes, which any device can draw. */
  leaves: number;
  /** Share of the woods beyond the walking area, and the size of the figure's smallest facets. */
  woods: number;
  figure: number;
  /** Share of small plants that are placed. */
  cover: number;
  /** Pollen, leaves, mist and butterflies. */
  life: number;
}

export const QUALITY: Record<QualityName, QualityLevel> = {
  lowest: { name: 'lowest', pixelRatio: 1, pixels: 230_000, shadow: 0, terrain: 24, grass: 2, grassReach: 17, blades: 3, detail: 0, leaves: 0, woods: 0.5, figure: 0.028, cover: 0.3, life: 0.25 },
  low: { name: 'low', pixelRatio: 1, pixels: 1_000_000, shadow: 1024, terrain: 32, grass: 6, grassReach: 26, blades: 4, detail: 1, leaves: 0.5, woods: 0.75, figure: 0.021, cover: 0.55, life: 0.6 },
  medium: { name: 'medium', pixelRatio: 1.5, pixels: 2_100_000, shadow: 2048, terrain: 48, grass: 14, grassReach: 34, blades: 5, detail: 1, leaves: 0.8, woods: 1, figure: 0.017, cover: 0.85, life: 1 },
  high: { name: 'high', pixelRatio: 2, pixels: 3_700_000, shadow: 4096, terrain: 48, grass: 24, grassReach: 44, blades: 5, detail: 2, leaves: 1, woods: 1, figure: 0.017, cover: 1, life: 1 },
};

const graphicsName = (gl: WebGL2RenderingContext) => {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).toLowerCase();
};

const SOFTWARE = /swiftshader|llvmpipe|software|basic render/;

/** True when the browser draws without help from any graphics chip, often because of a setting. */
export const drawsWithoutGraphicsCard = (gl: WebGL2RenderingContext): boolean => SOFTWARE.test(graphicsName(gl));

/** First guess from the graphics card. The engine corrects it from the measured frame rate. */
export function detectQuality(): QualityName {
  const probe = (strict: boolean) => document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: strict }) as WebGL2RenderingContext | null;
  const gl = probe(true);
  if (!gl) return 'lowest'; // The browser is drawing without a graphics card.
  const name = graphicsName(gl);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (SOFTWARE.test(name)) return 'lowest';
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!touch && /rtx|radeon rx|radeon pro|apple m\d|arc\(tm\) a|arc a|geforce gtx/.test(name)) return 'high';
  if (/adreno.{0,8}[3-6]\d\d|mali-(g[3-6]|t)|powervr|hd graphics [2-5]|hd graphics$/.test(name)) return 'low';
  return touch ? 'low' : 'medium';
}
