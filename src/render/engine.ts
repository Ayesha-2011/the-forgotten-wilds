import { N8AOPostPass } from 'n8ao';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, type Pass } from 'postprocessing';
import * as THREE from 'three';
import type { Quality } from '../config/player';
import { GpuClock } from './gpu-clock';
import { GradeEffect, NEUTRAL, ShaftsEffect, type Grade } from './effects';
import { detectQuality, QUALITY, type QualityLevel } from './quality';
import { G } from './shared';

/** Anything the engine can put on screen: a biome, the lab, the map. */
export interface View {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly grade?: Grade;
  /** Strength of the light shafts, 0 for none. */
  readonly shafts?: number;
  /** Radius and strength of contact shadows. */
  readonly ao?: { radius: number; intensity: number };
  /** Called when the view goes on screen, to set the shared light and haze. */
  enter?(): void;
  update(dt: number): void;
  beforeRender?(renderer: THREE.WebGLRenderer): void;
  resize?(aspect: number): void;
  dispose(): void;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  quality: QualityLevel;
  view: View | null = null;
  time = 0;
  private composer: EffectComposer;
  private passes: Pass[] = [];
  private grade = new GradeEffect();
  private shafts: ShaftsEffect | null = null;
  private scale = 1;
  private frames = { sum: 0, count: 0, calm: 0, before: 0, capped: false };
  private readonly clock: GpuClock;
  private tick = 0;
  private fadeTarget = 1;
  private fadeRate = 0;
  private fadeDone: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.quality = this.resolve(quality);
    this.clock = new GpuClock(this.renderer.getContext() as WebGL2RenderingContext);
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  private resolve(q: Quality): QualityLevel {
    return QUALITY[q === 'auto' ? detectQuality(this.renderer.getContext() as WebGL2RenderingContext) : q];
  }

  /** Takes full effect for scenes built after the change. */
  setQuality(q: Quality): void {
    this.quality = this.resolve(q);
    this.scale = 1;
    this.resize();
    if (this.view) this.setView(this.view);
  }

  setView(view: View): void {
    this.view = view;
    view.enter?.();
    for (const p of this.passes) {
      this.composer.removePass(p);
      p.dispose();
    }
    this.passes = [];
    const q = this.quality;
    const add = (p: Pass) => {
      this.composer.addPass(p);
      this.passes.push(p);
    };
    add(new RenderPass(view.scene, view.camera));
    if (q.ao !== 'off') {
      const { width, height } = this.canvas;
      const ao = new N8AOPostPass(view.scene, view.camera, width, height) as unknown as Pass & { configuration: Record<string, unknown> };
      Object.assign(ao.configuration, { aoRadius: view.ao?.radius ?? 1.1, distanceFalloff: 1, intensity: view.ao?.intensity ?? 1.7, halfRes: q.ao === 'half', aoSamples: q.ao === 'half' ? 10 : 16, denoiseSamples: 4, denoiseRadius: 9, gammaCorrection: false, depthAwareUpsampling: true });
      add(ao);
    }
    const grade = view.grade ?? NEUTRAL;
    this.grade = Object.assign(new GradeEffect(), { fade: this.grade.fade });
    this.grade.apply(grade);
    this.renderer.toneMappingExposure = grade.exposure;
    this.shafts = null;
    if (q.shafts && view.shafts) {
      // Shafts read the depth buffer directly, so they get a pass of their own.
      this.shafts = new ShaftsEffect(q.shafts);
      add(new EffectPass(view.camera, this.shafts));
    }
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const effects = q.bloom ? [new BloomEffect({ intensity: 0.42, luminanceThreshold: 0.95, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.72 }), tone, this.grade] : [tone, this.grade];
    add(new EffectPass(view.camera, ...effects));
    if (q.smaa) add(new EffectPass(view.camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
    this.resize();
  }

  resize(): void {
    const w = Math.max(2, innerWidth);
    const h = Math.max(2, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality.pixelRatio) * this.scale);
    this.composer.setSize(w, h);
    if (this.view) {
      this.view.camera.aspect = w / h;
      this.view.resize?.(w / h);
      this.view.camera.updateProjectionMatrix();
    }
  }

  render(dt: number): void {
    this.time += dt;
    G.uTime.value = this.time;
    this.stepFade(dt);
    const { view } = this;
    if (!view) return;
    view.update(dt);
    this.renderer.info.reset();
    // Shadows move slowly, so every other frame is enough.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.tick++ % 2 === 0 || dt === 0;
    view.beforeRender?.(this.renderer);
    this.shafts?.aim(view.camera, G.uSunDir.value, G.uFogSun.value, view.shafts ?? 0);
    this.clock.measure(() => this.composer.render(dt));
    this.adapt(dt);
  }

  /**
   * Lowers the resolution when the graphics card cannot keep up, and raises it again later.
   * Slow frames alone prove nothing: a screen or a battery saver can cap the frame rate.
   */
  private adapt(dt: number): void {
    if (dt > 0.12 || document.hidden) return;
    const f = this.frames;
    f.sum += dt;
    if (++f.count < 50) return;
    const frame = (f.sum / f.count) * 1000;
    f.sum = f.count = 0;
    const gpu = this.clock.take();
    // Aim for 60 frames a second, but not by making the picture soft.
    const slow = frame > (this.scale > 0.82 ? 18.6 : 24.5);
    const step = (to: number) => {
      f.calm = 0;
      f.before = to < this.scale ? frame : 0;
      this.scale = Math.min(1, Math.max(0.55, to));
      this.resize();
    };
    if (gpu === null && f.before) {
      // Without a timer, check whether the last step down helped. If not, undo it for good.
      if (frame > f.before * 0.93) {
        f.capped = true;
        return step(this.scale + 0.16);
      }
      f.before = 0;
    }
    if (slow && !f.capped && this.scale > 0.56 && (gpu === null || gpu > frame * 0.7)) step(this.scale - (frame > 28 ? 0.16 : 0.08));
    else if (this.scale < 1 && (gpu === null ? frame < 17.5 : gpu < 9) && ++f.calm > 5) step(this.scale + 0.06);
  }

  fade(to: 0 | 1, seconds: number): Promise<void> {
    this.fadeDone?.();
    this.fadeTarget = to;
    this.fadeRate = 1 / Math.max(0.01, seconds);
    return new Promise((done) => (this.fadeDone = done));
  }

  private stepFade(dt: number): void {
    if (!this.fadeDone) return;
    const v = this.grade.fade;
    const next = this.fadeTarget > v ? Math.min(this.fadeTarget, v + dt * this.fadeRate) : Math.max(this.fadeTarget, v - dt * this.fadeRate);
    this.grade.fade = next;
    if (next === this.fadeTarget) {
      const done = this.fadeDone;
      this.fadeDone = null;
      done();
    }
  }

  /** A small picture of the current view, for reports and comparisons. */
  capture(width: number, height: number, quality = 0.82, ignoreFade = false): string {
    const { fade } = this.grade;
    if (ignoreFade) this.grade.fade = 1;
    this.composer.render(0);
    this.grade.fade = fade;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const g = out.getContext('2d')!;
    const s = this.canvas;
    const k = Math.max(width / s.width, height / s.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(s, (width - s.width * k) / 2, (height - s.height * k) / 2, s.width * k, s.height * k);
    return out.toDataURL('image/jpeg', quality);
  }

  stats() {
    const r = this.renderer.info.render;
    return { calls: r.calls, triangles: r.triangles, scale: this.scale, quality: this.quality.name, size: [this.canvas.width, this.canvas.height] };
  }
}
