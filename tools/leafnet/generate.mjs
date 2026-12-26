// Renders the synthetic training set with the game's own leaf painter.
// Usage: node tools/leafnet/generate.mjs <images> <seed> <output file>
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const [count, seed, file] = [Number(process.argv[2] ?? 1000), Number(process.argv[3] ?? 1), process.argv[4] ?? 'leaves.bin'];
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { renderLeaf, toNetInput, NET_SIZE } = await vite.ssrLoadModule('/src/analysis/leaf.ts');
const { Rng } = await vite.ssrLoadModule('/src/core/rng.ts');
const { LEAF_CLASSES } = await vite.ssrLoadModule('/src/data/types.ts');

const rng = new Rng(seed);
const species = ['willow', 'knapweed', 'oak', 'pondweed'];
const record = NET_SIZE * NET_SIZE * 3 + 1;
const out = Buffer.alloc(count * record);
for (let n = 0; n < count; n++) {
  const label = n % LEAF_CLASSES.length;
  // Seeds above 1,000,000 are never used by the game's own specimens.
  const spec = { species: rng.pick(species), symptom: LEAF_CLASSES[label], severity: rng.range(0.3, 1), seed: 1_000_000 + rng.int(0, 2_000_000_000) };
  const shade = rng.range(150, 245);
  const light = rng.range(0.72, 1.15);
  const image = renderLeaf(spec, 128, {
    angle: rng.range(-Math.PI, Math.PI), dx: rng.range(-0.06, 0.06), dy: rng.range(-0.06, 0.06), zoom: rng.range(0.8, 1.12),
    background: [shade + rng.range(-10, 10), shade + rng.range(-10, 10), shade + rng.range(-18, 6)],
    light: [light * rng.range(0.94, 1.06), light, light * rng.range(0.92, 1.06)],
  });
  const input = toNetInput(image, 128);
  const noise = rng.range(0, 0.03);
  const base = n * record;
  for (let i = 0; i < input.length; i++) out[base + i] = Math.max(0, Math.min(255, Math.round((input[i] + rng.gauss() * noise) * 255)));
  out[base + record - 1] = label;
}
writeFileSync(file, out);
await vite.close();
console.log(`${count} leaves -> ${file}`);
