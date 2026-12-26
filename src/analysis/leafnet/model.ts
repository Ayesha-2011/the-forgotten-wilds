import { LEAF_CLASSES, type LeafClass } from '../../data/types';
import { NET_SIZE } from '../leaf';

/**
 * LeafNet: a small convolutional network that runs in the browser.
 *
 * Four 3x3 convolutions, global average pooling and one linear layer, about
 * 24,000 weights. It was trained on synthetic leaves (see tools/leafnet), so it
 * recognises the game's leaves and is not a tool for real plants.
 */
export interface PackedModel {
  classes: string[];
  trainedOn: { images: number; validation: number; accuracy: number };
  tensors: { name: string; shape: number[]; scale: number; data: string }[];
}

interface Conv {
  inC: number;
  outC: number;
  w: Float32Array; // outC * inC * 3 * 3
  b: Float32Array;
}

export interface LeafPrediction {
  ranked: { label: LeafClass; p: number }[];
  /** Class activation map for the top class, 0..1, mapSize x mapSize. */
  attention: Float32Array;
  mapSize: number;
  millis: number;
}

export class LeafNet {
  private convs: Conv[] = [];
  private denseW: Float32Array;
  private denseB: Float32Array;
  readonly info: PackedModel['trainedOn'];

  constructor(packed: PackedModel) {
    if (packed.classes.join() !== LEAF_CLASSES.join()) throw new Error('LeafNet classes do not match the game');
    const get = (name: string) => {
      const t = packed.tensors.find((x) => x.name === name);
      if (!t) throw new Error(`LeafNet tensor missing: ${name}`);
      return { shape: t.shape, data: unpack(t.data, t.scale) };
    };
    for (let i = 0; i < 4; i++) {
      const w = get(`conv${i}.weight`);
      this.convs.push({ outC: w.shape[0], inC: w.shape[1], w: w.data, b: get(`conv${i}.bias`).data });
    }
    this.denseW = get('head.weight').data;
    this.denseB = get('head.bias').data;
    this.info = packed.trainedOn;
  }

  /** Raw class scores and the last feature maps. Exposed for the parity test. */
  forward(input: Float32Array): { logits: Float32Array; maps: Float32Array; size: number; channels: number } {
    let size = NET_SIZE;
    let channels = 3;
    let x = new Float32Array(channels * size * size);
    for (let i = 0; i < size * size; i++) for (let c = 0; c < 3; c++) x[c * size * size + i] = (input[i * 3 + c] - 0.5) * 2;
    this.convs.forEach((conv, layer) => {
      x = convRelu(x, size, conv);
      channels = conv.outC;
      if (layer < 3) {
        x = maxPool(x, size, channels);
        size /= 2;
      }
    });
    const n = LEAF_CLASSES.length;
    const area = size * size;
    const pooled = new Float32Array(channels);
    for (let c = 0; c < channels; c++) {
      let sum = 0;
      for (let i = 0; i < area; i++) sum += x[c * area + i];
      pooled[c] = sum / area;
    }
    const logits = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      let sum = this.denseB[k];
      for (let c = 0; c < channels; c++) sum += this.denseW[k * channels + c] * pooled[c];
      logits[k] = sum;
    }
    return { logits, maps: x, size, channels };
  }

  predict(input: Float32Array): LeafPrediction {
    const started = performance.now();
    const { logits, maps, size, channels } = this.forward(input);
    const max = Math.max(...logits);
    const exp = Array.from(logits, (v) => Math.exp(v - max));
    const total = exp.reduce((a, b) => a + b, 0);
    const ranked = LEAF_CLASSES.map((label, i) => ({ label, p: exp[i] / total, i })).sort((a, b) => b.p - a.p);

    // Because pooling is a plain average, each class score is a weighted sum of
    // the feature maps. Undoing the average shows where the score came from.
    const top = ranked[0].i;
    const area = size * size;
    const attention = new Float32Array(area);
    for (let c = 0; c < channels; c++) {
      const w = this.denseW[top * channels + c];
      for (let i = 0; i < area; i++) attention[i] += w * maps[c * area + i];
    }
    const lo = Math.min(...attention);
    const hi = Math.max(...attention);
    for (let i = 0; i < area; i++) attention[i] = hi > lo ? (attention[i] - lo) / (hi - lo) : 0;
    return { ranked: ranked.map(({ label, p }) => ({ label, p })), attention, mapSize: size, millis: performance.now() - started };
  }
}

function convRelu(x: Float32Array, size: number, { inC, outC, w, b }: Conv): Float32Array<ArrayBuffer> {
  const area = size * size;
  const out = new Float32Array(outC * area);
  for (let o = 0; o < outC; o++) {
    const oBase = o * area;
    for (let c = 0; c < inC; c++) {
      const iBase = c * area;
      const wBase = (o * inC + c) * 9;
      for (let ky = -1; ky <= 1; ky++) {
        const y0 = Math.max(0, -ky);
        const y1 = Math.min(size, size - ky);
        for (let kx = -1; kx <= 1; kx++) {
          const weight = w[wBase + (ky + 1) * 3 + kx + 1];
          const x0 = Math.max(0, -kx);
          const x1 = Math.min(size, size - kx);
          for (let y = y0; y < y1; y++) {
            const src = iBase + (y + ky) * size + kx;
            const dst = oBase + y * size;
            for (let i = x0; i < x1; i++) out[dst + i] += weight * x[src + i];
          }
        }
      }
    }
    for (let i = 0; i < area; i++) {
      const v = out[oBase + i] + b[o];
      out[oBase + i] = v > 0 ? v : 0;
    }
  }
  return out;
}

function maxPool(x: Float32Array, size: number, channels: number): Float32Array<ArrayBuffer> {
  const half = size / 2;
  const out = new Float32Array(channels * half * half);
  for (let c = 0; c < channels; c++) {
    const src = c * size * size;
    const dst = c * half * half;
    for (let y = 0; y < half; y++) {
      for (let i = 0; i < half; i++) {
        const a = src + y * 2 * size + i * 2;
        out[dst + y * half + i] = Math.max(x[a], x[a + 1], x[a + size], x[a + size + 1]);
      }
    }
  }
  return out;
}

/** Weights are stored as base64 little-endian int16 with one scale per tensor. */
function unpack(base64: string, scale: number): Float32Array {
  const raw = atob(base64);
  const out = new Float32Array(raw.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
    out[i] = ((v << 16) >> 16) * scale;
  }
  return out;
}
