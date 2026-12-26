import * as THREE from 'three';
import type { AvatarConfig } from '../config/player';
import { ball, blend, block, both, cut, egg, grow, limb, meshSdf, mirror, smin, type Sdf, type V3 } from './sdf';

/** Joint positions in the modelling pose. Left is +x, forward is +z. */
export const JOINTS = {
  hips: [0, 0.95, 0], spine: [0, 1.07, 0], chest: [0, 1.22, 0], neck: [0, 1.45, -0.008], head: [0, 1.535, 0.004],
  upperArmL: [0.168, 1.395, -0.005], foreArmL: [0.3, 1.165, -0.012], handL: [0.408, 0.955, 0.022],
  thighL: [0.088, 0.925, 0], shinL: [0.1, 0.505, 0.012], footL: [0.105, 0.09, -0.012],
} satisfies Record<string, V3>;

export type Layer = 'skin' | 'coat' | 'shirt' | 'trousers' | 'boots' | 'sole' | 'hair' | 'pack' | 'accent' | 'leather' | 'metal' | 'eye' | 'hat';

export interface Part {
  layer: Layer;
  geometry: THREE.BufferGeometry;
  /** Fixed to one joint, or blended between nearby joints when absent. */
  rigid?: 'head' | 'chest' | 'hips';
}

const wave = (x: number, y: number, z: number, f: number) => Math.sin(x * f + z * f * 0.7) * Math.sin(y * f * 1.3 - z * f * 0.4) * Math.sin(z * f + y * 0.6 * f);
const folds = (a: Sdf, amount: number, f: number): Sdf => (x, y, z) => a(x, y, z) + amount * 0.6 * wave(x + 0.03 * Math.sin(y * 30), y, z, f);

const EYE: V3 = [0.0345, 1.64, 0.0785];

/** Depth of a shape's front surface at a point on the face. */
function front(f: Sdf, x: number, y: number): number {
  let z = 0.18;
  for (let i = 0; i < 60; i++) {
    const d = f(x, y, z);
    if (d < 0.0002) break;
    z -= Math.max(0.0003, d * 0.7);
  }
  return z;
}

function headShape(): Sdf {
  const skull = egg([0, 1.672, -0.008], [0.09, 0.108, 0.103]);
  const jaw = egg([0, 1.594, 0.026], [0.061, 0.066, 0.066]);
  const chin = ball([0, 1.557, 0.066], 0.021);
  const cheeks = mirror(ball([0.041, 1.609, 0.062], 0.029));
  let f = blend(0.05, skull, jaw, chin, cheeks);
  const browRidge = mirror(limb([0.016, 1.667, 0.085], [0.052, 1.666, 0.071], 0.0085, 0.007));
  f = blend(0.03, f, browRidge);
  f = cut(f, mirror(egg([EYE[0] + 0.001, EYE[1] - 0.001, 0.112], [0.026, 0.016, 0.022])), 0.022);
  // Eyelids wrap the eyeball, then an almond opening is cut through them.
  f = blend(0.014, f, mirror(ball(EYE, 0.0186)));
  const almond: Sdf = (x, y, z) => {
    const ax = Math.abs(x) - EYE[0], ay = y - EYE[1] - ax * 0.12;
    return Math.max(Math.hypot(ax, ay + 0.0135) - 0.0205, Math.hypot(ax, ay - 0.0125) - 0.0212, 0.078 - z);
  };
  f = cut(f, almond, 0.003);
  const nose = blend(0.012, limb([0, 1.652, 0.089], [0, 1.612, 0.111], 0.0068, 0.0108), mirror(ball([0.0088, 1.6065, 0.0985], 0.0068)));
  f = blend(0.016, f, nose);
  // Mouth sits on the surface of the jaw, with a soft upturned corner.
  const m0 = front(f, 0, 1.576), m1 = front(f, 0.022, 1.58);
  const lips = blend(0.005, mirror(limb([0.004, 1.5802, m0 - 0.0032], [0.021, 1.5806, m1 - 0.0036], 0.0046, 0.0022)), mirror(limb([0, 1.5708, m0 - 0.0028], [0.018, 1.5772, m1 - 0.0032], 0.0058, 0.0026)));
  f = blend(0.006, f, lips);
  f = cut(f, blend(0.002, mirror(limb([0, 1.5755, m0 + 0.0034], [0.0165, 1.5775, m1 + 0.0022], 0.0015, 0.0013)), mirror(limb([0.0165, 1.5775, m1 + 0.0022], [0.0258, 1.5822, m1 + 0.0002], 0.0013, 0.0011))), 0.0022);
  const ear = cut(egg([0.0905, 1.638, -0.012], [0.011, 0.029, 0.019]), egg([0.0985, 1.64, -0.004], [0.007, 0.018, 0.01]), 0.008);
  f = blend(0.012, f, mirror(ear));
  return blend(0.035, f, limb([0, 1.45, -0.014], [0, 1.585, -0.012], 0.05, 0.047));
}

