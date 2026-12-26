import { clamp } from '../core/noise';
import { Rng } from '../core/rng';
import type { Settings } from '../config/player';

/** Every sound is synthesised here. There are no audio files in the project. */
export type Ambience = 'woodland' | 'meadow' | 'valley' | 'wetland' | 'lab' | 'map';
export type Sound = 'click' | 'hover' | 'open' | 'close' | 'collect' | 'record' | 'survey' | 'page' | 'glass' | 'scan' | 'tick' | 'warn' | 'good' | 'poor' | 'unlock' | 'message' | 'stamp';
export type Surface = 'grass' | 'path' | 'water' | 'mud';

type Bus = 'music' | 'ambience' | 'effects';
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

interface Bed {
  out: GainNode;
  stop: () => void;
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private bed: Bed | null = null;
  private bedName: Ambience | null = null;
  private tune: Bed | null = null;
  private tuneName: string | null = null;
  private readonly rng = new Rng(4041);
  /** 0..1, how alive the place sounds. */
  private life = 1;

  constructor(private settings: Settings) {}

  /** Browsers only allow sound after the first click or key press. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 5;
    this.master.connect(limit).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverb.connect(wet).connect(this.master);
    for (const b of ['music', 'ambience', 'effects'] as const) {
      this.buses[b] = ctx.createGain();
      this.buses[b].connect(this.master);
    }
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.apply(this.settings);
    const { bedName, tuneName } = this;
    this.bedName = this.tuneName = null;
    if (bedName) this.ambience(bedName);
    if (tuneName) this.music(tuneName as 'menu');
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
  }

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (Math.random() * 2 - 1 - low) * (0.5 - t * 0.42);
        d[i] = low * (1 - t) ** 3.2;
      }
    }
    return b;
  }

  apply(s: Settings): void {
    this.settings = s;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    this.buses.music.gain.setTargetAtTime(s.music * 0.55, t, 0.05);
    this.buses.ambience.gain.setTargetAtTime(s.ambience * 0.9, t, 0.05);
    this.buses.effects.gain.setTargetAtTime(s.effects, t, 0.05);
  }

  setLife(v: number): void {
    this.life = clamp(v);
  }

  // ---- building blocks -------------------------------------------------

  private tone(o: { f: number; to?: number; at?: number; len: number; vol: number; type?: OscillatorType; attack?: number; out?: AudioNode; pan?: number; wet?: number; fm?: [number, number] }): void {
    const ctx = this.ctx!;
    const t = o.at ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.len);
    if (o.fm) {
      const m = ctx.createOscillator(), g = ctx.createGain();
      m.frequency.value = o.fm[0];
      g.gain.value = o.fm[1];
      m.connect(g).connect(osc.frequency);
      m.start(t);
      m.stop(t + o.len + 0.05);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.vol, t + (o.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    osc.connect(g);
    this.route(g, o.out ?? this.buses.effects, o.pan ?? 0, o.wet ?? 0);
    osc.start(t);
    osc.stop(t + o.len + 0.05);
  }

  private hiss(o: { f: number; q?: number; len: number; vol: number; at?: number; type?: BiquadFilterType; attack?: number; to?: number; out?: AudioNode; pan?: number; wet?: number }): void {
    const ctx = this.ctx!;
    const t = o.at ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.len);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.vol, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
    src.connect(f).connect(g);
    this.route(g, o.out ?? this.buses.effects, o.pan ?? 0, o.wet ?? 0);
    src.start(t, Math.random() * 3);
    src.stop(t + o.len + 0.05);
  }

  private route(node: AudioNode, out: AudioNode, pan: number, wet: number): void {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = pan;
    node.connect(p).connect(out);
    if (wet) {
      const w = this.ctx!.createGain();
      w.gain.value = wet * (out === this.buses.effects ? this.settings.effects : this.settings.ambience);
      p.connect(w).connect(this.reverb);
    }
  }

  // ---- one-shot sounds -------------------------------------------------

  play(name: Sound): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = (list: number[], gap: number, len: number, vol: number, type: OscillatorType = 'triangle') => list.forEach((n, i) => this.tone({ f: midi(n), at: t + i * gap, len, vol, type, wet: 0.6 }));
    switch (name) {
      case 'hover': return this.tone({ f: 1250, len: 0.035, vol: 0.012 });
      case 'click': this.hiss({ f: 2600, q: 2, len: 0.03, vol: 0.1 }); return this.tone({ f: 330, to: 190, len: 0.07, vol: 0.09 });
      case 'open': this.hiss({ f: 900, to: 3200, q: 0.8, len: 0.22, vol: 0.07, attack: 0.08 }); return this.tone({ f: 392, len: 0.25, vol: 0.03, wet: 0.4 });
      case 'close': return this.hiss({ f: 2600, to: 700, q: 0.8, len: 0.17, vol: 0.055, attack: 0.03 });
      case 'page': this.hiss({ f: 3800, to: 1800, q: 0.5, len: 0.2, vol: 0.11, attack: 0.07 }); return this.hiss({ f: 5200, q: 0.7, len: 0.05, vol: 0.05, at: t + 0.17 });
      case 'collect': this.hiss({ f: 1500, len: 0.12, vol: 0.12 }); this.tone({ f: 1980, at: t + 0.1, len: 0.5, vol: 0.05, wet: 0.5 }); return notes([67, 74, 79], 0.09, 0.9, 0.085);
      case 'record': this.hiss({ f: 4200, q: 1.2, len: 0.09, vol: 0.06 }); this.hiss({ f: 3700, q: 1.2, len: 0.12, vol: 0.06, at: t + 0.12 }); return notes([67, 71], 0.12, 0.7, 0.07);
      case 'survey': this.tone({ f: 294, to: 880, len: 1.1, vol: 0.05, attack: 0.05, wet: 0.9 }); return this.tone({ f: 440, to: 1320, len: 0.9, vol: 0.03, attack: 0.1, wet: 0.9, at: t + 0.12 });
      case 'glass': this.tone({ f: 2350, len: 0.35, vol: 0.05, wet: 0.35 }); this.tone({ f: 3710, len: 0.2, vol: 0.028 }); return this.hiss({ f: 5200, len: 0.03, vol: 0.06 });
      case 'scan': return [0, 1, 2, 3, 4].forEach((i) => this.tone({ f: 620 + i * 90, at: t + i * 0.11, len: 0.09, vol: 0.028, type: 'square' }));
      case 'tick': return this.hiss({ f: 2100, q: 7, len: 0.025, vol: 0.16 });
      case 'warn': return notes([64, 60], 0.17, 0.5, 0.08);
      case 'message': return notes([72, 76], 0.1, 0.8, 0.05, 'sine');
      case 'stamp': this.hiss({ f: 240, q: 0.7, len: 0.13, vol: 0.55, type: 'lowpass' }); return this.tone({ f: 120, to: 62, len: 0.16, vol: 0.3 });
      case 'unlock': return notes([62, 66, 69, 74, 78], 0.1, 1.5, 0.07);
      case 'good': return notes([60, 64, 67, 71, 74, 79], 0.14, 2.4, 0.075);
      case 'poor': return notes([64, 62, 57], 0.3, 2, 0.065);
    }
  }

  step(surface: Surface, speed: number): void {
    if (!this.ctx) return;
    const v = 0.7 + Math.random() * 0.5 + Math.min(0.5, speed * 0.07);
    const pan = (Math.random() - 0.5) * 0.2;
    if (surface === 'path') {
      this.hiss({ f: 1500 + Math.random() * 700, q: 0.8, len: 0.075, vol: 0.07 * v, pan });
      this.hiss({ f: 220, len: 0.07, vol: 0.16 * v, type: 'lowpass', pan });
    } else if (surface === 'water') {
      this.hiss({ f: 700, to: 1700, q: 1.1, len: 0.24, vol: 0.13 * v, attack: 0.02, pan });
      this.tone({ f: 420 + Math.random() * 160, to: 820, len: 0.11, vol: 0.02 * v, pan });
    } else if (surface === 'mud') {
      this.hiss({ f: 420, to: 260, q: 1.3, len: 0.13, vol: 0.2 * v, pan });
    } else {
      this.hiss({ f: 3100 + Math.random() * 900, q: 0.6, len: 0.13, vol: 0.045 * v, attack: 0.03, pan });
      this.hiss({ f: 180, len: 0.08, vol: 0.13 * v, type: 'lowpass', pan });
    }
  }

  // ---- ambience --------------------------------------------------------

  ambience(name: Ambience | null): void {
    if (name === this.bedName) return;
    this.bedName = name;
    if (!this.ctx) return;
    this.fadeOut(this.bed, 1.6);
    this.bed = name ? this.makeBed(name) : null;
  }

  private fadeOut(bed: Bed | null, seconds: number): void {
    if (!bed) return;
    bed.out.gain.setTargetAtTime(0, this.ctx!.currentTime, seconds / 3);
    setTimeout(bed.stop, seconds * 1400);
  }

  private makeBed(name: Ambience): Bed {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.9);
    out.connect(this.buses.ambience);
    const nodes: AudioScheduledSourceNode[] = [];
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const loop = (type: BiquadFilterType, f: number, q: number, vol: number, sway: number, rate: number) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.playbackRate.value = 0.8 + Math.random() * 0.3;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = vol;
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = vol * sway;
      lfo.connect(depth).connect(g.gain);
      s.connect(flt).connect(g).connect(out);
      s.start(0, Math.random() * 3);
      lfo.start();
      nodes.push(s, lfo);
    };
    /** Repeats something at uneven intervals. */
    const often = (min: number, max: number, fn: () => void) => {
      const next = () => {
        const id = setTimeout(() => {
          timers.delete(id);
          if (ctx.state === 'running') fn();
          next();
        }, this.rng.range(min, max) * 1000);
        timers.add(id);
      };
      next();
    };
    const pan = () => this.rng.range(-0.85, 0.85);
    // Fewer animals call where the site is in trouble.
    const alive = (fn: () => void) => () => { if (Math.random() < 0.22 + 0.78 * this.life) fn(); };
    const songbird = () => {
      const p = pan(), base = this.rng.range(2500, 4300), n = 2 + Math.floor(Math.random() * 5), t = ctx.currentTime;
      for (let i = 0; i < n; i++) this.tone({ f: base * this.rng.range(0.85, 1.2), to: base * this.rng.range(0.75, 1.35), at: t + i * this.rng.range(0.1, 0.17), len: this.rng.range(0.06, 0.13), vol: 0.017, pan: p, wet: 0.8, out });
    };
    const dove = () => { const p = pan(), t = ctx.currentTime; [0, 0.34, 0.86].forEach((d, i) => this.tone({ f: 455 - i * 12, to: 425, at: t + d, len: i === 1 ? 0.45 : 0.27, attack: 0.05, vol: 0.017, pan: p, wet: 0.7, out })); };
    const bee = () => this.tone({ f: this.rng.range(185, 235), to: this.rng.range(170, 250), len: this.rng.range(0.9, 2.2), attack: 0.4, vol: 0.011, type: 'sawtooth', pan: pan(), out });
    const cricket = () => { const p = pan(), t = ctx.currentTime, f = this.rng.range(4300, 5100); for (let i = 0; i < 9; i++) this.tone({ f, at: t + i * 0.055, len: 0.035, vol: 0.006, pan: p, out }); };
    const frog = () => { const p = pan(), t = ctx.currentTime, f = this.rng.range(230, 340); for (let i = 0; i < 3; i++) this.tone({ f, to: f * 0.72, at: t + i * 0.23, len: 0.17, vol: 0.028, type: 'triangle', fm: [48, 90], pan: p, wet: 0.3, out }); };
    const bubble = () => this.tone({ f: this.rng.range(350, 700), to: this.rng.range(800, 1300), len: 0.075, vol: 0.013, pan: pan(), out });
    const creak = () => this.tone({ f: this.rng.range(105, 150), to: 92, len: 0.55, attack: 0.18, vol: 0.013, type: 'sawtooth', fm: [27, 20], pan: pan(), wet: 0.5, out });
    if (name === 'lab') {
      loop('lowpass', 160, 0.7, 0.14, 0.05, 0.1);
      loop('bandpass', 2400, 0.6, 0.012, 0.6, 0.07);
      often(9, 20, () => this.tone({ f: 1860, len: 0.05, vol: 0.006, out }));
    } else if (name === 'map') {
      loop('bandpass', 420, 0.5, 0.05, 0.6, 0.06);
      often(5, 12, songbird);
    } else {
      loop('bandpass', name === 'meadow' ? 620 : 430, 0.45, 0.11, 0.65, 0.073);
      loop('highpass', 3600, 0.4, name === 'woodland' ? 0.013 : 0.009, 0.8, 0.12);
      if (name === 'woodland' || name === 'wetland') loop('bandpass', name === 'woodland' ? 1150 : 760, 0.9, 0.03, 0.35, 0.31);
      often(2.4, 6.5, alive(songbird));
      if (name === 'woodland' || name === 'valley') { often(8, 19, alive(dove)); often(11, 26, creak); }
      if (name === 'meadow') { often(1.8, 5, alive(bee)); often(1.5, 4, alive(cricket)); }
      if (name === 'wetland') { often(3, 8, alive(frog)); often(0.7, 3, bubble); }
    }
    return { out, stop: () => { nodes.forEach((n) => n.stop()); timers.forEach(clearTimeout); out.disconnect(); } };
  }

  // ---- music -----------------------------------------------------------

  /** Slow generative piece: soft pads under a sparse plucked line. */
  music(name: 'menu' | 'map' | 'field' | 'lab' | 'restore' | null): void {
    if (name === this.tuneName) return;
    this.tuneName = name;
    if (!this.ctx) return;
    this.fadeOut(this.tune, 3);
    this.tune = null;
    if (!name) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(1, ctx.currentTime, 1.6);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = name === 'lab' ? 1700 : 2400;
    tone.connect(out).connect(this.buses.music);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    out.connect(wet).connect(this.reverb);
    const style = {
      menu: { chords: [[50, 57, 62, 65], [46, 53, 58, 65], [53, 60, 65, 69], [48, 55, 60, 67]], bar: 6.4, density: 0.55 },
      map: { chords: [[53, 60, 65, 69], [50, 57, 62, 69], [46, 58, 62, 65], [48, 60, 64, 67]], bar: 5, density: 0.65 },
      field: { chords: [[50, 57, 64, 69], [48, 55, 62, 67], [46, 53, 62, 65], [45, 57, 60, 64]], bar: 8, density: 0.3 },
      lab: { chords: [[45, 57, 60, 67], [41, 57, 60, 64], [48, 55, 64, 67], [43, 55, 59, 62]], bar: 6, density: 0.4 },
      restore: { chords: [[48, 55, 64, 67], [53, 60, 64, 69], [50, 57, 65, 69], [55, 62, 65, 71]], bar: 4.4, density: 0.75 },
    }[name];
    let bar = 0;
    let at = ctx.currentTime + 0.1;
    const schedule = () => {
      while (at < ctx.currentTime + 2.5) {
        const chord = style.chords[bar % style.chords.length];
        for (const n of chord) for (const cents of [-5, 5]) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'triangle';
          o.frequency.value = midi(n) * 2 ** (cents / 1200);
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(0.026, at + style.bar * 0.42);
          g.gain.linearRampToValueAtTime(0, at + style.bar * 1.3);
          o.connect(g).connect(tone);
          o.start(at);
          o.stop(at + style.bar * 1.32);
        }
        for (let i = 0; i < 8; i++) {
          if (this.rng.next() > style.density * (i % 2 ? 0.55 : 1)) continue;
          const n = chord[1 + Math.floor(this.rng.next() * 3)] + (this.rng.next() < 0.55 ? 12 : 24);
          const t = at + (i / 8) * style.bar + this.rng.range(0, 0.03);
          this.tone({ f: midi(n), at: t, len: 1.9, vol: 0.05, attack: 0.012, out: tone, pan: this.rng.range(-0.4, 0.4) });
          this.tone({ f: midi(n) * 3.01, at: t, len: 0.3, vol: 0.008, out: tone });
        }
        at += style.bar;
        bar++;
      }
    };
    schedule();
    const id = setInterval(() => ctx.state === 'running' && schedule(), 700);
    this.tune = { out, stop: () => { clearInterval(id); out.disconnect(); } };
  }
}
