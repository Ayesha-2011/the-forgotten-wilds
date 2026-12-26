import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { damp, smoothstep } from '../core/noise';
import { Rng } from '../core/rng';
import type { EvidenceDef, InvestigationDef } from '../data/types';
import type { Grade } from '../render/effects';
import type { Engine, View } from '../render/engine';
import { disposeTree, G } from '../render/shared';
import { leafImage } from '../ui/art';
import { Kit, printed } from '../world/kit';

export type Station = 'desk' | 'microscope' | 'analyser' | 'computer' | 'board' | 'notebook';

const SHOTS: Record<Station, { eye: [number, number, number]; look: [number, number, number]; fov: number }> = {
  desk: { eye: [0, 1.36, 1.02], look: [0.02, 1.0, -0.3], fov: 56 },
  microscope: { eye: [-0.46, 1.28, 0.4], look: [-0.46, 0.98, -0.12], fov: 44 },
  analyser: { eye: [0.3, 1.16, 0.5], look: [0.28, 0.9, -0.14], fov: 42 },
  computer: { eye: [0.98, 1.2, 0.42], look: [1.02, 1.07, -0.2], fov: 46 },
  board: { eye: [0.62, 1.56, 0.32], look: [0.62, 1.66, -0.62], fov: 54 },
  notebook: { eye: [-0.08, 1.24, 0.62], look: [-0.08, 0.77, 0.27], fov: 44 },
};