function handShape(): Sdf {
  const palm = blend(0.02, limb([0.404, 0.962, 0.02], [0.426, 0.912, 0.03], 0.024, 0.027, 0.72), ball([0.42, 0.93, 0.038], 0.018));
  const fingers: Sdf[] = [];
  for (let i = 0; i < 4; i++) {
    const o = (i - 1.5) * 0.0155;
    const L = [0.05, 0.058, 0.055, 0.043][i];
    const root: V3 = [0.434 - Math.abs(o) * 0.1, 0.898, 0.03 + o];
    const mid: V3 = [root[0] + 0.01, root[1] - L * 0.55, root[2] + o * 0.12];
    const tip: V3 = [root[0] + 0.004, root[1] - L, root[2] + o * 0.12 + 0.004];
    fingers.push(blend(0.006, limb(root, mid, 0.0088, 0.0082), limb(mid, tip, 0.0082, 0.0068)));
  }
  const thumb = blend(0.008, limb([0.41, 0.94, 0.045], [0.415, 0.905, 0.066], 0.012, 0.0095), limb([0.415, 0.905, 0.066], [0.42, 0.88, 0.073], 0.0095, 0.0075));
  const all = blend(0.008, palm, blend(0.0025, ...fingers), thumb);
  return mirror(all);
}

/** Finished surfaces, so changing a hat does not rebuild the boots. */
const cache = new Map<string, Part>();

