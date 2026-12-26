import * as THREE from 'three';
import { Avatar } from '../avatar/avatar';
import type { Engine } from '../render/engine';
import { G } from '../render/shared';
import type { AvatarConfig } from '../config/player';

export const MIRA: AvatarConfig = { build: 'slim', skin: 4, hair: 'bun', hairColor: 5, outfit: 'vest', outfitColor: 2, hat: 'none', pack: 'satchel', accentColor: 3 };

/** Photographs a character once and returns the picture. */
export async function portrait(engine: Engine, config: AvatarConfig, backdrop: string): Promise<string> {
  const avatar = new Avatar(config, 0.0115);
  await avatar.ready;
  const size = 256;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(backdrop);
  const key = new THREE.DirectionalLight('#ffe9cc', 2.1);
  key.position.set(1.2, 2.6, 2.2);
  const rim = new THREE.DirectionalLight('#a9ccc4', 1.4);
  rim.position.set(-2, 2.2, -1.4);
  const fill = new THREE.DirectionalLight('#ffe3cf', 0.7);
  fill.position.set(0.3, 0.9, 3);
  scene.add(avatar.group, key, rim, fill, new THREE.HemisphereLight('#cfdcd0', '#8a7560', 1.25));
  for (let i = 0; i < 30; i++) avatar.update(0.05, { speed: 0, turn: 0, crouch: 0, look: new THREE.Vector3(0.35, 1.62, 2) });
  avatar.group.rotation.y = -0.32;
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 10);
  camera.position.set(0.04, 1.68, 1.42);
  camera.lookAt(0, 1.635, 0);
  const target = new THREE.WebGLRenderTarget(size * 2, size * 2, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
  const { renderer } = engine;
  const sun = G.uSunColor.value.clone();
  G.uSunColor.value.set('#ffe9cc').multiplyScalar(0.6);
  const info = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const px = new Uint8Array(size * size * 16);
  renderer.readRenderTargetPixels(target, 0, 0, size * 2, size * 2, px);
  renderer.setRenderTarget(info);
  G.uSunColor.value.copy(sun);
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size * 2, size * 2);
  const row = size * 8;
  // Rows come back upside down.
  for (let y = 0; y < size * 2; y++) img.data.set(px.subarray((size * 2 - 1 - y) * row, (size * 2 - y) * row), y * row);
  g.putImageData(img, 0, 0);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const og = out.getContext('2d')!;
  og.imageSmoothingQuality = 'high';
  og.drawImage(c, 0, 0, size, size);
  target.dispose();
  avatar.dispose();
  return out.toDataURL('image/jpeg', 0.9);
}
