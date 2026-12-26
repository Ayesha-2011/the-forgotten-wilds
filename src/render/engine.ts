import * as THREE from 'three';
import type { Quality } from '../config/player';
import { GpuClock } from './gpu-clock';
import { detectQuality, QUALITY, type QualityLevel, type QualityName } from './quality';
import { G } from './shared';
import { installLook, type Grade } from './tone';

/** Anything the engine can put on screen: a biome, the lab, the map. */
export interface View {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly grade?: Grade;
  /** Called when the view goes on screen, to set the shared light and haze. */
  enter?(): void;
  update(dt: number): void;
  resize?(aspect: number): void;
  dispose(): void;
}

const STEPS: QualityName[] = ['lowest', 'low', 'medium', 'high'];

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  quality: QualityLevel;
  view: View | null = null;
  time = 0;
  private auto: boolean;
  private scale = 1;
  private frames = { sum: 0, count: 0, calm: 0, bad: 0, before: 0, capped: false, long: 0 };
  private readonly clock: GpuClock;
  /** Covers the picture during changes of scene. */
  private readonly curtain = document.createElement('div');
  private level = 0;
  private fadeTarget = 1;
  private fadeRate = 0;
  private fadeDone: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    installLook();
    this.auto = quality === 'auto';
    this.quality = this.resolve(quality);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality.name !== 'lowest', stencil: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Nothing that casts a shadow moves, so each scene draws its shadows once.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.clock = new GpuClock(this.renderer.getContext() as WebGL2RenderingContext);
    this.curtain.className = 'curtain';
    canvas.after(this.curtain);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  private resolve(q: Quality): QualityLevel {
    // Saves from earlier versions can hold a level that no longer exists.
    return QUALITY[q === 'auto' ? detectQuality() : q] ?? QUALITY.high;
  }

  /** Resolution and plant cover change at once. The rest applies to scenes built afterwards. */
  setQuality(q: Quality): void {
    this.auto = q === 'auto';
    this.quality = this.resolve(q);
    this.scale = 1;
    this.frames = { sum: 0, count: 0, calm: 0, bad: 0, before: 0, capped: false, long: 0 };
    this.resize();
  }

  setView(view: View): void {
    this.view = view;
    view.enter?.();
    this.renderer.toneMappingExposure = view.grade?.exposure ?? 1;
    this.redrawShadows();
    this.frames.sum = this.frames.count = 0;
    this.settling = 12;
    this.resize();
  }

  /**
   * Finishes the first pictures of a new scene behind the curtain. They send everything
   * to the graphics card, which would show up as a stutter once the player can see it.
   */
  async warm(): Promise<void> {
    const { view } = this;
    if (!view) return;
    const gl = this.renderer.getContext(), pixel = new Uint8Array(4), culled: THREE.Object3D[] = [];
    view.scene.traverse((o) => { if (o.frustumCulled) culled.push(o); });
    for (let i = 0; i < 3; i++) {
      // The first picture includes what stands behind the camera.
      for (const o of culled) o.frustumCulled = i > 0;
      this.draw(view);
      // Reading a pixel back waits until the picture is really finished.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      await new Promise((done) => setTimeout(done));
    }
    this.settling = 12;
  }

  redrawShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  resize(): void {
    const w = Math.max(2, innerWidth);
    const h = Math.max(2, innerHeight);
    const { pixelRatio, pixels } = this.quality;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, pixelRatio, Math.sqrt(pixels / (w * h))) * this.scale);
    this.renderer.setSize(w, h, false);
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
    this.draw(view);
    this.adapt(dt);
  }

  private settling = 0;

  private draw(view: View): void {
    this.renderer.info.reset();
    this.clock.measure(() => this.renderer.render(view.scene, view.camera));
  }

  /**
   * Lowers the resolution when the device cannot keep up, and raises it again later.
   * Slow frames alone prove nothing: a screen or a battery saver can cap the frame rate.
   */
  private adapt(dt: number): void {
    if (document.hidden) return;
    // The first moments of a scene say nothing about how it will run.
    if (this.settling > 0) { this.settling--; return; }
    const f = this.frames;
    // One long pause is only loading. Several in a row mean a very slow device.
    f.long = dt > 0.25 ? f.long + 1 : 0;
    if (f.long === 1 || f.long === 2) return;
    const floor = this.quality.pixels < 300_000 ? 0.75 : 0.5;
    f.sum += dt;
    // Judge sooner when it is clearly struggling.
    if (++f.count < (f.sum / f.count > 0.12 ? 5 : f.sum / f.count > 0.03 ? 14 : 45)) return;
    const frame = (f.sum / f.count) * 1000;
    f.sum = f.count = 0;
    const gpu = this.clock.take();
    const step = (to: number) => {
      f.calm = 0;
      f.before = to < this.scale ? frame : 0;
      this.scale = Math.min(1, Math.max(floor, to));
      this.resize();
    };
    if (gpu === null && f.before) {
      // Without a timer, check whether the last step down helped. If not, undo it for good.
      if (frame > f.before * 0.93) {
        f.capped = true;
        step(this.scale + 0.2);
        return this.lighten(frame);
      }
      f.before = 0;
    }
    const slow = frame > 18.6 && (gpu === null || gpu > frame * 0.6);
    if (slow && !f.capped && this.scale > floor + 0.01) step(this.scale - (frame > 28 ? 0.25 : 0.1));
    else if (frame > 24) this.lighten(frame);
    else {
      f.bad = 0;
      if (this.scale < 1 && (gpu === null ? frame < 17.5 : gpu < 8) && ++f.calm > 5) step(this.scale + 0.06);
    }
  }

  /** Still slow at the smallest picture: draw fewer plants, if the player left the choice to us. */
  private lighten(frame: number): void {
    const at = STEPS.indexOf(this.quality.name);
    if (!this.auto || at < 1 || frame < 24 || ++this.frames.bad < 2) return;
    this.quality = QUALITY[STEPS[at - 1]];
    this.frames = { sum: 0, count: 0, calm: 0, bad: 0, before: 0, capped: false, long: 0 };
    this.resize();
  }

  fade(to: 0 | 1, seconds: number): Promise<void> {
    this.fadeDone?.();
    this.fadeTarget = to;
    this.fadeRate = 1 / Math.max(0.01, seconds);
    return new Promise((done) => (this.fadeDone = done));
  }

  private stepFade(dt: number): void {
    if (!this.fadeDone) return;
    const v = this.level;
    this.level = this.fadeTarget > v ? Math.min(this.fadeTarget, v + dt * this.fadeRate) : Math.max(this.fadeTarget, v - dt * this.fadeRate);
    this.curtain.style.opacity = String(1 - this.level);
    this.curtain.hidden = this.level === 1;
    if (this.level === this.fadeTarget) {
      const done = this.fadeDone;
      this.fadeDone = null;
      done();
    }
  }

  /** A small picture of the current view, for reports and comparisons. */
  capture(width: number, height: number, quality = 0.82): string {
    if (this.view) this.draw(this.view);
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
