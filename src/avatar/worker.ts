import type { AvatarConfig } from '../config/player';
import { buildBody, skinTone, type Layer } from './body';
import { weigh } from './rig';

export interface AvatarRequest {
  id: number;
  config: AvatarConfig;
  step: number;
}

export interface MeshData {
  layer: Layer;
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
  skinIndex: Uint16Array<ArrayBuffer>;
  skinWeight: Float32Array<ArrayBuffer>;
  color?: Float32Array<ArrayBuffer>;
}

export interface AvatarReply {
  id: number;
  parts: MeshData[];
}

addEventListener('message', (e: MessageEvent<AvatarRequest>) => {
  const { id, config, step } = e.data;
  const parts = buildBody(config, step).map((part): MeshData => {
    const g = part.geometry;
    if (!g.attributes.skinIndex) weigh(g, part.rigid);
    const p = g.attributes.position;
    let color: Float32Array<ArrayBuffer> | undefined;
    if (part.layer === 'skin') {
      color = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) color.set(skinTone(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
    }
    // Copies go to the page; the originals stay here for the next change.
    const copy = (name: string) => new Float32Array(g.attributes[name].array);
    return { layer: part.layer, position: copy('position'), normal: copy('normal'), index: new Uint32Array(g.index!.array), skinIndex: new Uint16Array(g.attributes.skinIndex.array), skinWeight: copy('skinWeight'), color };
  });
  const buffers = parts.flatMap((p) => [p.position, p.normal, p.index, p.skinIndex, p.skinWeight, ...(p.color ? [p.color] : [])].map((a) => a.buffer));
  postMessage({ id, parts } satisfies AvatarReply, { transfer: buffers });
});