/** The workstation the investigator sits at, seen through their eyes. */
export class LabScene implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(56, 1, 0.03, 40);
  readonly grade: Grade = { exposure: 1.02, saturation: 1.02, contrast: 1.08, shadows: '#7c8480', highlights: '#8a8478', vignette: 0.42 };
  readonly ao = { radius: 0.22, intensity: 2.2 };
  station: Station = 'desk';
  private readonly targets = new Map<THREE.Object3D, Station>();
  private readonly look = new THREE.Vector3(...SHOTS.desk.look);
  private readonly eye = new THREE.Vector3(...SHOTS.desk.eye);
  private readonly sway = new THREE.Vector2();
  readonly pointer = new THREE.Vector2();
  private readonly ray = new THREE.Raycaster();
  private hovered: THREE.Object3D | null = null;
  private readonly screen: THREE.CanvasTexture;
  private readonly display: THREE.CanvasTexture;
  private readonly glow: THREE.PointLight;
  private readonly spin: THREE.Object3D[] = [];
  private readonly env: THREE.Texture;
  private readonly k = new Kit();

  constructor(engine: Engine, private readonly def: InvestigationDef, collected: EvidenceDef[], photos: Record<string, string>, outside: string | null) {
    const pmrem = new THREE.PMREMGenerator(engine.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.26;
    this.screen = printed(960, 600, (g, w, h) => this.drawScreen(g, w, h, 0));
    this.display = printed(320, 160, (g, w, h) => this.drawDisplay(g, w, h, 'READY'));
    this.room(outside, engine.quality.shadow);
    this.bench();
    this.microscope();
    this.analyser();
    this.computer();
    this.board(collected, photos);
    this.notebook();
    this.samples(collected, photos);
    this.shelf();
    this.glow = new THREE.PointLight('#a8d6c4', 0.35, 1.6, 2);
    this.glow.position.set(1.0, 1.15, 0.1);
    this.scene.add(this.glow);
    this.camera.position.copy(this.eye);
  }

  enter(): void {
    G.uFog.value.set(0, 0, 0, 0);
    G.uSunDir.value.set(-0.5, 0.55, -0.66).normalize();
    G.uSunColor.value.set('#ffe6bd');
    G.uPulse.value.w = 0;
  }

  // ---- building ----------------------------------------------------------

  private room(outside: string | null, shadow: number): void {
    const { k, scene } = this;
    const plaster = k.mat('#8f9a8a', { rough: 0.95, finish: 'plaster' });
    const wood = k.mat('#6d5237', { rough: 0.7, finish: 'wood' });
    // Wall with a window opening to the left of the bench.
    const wall = (w: number, h: number, x: number, y: number) => k.box(w, h, 0.12, plaster, [x, y, -0.72], undefined, 0.004);
    const add = (...o: THREE.Object3D[]) => scene.add(...o);
    add(wall(1.6, 3, -2.62, 1.5), wall(1.86, 1.12, -0.9, 0.56), wall(1.86, 0.5, -0.9, 2.75), wall(3.2, 3, 1.62, 1.5));
    add(k.mesh(new THREE.PlaneGeometry(8, 6), k.mat('#4e4032', { rough: 0.85, finish: 'wood' }), [0, 0, 1.6], [-Math.PI / 2, 0, 0]));
    add(k.box(0.12, 3, 5, plaster, [-3.1, 1.5, 1.6]), k.box(0.12, 3, 5, plaster, [3.1, 1.5, 1.6]), k.box(6.4, 0.1, 5, k.mat('#a5a594', { rough: 1 }), [0, 3, 1.6]));
    const frame = (w: number, h: number, x: number, y: number) => k.box(w, h, 0.17, wood, [x, y, -0.7]);
    add(frame(1.98, 0.07, -0.9, 1.12), frame(1.98, 0.07, -0.9, 2.5), frame(0.07, 1.44, -1.83, 1.81), frame(0.07, 1.44, 0.03, 1.81), frame(0.035, 1.38, -0.9, 1.81), frame(1.86, 0.03, -0.9, 1.98));
    add(k.box(2.1, 0.035, 0.26, wood, [-0.9, 1.105, -0.6]));
    // The site itself, seen through the glass.
    const view = new THREE.PlaneGeometry(5.2, 3.2);
    const mat = new THREE.MeshBasicMaterial({ color: '#b9c9b4' });
    if (outside) new THREE.TextureLoader().load(outside, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      mat.map = t;
      mat.color.set('#ffffff').multiplyScalar(1.35);
      mat.needsUpdate = true;
    });
    add(k.mesh(view, mat, [-1.1, 1.75, -2.4]));

    const sun = new THREE.DirectionalLight('#ffe6bd', 3.1);
    sun.position.set(-2.5, 3.1, -3.4);
    sun.target.position.set(0.1, 0.75, 0.2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(Math.min(2048, shadow));
    Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2, bottom: -2, near: 0.5, far: 8 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.012;
    sun.shadow.radius = 3;
    const fill = new THREE.HemisphereLight('#c9d8cc', '#5b4836', 0.62);
    scene.add(sun, sun.target, fill);
    // Light fittings that match the sources.
    const lamp = new THREE.SpotLight('#ffcf8c', 5.2, 3.2, 0.72, 0.65, 1.7);
    lamp.position.set(0.6, 1.62, -0.28);
    lamp.target.position.set(0.05, 0.76, 0.18);
    lamp.castShadow = shadow > 1024;
    lamp.shadow.mapSize.setScalar(1024);
    lamp.shadow.bias = -0.0006;
    scene.add(lamp, lamp.target);
    const brass = k.mat('#a98b52', { metal: 0.85, rough: 0.35, finish: 'metal' });
    add(k.cyl(0.075, 0.07, 0.02, brass, [0.72, 0.77, -0.42]), k.tube([[0.72, 0.77, -0.42], [0.73, 1.1, -0.46], [0.74, 1.45, -0.44], [0.68, 1.66, -0.36], [0.61, 1.67, -0.29]], 0.009, brass));
    const shade = k.lathe([[0.02, 0.1], [0.045, 0.095], [0.1, 0], [0.097, -0.004], [0.04, 0.088]], k.mat('#3f5648', { rough: 0.45, metal: 0.2, double: true }), [0.6, 1.6, -0.28], [0.42, 0, 0.12]);
    add(shade, k.ball(0.026, k.mat('#fff0cf', { emissive: '#ffd999', glow: 5 }), [0.6, 1.62, -0.275]));
  }

  private bench(): void {
    const { k, scene } = this;
    const top = k.mat('#8b6844', { rough: 0.52, finish: 'wood' });
    const dark = k.mat('#5b432c', { rough: 0.7, finish: 'wood' });
    // Boards run along the bench.
    for (let i = 0; i < 4; i++) scene.add(k.box(3.3, 0.045, 0.262, top, [0.1, 0.738, -0.44 + i * 0.265], undefined, 0.006));
    scene.add(k.box(3.3, 0.14, 0.03, dark, [0.1, 0.65, 0.47]), k.box(0.08, 0.7, 0.8, dark, [-1.5, 0.35, 0]), k.box(0.08, 0.7, 0.8, dark, [1.7, 0.35, 0]));
    scene.add(k.box(0.86, 0.006, 0.5, k.mat('#46574a', { rough: 0.95, finish: 'cloth' }), [-0.5, 0.764, 0.1], undefined, 0.002));
  }

  private microscope(): void {
    const { k } = this;
    const black = k.mat('#23272a', { rough: 0.36, metal: 0.4 });
    const cream = k.mat('#d9d4c2', { rough: 0.42, metal: 0.1 });
    const steel = k.mat('#c3c8c8', { rough: 0.22, metal: 0.95, finish: 'metal' });
    const glass = k.mat('#203038', { rough: 0.05, metal: 0.3 });
    const g = k.group(
      k.box(0.17, 0.035, 0.24, cream, [0, 0.0175, 0], undefined, 0.016), k.box(0.13, 0.014, 0.19, black, [0, 0.04, 0.005], undefined, 0.006),
      k.box(0.055, 0.27, 0.06, cream, [0, 0.17, -0.085], [0.07, 0, 0], 0.024), k.box(0.052, 0.07, 0.14, cream, [0, 0.31, -0.055], [0.05, 0, 0], 0.024),
      k.box(0.125, 0.012, 0.125, black, [0, 0.135, 0.01], undefined, 0.004), k.cyl(0.026, 0.03, 0.05, black, [0, 0.105, 0.01]),
      k.cyl(0.03, 0.026, 0.02, black, [0, 0.052, 0.01]), k.ball(0.021, k.mat('#fff6dc', { emissive: '#ffeec0', glow: 3.2 }), [0, 0.06, 0.01], 0.4),
      k.box(0.075, 0.002, 0.026, k.mat('#dfeceb', { rough: 0.05, opacity: 0.55 }), [0, 0.1425, 0.01], undefined, 0.001),
      k.cyl(0.036, 0.036, 0.022, black, [0, 0.268, 0.01], [0.16, 0, 0]),
    );
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09 + 1.57;
      const o = k.group(k.cyl(0.0085, 0.013, 0.045, steel, [0, -0.028, 0]), k.cyl(0.0132, 0.0132, 0.005, k.mat(['#c94f36', '#d8b13d', '#4d86a8'][i]), [0, -0.012, 0]), k.cyl(0.0055, 0.0085, 0.012, black, [0, -0.054, 0]));
      o.position.set(Math.cos(a) * 0.02, 0.258, 0.01 + Math.sin(a) * 0.02);
      o.rotation.set(-Math.sin(a) * 0.24 + 0.1, 0, Math.cos(a) * 0.24);
      g.add(o);
    }
    for (const s of [-1, 1]) {
      g.add(k.cyl(0.018, 0.017, 0.1, black, [s * 0.031, 0.375, 0.02], [0.72, 0, 0]), k.cyl(0.0205, 0.0205, 0.03, steel, [s * 0.031, 0.412, 0.053], [0.72, 0, 0]), k.cyl(0.0145, 0.0145, 0.003, glass, [s * 0.031, 0.4245, 0.064], [0.72, 0, 0]));
      const knob = k.group(k.cyl(0.029, 0.029, 0.022, black, [0, 0, 0], [0, 0, 1.57]), k.cyl(0.017, 0.017, 0.036, steel, [s * 0.008, 0, 0], [0, 0, 1.57]));
      knob.position.set(s * 0.042, 0.095, -0.075);
      this.spin.push(knob);
      g.add(knob);
    }
    g.add(k.box(0.09, 0.045, 0.06, cream, [0, 0.34, -0.005], [0.3, 0, 0], 0.018), k.box(0.012, 0.004, 0.09, steel, [0.048, 0.143, 0.01]), k.box(0.012, 0.004, 0.09, steel, [-0.048, 0.143, 0.01]));
    g.position.set(-0.46, 0.768, -0.12);
    g.rotation.y = 0.12;
    this.add(g, 'microscope');
  }

  private analyser(): void {
    const { k } = this;
    const shell = k.mat('#b9b9a8', { rough: 0.55, finish: 'paint' });
    const dark = k.mat('#2c3331', { rough: 0.5 });
    const steel = k.mat('#c6cac8', { rough: 0.25, metal: 0.9, finish: 'metal' });
    const face = k.mesh(new THREE.PlaneGeometry(0.17, 0.085), new THREE.MeshStandardMaterial({ map: this.display, emissiveMap: this.display, emissive: '#ffffff', emissiveIntensity: 1.1, roughness: 0.3 }), [-0.04, 0.135, 0.0715], [-0.32, 0, 0]);
    const g = k.group(
      k.box(0.34, 0.09, 0.22, shell, [0, 0.045, 0], undefined, 0.014), k.box(0.32, 0.13, 0.035, shell, [0, 0.13, 0.045], [-0.32, 0, 0], 0.012), face,
      k.cyl(0.03, 0.03, 0.02, dark, [0.105, 0.096, -0.045]), k.cyl(0.024, 0.024, 0.065, k.mat('#cfe3df', { rough: 0.06, opacity: 0.42 }), [0.105, 0.13, -0.045]),
      k.cyl(0.0215, 0.0215, 0.032, k.mat('#6b4c2e', { finish: 'soil', rough: 1 }), [0.105, 0.115, -0.045]),
      k.tube([[0.03, 0.09, -0.07], [0.03, 0.24, -0.08], [0.09, 0.27, -0.05], [0.105, 0.2, -0.045]], 0.004, dark), k.cyl(0.004, 0.006, 0.09, steel, [0.105, 0.165, -0.045]),
    );
    for (let i = 0; i < 3; i++) g.add(k.cyl(0.013, 0.012, 0.012, i ? dark : k.mat('#a4532f', { rough: 0.5 }), [0.083 + i * 0.034, 0.133, 0.064], [1.25, 0, 0]));
    g.position.set(0.27, 0.762, -0.2);
    g.rotation.y = -0.1;
    this.add(g, 'analyser');
  }

  private computer(): void {
    const { k } = this;
    const shell = k.mat('#3a413e', { rough: 0.5, finish: 'paint' });
    const face = k.mesh(new THREE.PlaneGeometry(0.6, 0.375), new THREE.MeshStandardMaterial({ map: this.screen, emissiveMap: this.screen, emissive: '#ffffff', emissiveIntensity: 0.85, roughness: 0.25 }), [0, 0.3, 0.0165]);
    const g = k.group(k.box(0.65, 0.43, 0.03, shell, [0, 0.3, 0], undefined, 0.014), face, k.box(0.05, 0.16, 0.03, shell, [0, 0.1, -0.03]), k.box(0.24, 0.014, 0.17, shell, [0, 0.008, -0.01], undefined, 0.007));
    const board = k.group(k.box(0.42, 0.016, 0.14, shell, [0, 0.008, 0], [0.04, 0, 0], 0.008));
    const key = k.mat('#c8c5b4', { rough: 0.7 });
    const keys = new THREE.InstancedMesh(k.box(0.0225, 0.008, 0.0225, key, undefined, undefined, 0.003).geometry, key, 70);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 70; i++) keys.setMatrixAt(i, m.makeTranslation(-0.189 + (i % 14) * 0.029, 0.02 - Math.floor(i / 14) * 0.001, -0.053 + Math.floor(i / 14) * 0.0262));
    board.add(keys);
    board.position.set(-0.02, 0, 0.3);
    g.add(board);
    g.position.set(1.04, 0.762, -0.24);
    g.rotation.y = -0.16;
    this.add(g, 'computer');
  }

  private board(collected: EvidenceDef[], photos: Record<string, string>): void {
    const { k, scene } = this;
    const rng = new Rng(77);
    const g = k.group(k.box(1.16, 0.78, 0.03, k.mat('#5d4630', { finish: 'wood' }), [0, 0, 0]), k.box(1.08, 0.7, 0.012, k.mat('#a98256', { rough: 1, finish: 'soil' }), [0, 0, 0.014], undefined, 0.002));
    const string = k.mat('#a23a2a', { rough: 0.8 });
    const pins: [number, number, number][] = [];
    collected.forEach((e, i) => {
      const n = collected.length;
      const x = -0.4 + (i % 4) * 0.265 + rng.range(-0.02, 0.02), y = (i < 4 ? 0.17 : -0.17) + rng.range(-0.025, 0.025);
      const card = k.group(k.box(0.17, 0.155, 0.002, k.mat('#ece5d2', { rough: 0.9 }), [0, 0, 0], undefined, 0.001));
      const tex = new THREE.TextureLoader().load(e.leaf ? leafImage(e.leaf, 256, true) : (photos[e.id] ?? leafImage({ species: 'oak', symptom: 'healthy', severity: 0, seed: i + 2 }, 256, true)));
      tex.colorSpace = THREE.SRGBColorSpace;
      card.add(k.mesh(new THREE.PlaneGeometry(0.15, 0.112), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), [0, 0.012, 0.0022]));
      card.position.set(x, y, 0.024);
      card.rotation.z = rng.range(-0.07, 0.07);
      g.add(card, k.ball(0.008, k.mat(['#a4532f', '#c9a24e', '#4d7f7c'][i % 3], { rough: 0.3 }), [x, y + 0.066, 0.03]));
      pins.push([x, y + 0.066, 0.032]);
      if (n > 1 && i) g.add(k.tube([pins[i - 1], [(pins[i - 1][0] + x) / 2, (pins[i - 1][1] + y + 0.066) / 2 - 0.018, 0.036], pins[i]], 0.0014, string, 14, 5));
    });
    g.position.set(0.72, 1.86, -0.645);
    g.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    this.add(g, 'board');
    scene.add(k.box(1.2, 0.022, 0.04, k.mat('#5d4630', { finish: 'wood' }), [0.72, 1.455, -0.63]));
  }

  private notebook(): void {
    const { k } = this;
    const { def } = this;
    const page = printed(700, 500, (g, w, h) => {
      g.fillStyle = '#ece3cb';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(90,70,40,.16)';
      g.fillRect(w / 2 - 12, 0, 24, h);
      g.strokeStyle = 'rgba(70,90,80,.25)';
      for (let y = 80; y < h - 20; y += 26) { g.beginPath(); g.moveTo(24, y); g.lineTo(w / 2 - 26, y); g.moveTo(w / 2 + 26, y); g.lineTo(w - 24, y); g.stroke(); }
      g.fillStyle = '#33382c';
      g.font = '30px "IM Fell Double Pica"';
      g.fillText(def.name, 30, 52);
      g.font = 'italic 19px Alegreya';
      const words = def.problem.split(' ');
      let line = '', y = 98;
      for (const word of words) {
        if (g.measureText(line + word).width > w / 2 - 74) { g.fillText(line, 30, y); y += 26; line = ''; }
        line += `${word} `;
      }
      g.fillText(line, 30, y);
      g.strokeStyle = '#5c6b45';
      g.lineWidth = 2.4;
      g.beginPath();
      for (let i = 0; i < 9; i++) { const yy = 420 - i * 34; g.moveTo(530, yy); g.quadraticCurveTo(530 + (i % 2 ? 60 : -60), yy - 34, 530 + (i % 2 ? 104 - i * 6 : -104 + i * 6), yy - 24); g.quadraticCurveTo(530 + (i % 2 ? 50 : -50), yy + 8, 530, yy); }
      g.moveTo(530, 450);
      g.lineTo(530, 100);
      g.stroke();
    });
    const g = k.group(k.box(0.4, 0.014, 0.275, k.mat('#3d2f22', { rough: 0.65, finish: 'cloth' }), [0, 0.007, 0], undefined, 0.005), k.box(0.385, 0.014, 0.262, k.mat('#ddd3b8', { rough: 0.95 }), [0, 0.02, 0], undefined, 0.004));
    g.add(k.mesh(new THREE.PlaneGeometry(0.38, 0.258), new THREE.MeshStandardMaterial({ map: page, roughness: 0.92 }), [0, 0.0276, 0], [-Math.PI / 2, 0, 0]), k.cyl(0.0042, 0.0042, 0.15, k.mat('#c9a24e', { rough: 0.4 }), [0.13, 0.033, 0.06], [Math.PI / 2, 0, 0.7]));
    g.position.set(-0.08, 0.762, 0.27);
    g.rotation.y = 0.07;
    this.add(g, 'notebook');
  }

  private samples(collected: EvidenceDef[], photos: Record<string, string>): void {
    const { k } = this;
    const glass = k.mat('#d8ebe6', { rough: 0.05, opacity: 0.32 });
    const cork = k.mat('#a98256', { rough: 1, finish: 'soil' });
    const rack = k.group(k.box(0.4, 0.02, 0.24, k.mat('#7a5a3a', { finish: 'wood' }), [0, 0.01, 0]));
    collected.forEach((e, i) => {
      const x = -0.145 + (i % 4) * 0.097, z = i < 4 ? -0.055 : 0.06;
      let o: THREE.Object3D;
      if (e.leaf || e.kind === 'habitat' || (e.kind === 'water' && e.mode === 'observe')) {
        const tex = new THREE.TextureLoader().load(e.leaf ? leafImage(e.leaf, 256, true) : (photos[e.id] ?? leafImage({ species: 'oak', symptom: 'healthy', severity: 0, seed: 4 }, 256, true)));
        tex.colorSpace = THREE.SRGBColorSpace;
        const pic = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
        o = e.leaf
          ? k.group(k.cyl(0.043, 0.043, 0.011, glass, [0, 0.006, 0]), k.mesh(new THREE.CircleGeometry(0.039, 32), pic, [0, 0.0085, 0], [-Math.PI / 2, 0, 0]))
          : k.group(k.box(0.082, 0.003, 0.068, k.mat('#ece5d2', { rough: 0.9 }), [0, 0.002, 0], undefined, 0.001), k.mesh(new THREE.PlaneGeometry(0.072, 0.053), pic, [0, 0.0042, -0.003], [-Math.PI / 2, 0, 0]));
        o.rotation.y = (i % 3) * 0.12 - 0.12;
      } else {
        const fill = e.kind === 'soil' ? k.mat(['#6b4c2e', '#7a6647'][i % 2], { finish: 'soil', rough: 1 }) : k.mat(e.required ? '#7d9a3e' : '#b8d8d2', { rough: 0.1, opacity: 0.8 });
        o = k.group(k.cyl(0.022, 0.022, 0.095, glass, [0, 0.048, 0]), k.cyl(0.0195, 0.0195, 0.066, fill, [0, 0.036, 0]), k.cyl(0.019, 0.022, 0.018, cork, [0, 0.102, 0]), k.box(0.03, 0.024, 0.001, k.mat('#ece5d2', { rough: 0.9 }), [0, 0.05, 0.0226], undefined, 0.0004));
      }
      o.position.set(x, 0.02, z);
      rack.add(o);
    });
    rack.position.set(-0.98, 0.762, 0.12);
    rack.rotation.y = 0.24;
    this.add(rack, 'desk');
  }

  private shelf(): void {
    const { k, scene } = this;
    const rng = new Rng(12);
    const wood = k.mat('#6d5237', { finish: 'wood' });
    const g = k.group();
    for (const y of [1.52, 1.95]) {
      g.add(k.box(0.92, 0.026, 0.2, wood, [2.1, y, -0.55]));
      let x = 1.7;
      while (x < 2.48) {
        if (rng.next() < 0.45) {
          const h = rng.range(0.1, 0.17), r = rng.range(0.035, 0.05);
          g.add(k.cyl(r, r, h, k.mat('#d8ebe6', { rough: 0.06, opacity: 0.35 }), [x, y + 0.013 + h / 2, -0.55]), k.cyl(r * 0.9, r * 0.9, h * rng.range(0.4, 0.8), k.mat(rng.pick(['#7a6647', '#8fa35a', '#a4532f', '#c9b98a']), { finish: 'soil', rough: 1 }), [x, y + 0.013 + h * 0.32, -0.55]), k.cyl(r * 0.96, r * 0.96, 0.016, k.mat('#3f5648', { rough: 0.5 }), [x, y + 0.018 + h, -0.55]));
          x += r * 2 + 0.03;
        } else {
          const n = rng.int(2, 5);
          for (let i = 0; i < n && x < 2.5; i++) {
            const w = rng.range(0.022, 0.042), h = rng.range(0.17, 0.25);
            g.add(k.box(w, h, 0.15, k.mat(rng.pick(['#4d5b45', '#7d4a35', '#38535c', '#8a7750', '#403a35']), { finish: 'cloth', rough: 0.9 }), [x, y + 0.013 + h / 2, -0.55], undefined, 0.003));
            x += w + 0.003;
          }
          x += 0.04;
        }
      }
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).receiveShadow = true));
    scene.add(g);
    // Mug and pencils.
    const mug = k.lathe([[0, 0.004], [0.034, 0.004], [0.036, 0.01], [0.036, 0.09], [0.033, 0.09], [0.032, 0.012], [0, 0.012]], k.mat('#d9d0ba', { rough: 0.4 }), [0.62, 0.762, 0.24]);
    const handle = k.mesh(new THREE.TorusGeometry(0.024, 0.005, 10, 24, Math.PI), k.mat('#d9d0ba', { rough: 0.4 }), [0.656, 0.81, 0.24], [0, 0, -Math.PI / 2]);
    scene.add(mug, handle, k.cyl(0.032, 0.032, 0.002, k.mat('#4a2f1c', { rough: 0.15 }), [0.62, 0.84, 0.24]));
    for (const o of [mug, handle]) o.castShadow = o.receiveShadow = true;
  }

  private add(g: THREE.Object3D, station: Station): void {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const glass = (m.material as THREE.Material).transparent;
      m.castShadow = !glass;
      m.receiveShadow = true;
    });
    this.targets.set(g, station);
    this.scene.add(g);
  }

  // ---- screens -----------------------------------------------------------

  private drawScreen(g: CanvasRenderingContext2D, w: number, h: number, share: number): void {
    g.fillStyle = '#12201b';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8d6bf';
    g.font = '34px "IM Fell Double Pica"';
    g.fillText('Wilds Research Network', 44, 66);
    g.font = '19px "Martian Mono"';
    g.fillStyle = '#7f9a83';
    g.fillText(`${this.def?.code ?? ''}  evidence analysis`, 44, 102);
    g.strokeStyle = 'rgba(200,214,191,.25)';
    for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(44, 170 + i * 56); g.lineTo(w - 44, 170 + i * 56); g.stroke(); }
    g.strokeStyle = '#c9a24e';
    g.lineWidth = 4;
    g.beginPath();
    for (let i = 0; i <= 100; i++) {
      const y = 330 + Math.sin(i * 0.19 + share * 6) * 46 * Math.exp(-(((i - 60) / 40) ** 2)) + Math.sin(i * 0.63) * 12;
      if (i) g.lineTo(44 + (i / 100) * (w - 88), y); else g.moveTo(44, y);
    }
    g.stroke();
    if (share > 0) { g.fillStyle = '#8fb39b'; g.fillRect(44, h - 60, (w - 88) * share, 12); }
  }

  private drawDisplay(g: CanvasRenderingContext2D, w: number, h: number, text: string): void {
    g.fillStyle = '#17241d';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#b9dcae';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${text.length > 9 ? 30 : 46}px "Martian Mono"`;
    g.fillText(text, w / 2, h / 2);
  }

  showScreen(share: number): void {
    const c = this.screen.image as HTMLCanvasElement;
    this.drawScreen(c.getContext('2d')!, c.width, c.height, share);
    this.screen.needsUpdate = true;
  }

  showDisplay(text: string): void {
    const c = this.display.image as HTMLCanvasElement;
    this.drawDisplay(c.getContext('2d')!, c.width, c.height, text);
    this.display.needsUpdate = true;
  }

  turnKnob(v: number): void {
    for (const k of this.spin) k.rotation.x = v * 5;
  }

  // ---- looking around ----------------------------------------------------

  pick(x: number, y: number): Station | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = this.ray.intersectObjects([...this.targets.keys()], true)[0];
    this.hovered = null;
    for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) if (this.targets.has(o)) this.hovered = o;
    return this.hovered ? this.targets.get(this.hovered)! : null;
  }

  /** Screen position above whatever the pointer is over. */
  anchor(): { x: number; y: number } | null {
    if (!this.hovered) return null;
    const box = new THREE.Box3().setFromObject(this.hovered);
    const p = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.03, (box.min.z + box.max.z) / 2).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
  }

  private blend = 1;
  private readonly start = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 56 };
  go(station: Station): void {
    if (station === this.station) return;
    this.start.eye.copy(this.eye);
    this.start.look.copy(this.look);
    this.start.fov = this.camera.fov;
    this.station = station;
    this.blend = 0;
  }

  update(dt: number): void {
    const s = SHOTS[this.station];
    this.blend = Math.min(1, this.blend + dt / 0.95);
    const e = smoothstep(0, 1, this.blend);
    this.eye.lerpVectors(this.start.eye, new THREE.Vector3(...s.eye), e);
    this.look.lerpVectors(this.start.look, new THREE.Vector3(...s.look), e);
    if (this.blend >= 1) {
      this.eye.set(...s.eye);
      this.look.set(...s.look);
    }
    const wide = this.camera.aspect < 1.1 ? 14 : 0;
    this.camera.fov = this.start.fov + (s.fov + wide - this.start.fov) * e;
    this.sway.x = damp(this.sway.x, this.pointer.x, 3, dt);
    this.sway.y = damp(this.sway.y, this.pointer.y, 3, dt);
    const reach = this.station === 'desk' ? 1 : 0.22;
    this.camera.position.set(this.eye.x + this.sway.x * 0.06 * reach, this.eye.y + this.sway.y * 0.03 * reach, this.eye.z);
    this.camera.lookAt(this.look.x + this.sway.x * 0.42 * reach, this.look.y + this.sway.y * 0.2 * reach, this.look.z);
    this.camera.updateProjectionMatrix();
    this.glow.intensity = 0.32 + Math.sin(G.uTime.value * 2.1) * 0.03;
  }

  dispose(): void {
    this.scene.environment = null;
    this.env.dispose();
    disposeTree(this.scene);
    this.scene.clear();
  }
}