export function buildBody(cfg: AvatarConfig, step: number): Part[] {
  const w = { slim: 0.93, medium: 1, broad: 1.1 }[cfg.build];
  const parts: Part[] = [];
  let key = '';
  /** Names what the next surfaces depend on. */
  const from = (...deps: (string | number | boolean)[]) => (key = [step, ...deps].join('|'));
  const add = (layer: Layer, f: Sdf, min: V3, max: V3, s = step, rigid?: Part['rigid']) => {
    const id = `${key}|${layer}|${s}|${min.join()}|${max.join()}`;
    let part = cache.get(id);
    if (!part) cache.set(id, (part = { layer, geometry: meshSdf(f, min, max, s), rigid }));
    parts.push(part);
  };
  const both2 = (min: V3, max: V3): [V3, V3] => [[-max[0], min[1], min[2]], max];

  const hatted = cfg.hat !== 'none';
  const head = headShape();
  from('head', hatted);
  add('skin', hatted ? both(head, (_x, y) => y - 1.735, 0.01) : head, [-0.12, 1.42, -0.13], [0.12, 1.8, 0.14], step > 0.025 ? 0.0115 : Math.min(step * 0.52, 0.0078));
  add('skin', handShape(), ...both2([0, 0.82, -0.02], [0.47, 1.0, 0.1]), step * 0.6);

  from('legs', w);
  // Trousers: straight field cut, bunching at the knee and over the boot.
  const leg = blend(0.03, limb([0.086 * w, 0.93, -0.004], [0.1, 0.5, 0.008], 0.094 * w, 0.064 * w), limb([0.1, 0.5, 0.008], [0.105, 0.17, -0.008], 0.064 * w, 0.054 * w), ball([0.1, 0.51, 0.03], 0.05 * w));
  const seat = blend(0.05, egg([0, 0.97, -0.006], [0.142 * w, 0.105, 0.105 * w]), mirror(ball([0.06, 0.92, -0.048], 0.075 * w)));
  let trousers = blend(0.05, seat, mirror(leg));
  const cargo = mirror(block([0.176 * w, 0.7, 0], [0.014, 0.075, 0.05], 0.012));
  trousers = blend(0.014, trousers, cargo);
  trousers = blend(0.01, trousers, mirror(block([0.178 * w, 0.762, 0], [0.018, 0.016, 0.054], 0.007)));
  trousers = folds(trousers, 0.0045, 34);
  trousers = both(trousers, (_x, y) => Math.max(y - 1.04, 0.15 - y), 0.01);
  add('trousers', trousers, ...both2([0, 0.13, -0.17], [0.24, 1.06, 0.15]), step * 1.05);

  from('boots');
  // Boots with a separate rubber sole.
  const boot = blend(0.035, limb([0.105, 0.2, -0.014], [0.107, 0.075, -0.012], 0.063, 0.052), limb([0.107, 0.06, -0.012], [0.116, 0.045, 0.108], 0.05, 0.043, 1), egg([0.116, 0.046, 0.12], [0.05, 0.042, 0.052]));
  const laces: Sdf = (x, y, z) => { const t = (z - 0.03) / 0.07; const band = Math.abs(((t * 4 + 100) % 1) - 0.5) * 0.02; return Math.hypot(Math.max(Math.abs(Math.abs(x) - 0.111) - 0.022, 0), y - (0.118 - (z - 0.03) * 0.62), Math.max(Math.abs(z - 0.055) - 0.04, 0)) - 0.0035 + band; };
  add('boots', both(blend(0.004, mirror(boot), mirror(limb([0.05, 0.2, -0.014], [0.16, 0.2, -0.014], 0.012, 0.012, 1)), laces), (_x, y) => Math.max(0.022 - y, y - 0.225), 0.008), ...both2([0, 0.01, -0.1], [0.19, 0.24, 0.19]), step * 0.85);
  const tread: Sdf = (x, y, z) => Math.max(mirror(grow(boot, 0.007))(x, 0.045, z), Math.abs(y - 0.014) - 0.015 + (Math.sin(z * 260) > 0.2 && y < 0.008 ? 0.006 : 0));
  add('sole', tread, ...both2([0, -0.01, -0.1], [0.19, 0.04, 0.2]), step * 0.85);

  // Torso and sleeves.
  from('coat', cfg.outfit, w);
  const long = cfg.outfit === 'parka';
  const hem = long ? 0.76 : cfg.outfit === 'vest' ? 0.965 : 0.875;
  const torso = blend(0.07, egg([0, 1.285, -0.004], [0.158 * w, 0.17, 0.112 * w]), egg([0, 1.08, 0], [0.136 * w, 0.15, 0.103 * w]), limb([-0.13 * w, 1.405, -0.008], [0.13 * w, 1.405, -0.008], 0.05, 0.05), limb([0, 1.02, -0.002], [0, hem - 0.05, -0.002], 0.128 * w, (long ? 0.166 : 0.142) * w, 0.78));
  const sleeve = (r: number) => blend(0.03, limb([0.155, 1.4, -0.006], [0.3, 1.165, -0.012], 0.064 * r, 0.05 * r), limb([0.3, 1.165, -0.012], [0.396, 0.978, 0.016], 0.05 * r, 0.037 * r));
  const cuffs = mirror(limb([0.388, 0.993, 0.013], [0.398, 0.973, 0.017], 0.041, 0.041));
  const collar: Sdf = (x, y, z) => { const r = Math.hypot(x, (z + 0.008) * 1.02); const open = Math.max(0, z) * 0.55; return Math.hypot(Math.max(Math.abs(y - (1.482 - open)) - 0.028, 0), r - 0.068 - (y - 1.47) * 0.35) - 0.0085; };
  const neckHole: Sdf = (x, y, z) => Math.max(Math.hypot(x, z + 0.006) - 0.058, 1.41 - y);
  const below: Sdf = (_x, y) => hem - y;
  const rough = (f: Sdf) => folds(f, 0.005, 27);
  // Leave a slit down the front so the coat reads as two halves.
  const placket: Sdf = (x, y, z) => Math.max(Math.abs(x - 0.004) - 0.0022, hem - 0.02 - y, y - 1.47, 0.03 - z);
  const pocket = (y: number, h: number) => blend(0.006, mirror(block([0.075, y, 0.106 * w], [0.041, h, 0.012], 0.008)), mirror(block([0.075, y + h - 0.004, 0.112 * w], [0.045, 0.015, 0.0115], 0.006)));
  if (cfg.outfit === 'vest') {
    const shirt = cut(blend(0.035, grow(torso, -0.008), mirror(sleeve(0.92))), neckHole, 0.01);
    add('shirt', both(blend(0.008, rough(shirt), cuffs, collar), (_x, y) => 0.94 - y, 0.008), ...both2([0, 0.93, -0.16], [0.46, 1.54, 0.16]));
    const armhole = mirror(limb([0.15, 1.39, -0.005], [0.34, 1.33, -0.005], 0.079, 0.09));
    const vest = cut(cut(cut(both(grow(torso, 0.009), below, 0.012), armhole, 0.012), (x, y, z) => Math.max(Math.hypot(x, z - 0.03) - 0.062 - Math.max(0, y - 1.32) * 0.35, 1.31 - y), 0.012), placket, 0.004);
    add('coat', folds(blend(0.004, vest, both(pocket(1.09, 0.045), grow(torso, 0.026), 0.004), both(pocket(1.27, 0.032), grow(torso, 0.024), 0.004)), 0.0022, 40), ...both2([0, 0.94, -0.17], [0.23, 1.5, 0.19]));
  } else {
    let coat = blend(0.035, torso, mirror(sleeve(long ? 1.16 : 1.05)));
    coat = rough(coat);
    if (!long) {
      // Belt line pulled in at the waist.
      const y0 = 1.035;
      const base = coat;
      coat = (x, y, z) => base(x, y, z) + 0.011 * Math.exp(-(((y - y0) / 0.022) ** 2));
    } else {
      const base = coat;
      coat = (x, y, z) => base(x, y, z) + 0.004 * Math.max(0, Math.sin(y * 62)) * (Math.abs(x) < 0.2 ? 1 : 0.6);
    }
    coat = cut(both(coat, below, 0.012), placket, 0.004);
    coat = cut(coat, neckHole, 0.012);
    coat = blend(0.005, coat, both(pocket(0.955, 0.052), grow(torso, 0.024), 0.004), both(pocket(1.255, 0.036), grow(torso, 0.021), 0.004), cuffs);
    coat = blend(0.008, coat, collar);
    if (long) coat = blend(0.02, coat, cut(egg([0, 1.475, -0.095], [0.118, 0.072, 0.062]), egg([0, 1.52, -0.075], [0.085, 0.06, 0.05]), 0.015));
    add('coat', coat, ...both2([0, hem - 0.03, -0.2], [0.47, 1.57, 0.18]));
    if (!long) add('leather', (x, y, z) => Math.max(Math.abs(torso(x, y, z) + 0.004) - 0.0085, Math.abs(y - 1.035) - 0.017), ...both2([0, 1.0, -0.15], [0.2, 1.07, 0.15]), step * 0.8);
    if (!long) add('metal', block([0, 1.035, 0.109 * w], [0.021, 0.016, 0.006], 0.004), [-0.03, 1.01, 0.08], [0.03, 1.06, 0.14], 0.0035);
  }
  // A scarf in the accent colour ties the outfit together.
  from('scarf');
  if (cfg.hair !== 'headscarf') {
    const loop: Sdf = (x, y, z) => Math.hypot(Math.hypot(x, (z + 0.004) * 0.95) - 0.064, (y - 1.476 + z * 0.28) * 0.72) - 0.0165 + 0.0016 * Math.sin(Math.atan2(x, z) * 5 + y * 110);
    add('accent', blend(0.014, loop, ball([0.012, 1.452, 0.082], 0.017), limb([0.012, 1.45, 0.086], [0.034, 1.385, 0.112], 0.009, 0.02, 0.4), limb([0.01, 1.45, 0.086], [-0.014, 1.4, 0.11], 0.008, 0.017, 0.4)), [-0.12, 1.29, -0.12], [0.12, 1.53, 0.16], step * 0.85);
  }

  // Hair and hats sit on the skull.
  from('hair', cfg.hair, hatted);
  const skull = egg([0, 1.676, -0.012], [0.094, 0.111, 0.107]);
  const face = egg([0, 1.61, 0.105], [0.079, 0.092, 0.088]);
  const neckline: Sdf = (_x, y, z) => 1.6 - y - Math.max(0, z) * 0.6;
  const strands = (f: Sdf, a: number): Sdf => (x, y, z) => f(x, y, z) + a * Math.sin(Math.atan2(x, z + 0.03) * 24 + Math.sin(y * 30) * 2) + a * 0.8 * Math.sin(Math.atan2(x, z + 0.03) * 51 + y * 40);
  const under = hatted ? 0.55 : 1;
  // Hair stops at the hat band.
  const tuck = (f: Sdf): Sdf => (!hatted ? f : both(f, (_x, y, z) => y - 1.722 - z * 0.07, 0.006));
  const H: [V3, V3] = [[-0.17, 1.38, -0.21], [0.17, 1.86, 0.15]];
  const hs = step * 0.62;
  if (cfg.hair === 'short') {
    const top = blend(0.03, grow(skull, 0.012), limb([-0.05, 1.768, 0.05], [0.045, 1.775, 0.03], 0.03 * under, 0.034 * under), limb([0.02, 1.765, 0.068], [0.06, 1.735, 0.066], 0.02, 0.014));
    add('hair', tuck(strands(both(cut(top, face, 0.012), neckline, 0.02), 0.0032)), ...H, hs, 'head');
  } else if (cfg.hair === 'bob') {
    const shell = blend(0.03, grow(skull, 0.016), mirror(limb([0.08, 1.69, 0.004], [0.086, 1.575, 0.016], 0.032, 0.026)), limb([-0.055, 1.6, -0.075], [0.055, 1.6, -0.075], 0.045, 0.045), limb([-0.045, 1.752, 0.07], [0.055, 1.728, 0.072], 0.02, 0.018));
    add('hair', tuck(strands(cut(both(shell, (_x, y) => 1.548 - y, 0.014), face, 0.012), 0.0034)), ...H, hs, 'head');
  } else if (cfg.hair === 'bun') {
    const bun = blend(0.018, ball([0, 1.8 - (hatted ? 0.13 : 0), -0.085 - (hatted ? 0.03 : 0)], 0.045), limb([0, 1.74, -0.08], [0, 1.78, -0.08], 0.03, 0.03));
    add('hair', tuck(strands(blend(0.012, both(cut(grow(skull, 0.009), face, 0.012), neckline, 0.02), bun, mirror(limb([0.077, 1.69, 0.056], [0.084, 1.6, 0.05], 0.006, 0.003))), 0.0026)), ...H, hs, 'head');
  } else if (cfg.hair === 'curly') {
    const mass = blend(0.05, grow(skull, 0.03 * under + 0.004), mirror(ball([0.082, 1.65, -0.035], 0.05)), ball([0, 1.62, -0.09], 0.062));
    const curls: Sdf = (x, y, z) => mass(x, y, z) + 0.0135 * Math.sin(x * 92 + Math.sin(y * 60)) * Math.sin(y * 88 + 1) * Math.sin(z * 90 + Math.sin(x * 50)) + 0.004 * Math.sin(x * 210) * Math.sin(y * 200) * Math.sin(z * 205);
    add('hair', tuck(both(cut(curls, grow(face, 0.004), 0.01), neckline, 0.02)), ...H, hs, 'head');
  } else {
    // Wrapped headscarf: smooth over the head, draped around the neck and shoulders.
    const wrap = blend(0.045, grow(skull, 0.015), limb([0, 1.6, -0.02], [0, 1.47, -0.008], 0.082, 0.098), mirror(limb([0.045, 1.55, 0.04], [0.03, 1.46, 0.07], 0.034, 0.034)));
    const opening = egg([0, 1.622, 0.112], [0.069, 0.083, 0.082]);
    const drape: Sdf = (x, y, z) => cut(wrap, opening, 0.01)(x, y, z) + 0.0036 * Math.sin((y + Math.abs(x) * 0.8 + z * 0.55) * 95);
    add('accent', cut(drape, grow(head, 0.0015), 0.003), [-0.16, 1.36, -0.16], [0.16, 1.83, 0.17], hs);
  }
  from('face');
  const brow = (x: number, y: number): V3 => [x, y, front(head, x, y) + 0.0004];
  add('hair', mirror(blend(0.004, limb(brow(0.0165, 1.6735), brow(0.036, 1.6775), 0.0027, 0.0029), limb(brow(0.036, 1.6775), brow(0.0555, 1.6705), 0.0029, 0.0014))), [-0.07, 1.655, 0.05], [0.07, 1.695, 0.11], 0.0028, 'head');
  // A dark line along the upper lid gives the eyes their shape.
  const lid = [-0.0165, -0.009, 0, 0.009, 0.0175].map((ax): V3 => {
    const x = EYE[0] + ax, y = EYE[1] + ax * 0.12 - 0.0135 + Math.sqrt(0.0205 ** 2 - ax * ax) + 0.0006;
    return [x, y, front(head, x, y) + 0.0002];
  });
  add('hair', mirror(blend(0.001, ...lid.slice(1).map((q, i) => limb(lid[i], q, 0.0009 + i * 0.00012, 0.001 + i * 0.00015)))), [-0.06, 1.636, 0.05], [0.06, 1.656, 0.105], 0.0015, 'head');
  add('eye', mirror(ball(EYE, 0.0163)), [-0.06, 1.615, 0.055], [0.06, 1.665, 0.105], 0.0036, 'head');

  from('beanie', cfg.hair === 'curly');
  if (cfg.hat === 'beanie') {
    const cap = both(grow(skull, cfg.hair === 'curly' ? 0.03 : 0.024), (_x, y, z) => 1.7 - y - z * 0.12, 0.012);
    const cuff: Sdf = (x, y, z) => Math.hypot(Math.max(Math.abs(y - 1.704 - z * 0.12) - 0.02, 0), skull(x, y, z) - 0.03) - 0.011;
    const knit: Sdf = (x, y, z) => blend(0.008, cap, cuff)(x, y, z) + 0.0022 * Math.sin(Math.atan2(x, z + 0.01) * 44);
    add('accent', knit, [-0.17, 1.64, -0.18], [0.17, 1.86, 0.16], hs, 'head');
  } else if (cfg.hat === 'ranger') {
    const g = new THREE.LatheGeometry([[0.0, 0.128], [0.045, 0.126], [0.078, 0.116], [0.097, 0.092], [0.106, 0.05], [0.112, 0.012], [0.12, 0.002], [0.165, -0.004], [0.198, 0.002], [0.202, 0.006], [0.197, 0.008], [0.165, 0.003], [0.119, 0.01], [0.108, 0.02], [0.1, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 72);
    const band = new THREE.LatheGeometry([[0.109, 0.012], [0.1125, 0.014], [0.1085, 0.04], [0.105, 0.041]].map(([r, y]) => new THREE.Vector2(r, y)), 64);
    for (const geo of [g, band]) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const r = Math.hypot(x, z);
        // Pinched crown, curled brim.
        if (y > 0.06) { y -= 0.02 * Math.exp(-((x / 0.026) ** 2)) * ((y - 0.06) / 0.07); x *= 1 - 0.12 * Math.max(0, z / 0.1) * ((y - 0.06) / 0.07); }
        if (r > 0.125) y += ((Math.abs(x) / 0.2) ** 2) * 0.03 - Math.max(0, z / 0.2) * 0.014;
        p.setXYZ(i, x, y, z * 1.06);
      }
      geo.computeVertexNormals();
      geo.rotateX(-0.07);
      geo.translate(0, 1.708, -0.012);
      geo.deleteAttribute('uv');
      parts.push({ layer: geo === g ? 'hat' : 'accent', geometry: geo, rigid: 'head' });
    }
  }

  // Packs.
  from('pack', cfg.pack, w, cfg.outfit === 'parka');
  const back = -0.118 * w - (cfg.outfit === 'parka' ? 0.018 : 0);
  if (cfg.pack === 'expedition') {
    const bag = blend(0.02, block([0, 1.215, back - 0.085], [0.128, 0.175, 0.066], 0.045), block([0, 1.385, back - 0.083], [0.134, 0.045, 0.076], 0.036), mirror(block([0.143, 1.13, back - 0.08], [0.03, 0.075, 0.046], 0.024)), block([0, 1.15, back - 0.158], [0.086, 0.072, 0.022], 0.02));
    add('pack', folds(bag, 0.0036, 30), [-0.2, 1.0, back - 0.2], [0.2, 1.46, back + 0.02], step, 'chest');
    const roll: Sdf = (x, y, z) => { const r = Math.hypot(y - 1.48, z - back + 0.085); return Math.max(r - 0.056 + 0.002 * Math.sin(Math.atan2(y - 1.48, z - back + 0.085) * 2 + r * 420), Math.abs(x) - 0.17); };
    add('accent', roll, [-0.19, 1.4, back - 0.16], [0.19, 1.56, back], step, 'chest');
    const strapAcross = (x: number): Sdf => (px, y, z) => Math.max(Math.abs(Math.abs(px) - x) - 0.011, Math.abs(blend(0.02, block([0, 1.3, back - 0.083], [0.136, 0.25, 0.078], 0.05))(px, y, z)) - 0.008, back - 0.02 < z ? 1 : -1, 1.09 - y);
    add('leather', strapAcross(0.07), [-0.1, 1.08, back - 0.19], [0.1, 1.58, back], step * 0.8, 'chest');
  } else if (cfg.pack === 'sample-case') {
    add('pack', blend(0.004, block([0, 1.24, back - 0.075], [0.13, 0.17, 0.058], 0.022), ...[-0.06, 0.02, 0.1].map((o) => block([0, 1.24 + o, back - 0.075], [0.134, 0.006, 0.062], 0.004))), [-0.16, 1.04, back - 0.16], [0.16, 1.44, back + 0.01], step * 0.9, 'chest');
    add('accent', block([0, 1.295, back - 0.134], [0.052, 0.034, 0.005], 0.004), [-0.08, 1.24, back - 0.16], [0.08, 1.35, back - 0.11], 0.005, 'chest');
    add('metal', blend(0.004, mirror(block([0.08, 1.413, back - 0.12], [0.016, 0.02, 0.012], 0.004)), limb([-0.035, 1.435, back - 0.075], [0.035, 1.435, back - 0.075], 0.007, 0.007)), [-0.12, 1.37, back - 0.15], [0.12, 1.46, back - 0.04], 0.005, 'chest');
  } else {
    add('pack', folds(blend(0.012, block([0.2 * w, 0.945, -0.02], [0.034, 0.088, 0.112], 0.026), block([0.226 * w, 0.985, -0.02], [0.014, 0.058, 0.116], 0.013)), 0.0024, 40), [0.12, 0.83, -0.16], [0.29, 1.06, 0.12], step * 0.9, 'hips');
    add('metal', block([0.243 * w, 0.935, -0.02], [0.004, 0.012, 0.014], 0.003), [0.22, 0.91, -0.05], [0.27, 0.96, 0.01], 0.004, 'hips');
  }
  // Shoulder straps follow the surface of the coat.
  from('straps', cfg.pack === 'satchel', w, cfg.outfit);
  const cloth = grow(torso, cfg.outfit === 'vest' ? 0.012 : 0.007);
  const line: Sdf = cfg.pack === 'satchel'
    ? (x, y) => Math.abs((x + 0.105) * 0.87 - (1.42 - y) * 0.5) - 0.015
    : (x, y) => Math.max(Math.abs(Math.abs(x) - 0.092 - Math.max(0, 1.3 - y) * 0.16) - 0.017, 1.12 - y);
  add('leather', (x, y, z) => Math.max(Math.abs(cloth(x, y, z)) - 0.0088, line(x, y, z), y < 0.98 ? 1 : -1, cfg.pack !== 'satchel' && z < -0.09 ? 1 : -1), [-0.24, 0.97, -0.17], [0.24, 1.49, 0.17], step * 0.8);
  return parts.filter((p) => p.geometry.attributes.position.count > 0);
}

/** Colour variation painted into the skin: lips, cheeks, nose and ears. */
export function skinTone(x: number, y: number, z: number): [number, number, number] {
  const near = (cx: number, cy: number, cz: number, r: number) => Math.exp(-(((Math.abs(x) - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (r * r)));
  const lips = Math.exp(-((x / 0.021) ** 4 + ((y - 1.5758 - x * x * 9) / 0.009) ** 4)) * (z > 0.075 ? 1 : 0);
  const warm = near(0.045, 1.607, 0.075, 0.026) * 0.5 + near(0, 1.607, 0.112, 0.014) * 0.25 + near(0.095, 1.64, -0.01, 0.025) * 0.5;
  return [1 - lips * 0.12, 1 - lips * 0.42 - warm * 0.2, 1 - lips * 0.4 - warm * 0.22];
}

export { EYE, smin };
