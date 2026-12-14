import { Resonator, type ResonatorSettings } from './resonator.js';
import { zzfxGenerate, type ZzfxParams } from './zzfx.js';

/**
 * Ready-made sounds. Each is a ZzFX parameter list, so new ones can be designed at
 * https://killedbyapixel.github.io/ZzFX/ and pasted in.
 */
export const SOUNDS = {
  blip: [1, 0.05, 900, 0, 0.01, 0.05, 1],
  click: [0.6, 0, 1300, 0, 0, 0.02, 1, 1.5],
  coin: [1, 0.05, 1200, 0, 0.02, 0.15, 1, 1.5, 0, 0, 500, 0.05],
  jump: [1, 0.05, 260, 0.02, 0.05, 0.12, 1, 1.5, 9],
  land: [0.8, 0.1, 110, 0, 0.01, 0.08, 4, 1.5],
  hit: [1, 0.1, 160, 0, 0.03, 0.15, 3, 2, -6, 0, 0, 0, 0, 0.6],
  explode: [1.4, 0.1, 70, 0.01, 0.15, 0.5, 4, 2, 0, 0, 0, 0, 0, 1],
  powerup: [1, 0.05, 400, 0.02, 0.15, 0.25, 1, 1, 6, 0, 300, 0.08],
  error: [0.8, 0.02, 150, 0, 0.08, 0.15, 2, 1, -2],
  success: [1, 0.02, 520, 0.02, 0.2, 0.3, 1, 1, 0, 0, 260, 0.1, 0.1],
} as const satisfies Record<string, ZzfxParams>;

export type SoundName = keyof typeof SOUNDS;

export interface PlayOptions {
  /** Multiplies the sound's own volume. Default 1. */
  readonly volume?: number;
  /** Playback-rate multiplier: 2 is an octave up. Default 1. */
  readonly pitch?: number;
  /** When to start, in seconds on the audio clock (`Audio.now`). Default: at once. */
  readonly when?: number;
}

/** The colour of a struck bell, each part 0 to 1. */
export interface BellTone {
  /** 0: partials at whole-number ratios, pure. 1: stretched like a struck bar, clangy. */
  readonly inharmonicity: number;
  /** 0: damped and short, with the upper partials muffled. 1: long, open ring. */
  readonly sustain: number;
}

/** The frequency `renderBell` is rendered at; `Audio.bell` reaches other notes by playback rate. */
export const BELL_BASE_HZ = 220;
const BELL_PURE = [1, 2, 3, 4];
const BELL_STRETCHED = [1, 2.76, 5.4, 8.93];
const BELL_GAINS = [1, 0.5, 0.25, 0.12];
const BELL_DECAYS = [1.8, 1.1, 0.6, 0.3];
const BELL_STEPS = 4;

/**
 * Renders one strike of a singing-bowl bell at `BELL_BASE_HZ`: four partials, each paired
 * with a copy detuned 0.4% so it shimmers, and a short noise strike. Pure, so each tone
 * is rendered once and reused. Peaks at 0.9 and fades to silence.
 */
export function renderBell(tone: BellTone, sampleRate: number): Float32Array {
  const bend = clamp01(tone.inharmonicity);
  const ring = clamp01(tone.sustain);
  const length = Math.round(sampleRate * (0.6 + 2.4 * ring));
  const samples = new Float32Array(length);
  const stretch = 0.25 + 1.35 * ring;
  for (let p = 0; p < BELL_PURE.length; p += 1) {
    const ratio = (BELL_PURE[p] ?? 1) + ((BELL_STRETCHED[p] ?? 1) - (BELL_PURE[p] ?? 1)) * bend;
    const gain = (BELL_GAINS[p] ?? 0) * (1 - 0.7 * (1 - ring)) ** p;
    const tau = ((BELL_DECAYS[p] ?? 1) * stretch) / 4;
    const w = (2 * Math.PI * BELL_BASE_HZ * ratio) / sampleRate;
    for (let i = 0; i < length; i += 1) {
      const t = i / sampleRate;
      const envelope = Math.min(1, t / 0.004) * Math.exp(-t / tau);
      samples[i] = (samples[i] ?? 0) + gain * envelope * (Math.sin(w * i) + 0.5 * Math.sin(w * 1.004 * i));
    }
  }
  // A 12 ms strike of hashed noise, so it is the same every time.
  const strike = Math.round(sampleRate * 0.012);
  for (let i = 0; i < Math.min(strike, length); i += 1) {
    const noise = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    samples[i] = (samples[i] ?? 0) + noise * 0.15 * (1 - i / strike) * (0.4 + 0.6 * ring);
  }
  // Fade the last 50 ms so the buffer always ends at silence.
  const fade = Math.min(length, Math.round(sampleRate * 0.05));
  for (let i = 0; i < fade; i += 1) samples[length - 1 - i] = (samples[length - 1 - i] ?? 0) * (i / fade);
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  if (peak > 0) for (let i = 0; i < length; i += 1) samples[i] = ((samples[i] ?? 0) / peak) * 0.9;
  return samples;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/** A held tone: two voices `beatHz` apart, so they beat like a string being tuned. */
export interface DroneSettings {
  /** Pitch of the lower voice, in hertz. */
  readonly freq: number;
  /** How far above it the second voice sits, in hertz: the number of beats heard per second. */
  readonly beatHz: number;
  /** 0 to 1, before the music volume. */
  readonly volume: number;
  /** Low-pass cutoff in hertz: low is dark and muffled, high is open. */
  readonly cutoff: number;
}

/** Seconds a drone takes to glide most of the way to a new setting. */
const DRONE_GLIDE = 0.08;

export interface MusicOptions {
  /** Beats per minute; each step is one eighth note. Default 120. */
  readonly bpm?: number;
  /** Oscillator shape. Default `triangle`. */
  readonly wave?: OscillatorType;
  /** 0 to 1. Default 0.15. */
  readonly volume?: number;
}

/** Semitones above A4 (440 Hz) to frequency in hertz. */
export function noteFrequency(semitone: number): number {
  return 440 * 2 ** (semitone / 12);
}

/** How far ahead music notes are scheduled, in seconds. */
const LOOKAHEAD = 0.2;
const SCHEDULE_INTERVAL_MS = 50;

export interface AudioOptions {
  /** Read every time the output level is set. Default: always on. */
  readonly enabled?: () => boolean;
  /** Sound-effects volume 0 to 1, read every time the output level is set. Default 0.8. */
  readonly volume?: () => number;
  /** Music volume 0 to 1 (drones and `playMusic`), read with the others. Default 0.6. */
  readonly music?: () => number;
  /**
   * Extra seconds between playing a sound and hearing it that the browser does not
   * report, such as Bluetooth headphones; taken off `heardTime`. Default 0.
   */
  readonly delay?: () => number;
  /** Creates the audio context. Defaults to the browser's `AudioContext`. */
  readonly createContext?: () => AudioContext;
}

/**
 * Sound effects and a looping music track on one Web Audio context.
 *
 * Browsers start audio suspended until the player touches the page, so `unlock` must
 * run inside a touch, click or key handler; the experience does this on the first
 * one. Until then `play` does nothing. Audio is suspended while the page is hidden.
 */
export class Audio {
  private readonly options: AudioOptions;
  private context: AudioContext | null = null;
  /** Everything passes through here, then a limiter, so stacked sounds cannot clip. */
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private readonly bells = new Map<string, AudioBuffer>();
  private readonly drones = new Set<Drone>();
  private readonly resonators = new Set<Resonator>();
  /** Recent start times per sound, to cap how many identical sounds pile up. */
  private readonly recent = new Map<ZzfxParams, number[]>();
  private readonly cache = new Map<ZzfxParams, AudioBuffer>();
  private music: { readonly notes: readonly (number | null)[]; readonly options: MusicOptions } | null =
    null;
  private musicStep = 0;
  private nextNoteTime = 0;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private hidden = false;

  constructor(options: AudioOptions = {}) {
    this.options = options;
  }

  /** True once a context exists and is running. */
  get unlocked(): boolean {
    return this.context?.state === 'running';
  }

  /** Creates or resumes the audio context. Call from a user gesture. */
  unlock(): void {
    if (!this.context) {
      try {
        this.context = (this.options.createContext ?? (() => new AudioContext()))();
      } catch {
        return; // No Web Audio in this browser: stay silent.
      }
      const context = this.context;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.15;
      limiter.connect(context.destination);
      this.master = context.createGain();
      this.master.connect(limiter);
      this.effects = context.createGain();
      this.effects.connect(this.master);
      this.musicBus = context.createGain();
      this.musicBus.connect(this.master);
      this.applyLevel();
      for (const drone of this.drones) drone.attach(context, this.musicBus);
      for (const resonator of this.resonators) resonator.attach(context, this.effects);
    }
    if (!this.hidden && this.context.state !== 'running') void this.context.resume();
    this.startScheduler();
  }

  /** Seconds on the audio clock, which sounds are scheduled against; 0 before unlock. */
  get now(): number {
    return this.context?.currentTime ?? 0;
  }

  /**
   * The audio clock less the output delay: the time of the sound reaching the player's
   * ears now. Beats are judged and drawn against this. Null until sound is running.
   */
  heardTime(): number | null {
    const context = this.context;
    if (context?.state !== 'running') return null;
    const latency = context.outputLatency || context.baseLatency || 0;
    const extra = Math.max(0, this.options.delay?.() ?? 0);
    return context.currentTime - latency - (Number.isFinite(extra) ? extra : 0);
  }

  /** Re-reads `enabled` and the volumes. Call after any changes. Levels glide, so they never click. */
  applyLevel(): void {
    const context = this.context;
    if (!context || !this.master || !this.effects || !this.musicBus) return;
    const enabled = this.options.enabled?.() ?? true;
    const glide = (gain: GainNode, value: number): void => {
      gain.gain.setTargetAtTime(value, context.currentTime, 0.015);
    };
    glide(this.master, enabled ? 1 : 0);
    glide(this.effects, clamp01(this.options.volume?.() ?? 0.8));
    glide(this.musicBus, clamp01(this.options.music?.() ?? 0.6));
  }

  /** Plays a sound effect by name or ZzFX parameters. Silent until unlocked. */
  play(sound: SoundName | ZzfxParams, options: PlayOptions = {}): void {
    const context = this.context;
    const effects = this.effects;
    if (!context || !effects || context.state !== 'running') return;
    const params = typeof sound === 'string' ? SOUNDS[sound] : sound;
    // At most four of the same sound start in any 50 ms; more only add noise and clipping.
    const at = Math.max(context.currentTime, options.when ?? 0);
    const starts = (this.recent.get(params) ?? []).filter((time) => Math.abs(time - at) < 0.05);
    if (starts.length >= 4) return;
    starts.push(at);
    this.recent.set(params, starts);
    let buffer = this.cache.get(params);
    if (!buffer) {
      // Generated once without randomness, then varied by the pitch option.
      const samples = zzfxGenerate(params, context.sampleRate, () => 0.5);
      buffer = context.createBuffer(1, Math.max(1, samples.length), context.sampleRate);
      buffer.getChannelData(0).set(samples);
      this.cache.set(params, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = options.pitch ?? 1;
    const gain = context.createGain();
    gain.gain.value = options.volume ?? 1;
    source.connect(gain);
    gain.connect(effects);
    source.start(at);
  }

  /**
   * Strikes a singing-bowl bell at `freq` hertz (see `renderBell`). Tones are rounded to
   * a few steps and rendered once each, then pitched by playback rate.
   */
  bell(freq: number, tone: BellTone, options: Omit<PlayOptions, 'pitch'> = {}): void {
    const context = this.context;
    const effects = this.effects;
    if (!context || !effects || context.state !== 'running' || !(freq > 0)) return;
    const bend = Math.round(clamp01(tone.inharmonicity) * (BELL_STEPS - 1)) / (BELL_STEPS - 1);
    const ring = Math.round(clamp01(tone.sustain) * (BELL_STEPS - 1)) / (BELL_STEPS - 1);
    const key = `${bend}:${ring}`;
    let buffer = this.bells.get(key);
    if (!buffer) {
      const samples = renderBell({ inharmonicity: bend, sustain: ring }, context.sampleRate);
      buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.getChannelData(0).set(samples);
      this.bells.set(key, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = freq / BELL_BASE_HZ;
    const gain = context.createGain();
    gain.gain.value = options.volume ?? 1;
    source.connect(gain);
    gain.connect(effects);
    source.start(Math.max(context.currentTime, options.when ?? 0));
  }

  /**
   * A struck body that keeps ringing on the effects volume (see `Resonator`): strike it
   * and each strike adds to what is still sounding. It sounds once audio is unlocked.
   */
  resonator(settings: ResonatorSettings): Resonator {
    const resonator = new Resonator(settings, () => this.resonators.delete(resonator));
    this.resonators.add(resonator);
    if (this.context && this.effects) resonator.attach(this.context, this.effects);
    return resonator;
  }

  /**
   * Starts a held, beating tone on the music volume. It sounds once audio is unlocked,
   * glides to each new setting, and keeps going until stopped.
   */
  drone(settings: DroneSettings): Drone {
    const drone = new Drone(settings, () => this.drones.delete(drone));
    this.drones.add(drone);
    if (this.context && this.musicBus) drone.attach(this.context, this.musicBus);
    return drone;
  }

  /**
   * Loops a melody: one entry per eighth note, as semitones above A4 (0 is A4, -12 is
   * A3, 3 is C5), or null for a rest. Replaces any music already playing.
   */
  playMusic(notes: readonly (number | null)[], options: MusicOptions = {}): void {
    this.music = notes.length > 0 ? { notes, options } : null;
    this.musicStep = 0;
    this.nextNoteTime = 0;
    this.startScheduler();
  }

  stopMusic(): void {
    this.music = null;
  }

  /** Suspends output while the page is hidden and resumes it when shown. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.context) return;
    if (hidden) void this.context.suspend();
    else void this.context.resume();
  }

  dispose(): void {
    if (this.scheduler !== null) clearInterval(this.scheduler);
    this.scheduler = null;
    for (const drone of [...this.drones]) drone.stop();
    for (const resonator of [...this.resonators]) resonator.stop();
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.effects = null;
    this.musicBus = null;
  }

  private startScheduler(): void {
    if (this.scheduler !== null || !this.context) return;
    this.scheduler = setInterval(() => {
      this.scheduleMusic();
    }, SCHEDULE_INTERVAL_MS);
  }

  /** Schedules the music notes that fall inside the lookahead window. */
  private scheduleMusic(): void {
    const context = this.context;
    const master = this.master;
    const music = this.music;
    if (!context || !master || !music || context.state !== 'running') return;
    const step = 30 / (music.options.bpm ?? 120);
    if (this.nextNoteTime < context.currentTime) this.nextNoteTime = context.currentTime + 0.05;
    while (this.nextNoteTime < context.currentTime + LOOKAHEAD) {
      const note = music.notes[this.musicStep % music.notes.length];
      if (note !== null && note !== undefined) {
        const oscillator = context.createOscillator();
        oscillator.type = music.options.wave ?? 'triangle';
        oscillator.frequency.value = noteFrequency(note);
        const gain = context.createGain();
        const start = this.nextNoteTime;
        const end = start + step * 0.9;
        gain.gain.setValueAtTime(music.options.volume ?? 0.15, start);
        gain.gain.linearRampToValueAtTime(0, end);
        oscillator.connect(gain);
        gain.connect(this.musicBus ?? master);
        oscillator.start(start);
        oscillator.stop(end);
      }
      this.musicStep += 1;
      this.nextNoteTime += step;
    }
  }

  /** Runs one scheduling pass immediately. For tests. */
  tick(): void {
    this.scheduleMusic();
  }
}

/** A held, beating tone made by `Audio.drone`. */
export class Drone {
  private settings: DroneSettings;
  private nodes: {
    readonly context: BaseAudioContext;
    readonly low: OscillatorNode;
    readonly high: OscillatorNode;
    readonly filter: BiquadFilterNode;
    readonly gain: GainNode;
  } | null = null;
  private readonly onStop: () => void;
  private stopped = false;

  constructor(settings: DroneSettings, onStop: () => void) {
    this.settings = settings;
    this.onStop = onStop;
  }

  /** The settings it is gliding toward. */
  get current(): DroneSettings {
    return this.settings;
  }

  /** Glides to new settings; fields left out keep their values. */
  set(settings: Partial<DroneSettings>): void {
    this.settings = { ...this.settings, ...settings };
    this.apply(DRONE_GLIDE);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.onStop();
    const nodes = this.nodes;
    if (!nodes) return;
    const now = nodes.context.currentTime;
    nodes.gain.gain.setTargetAtTime(0, now, 0.05);
    nodes.low.stop(now + 0.4);
    nodes.high.stop(now + 0.4);
  }

  /** Builds the voices on a running context. Called by `Audio`. */
  attach(context: BaseAudioContext, output: AudioNode): void {
    if (this.nodes || this.stopped) return;
    const low = context.createOscillator();
    const high = context.createOscillator();
    low.type = 'triangle';
    high.type = 'triangle';
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    const gain = context.createGain();
    gain.gain.value = 0;
    low.connect(filter);
    high.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    this.nodes = { context, low, high, filter, gain };
    this.apply(0.3); // Fade in rather than start abruptly.
    low.start();
    high.start();
  }

  private apply(glide: number): void {
    const nodes = this.nodes;
    if (!nodes) return;
    const now = nodes.context.currentTime;
    const { freq, beatHz, volume, cutoff } = this.settings;
    nodes.low.frequency.setTargetAtTime(freq, now, glide);
    nodes.high.frequency.setTargetAtTime(freq + beatHz, now, glide);
    nodes.filter.frequency.setTargetAtTime(Math.max(40, cutoff), now, glide);
    nodes.gain.gain.setTargetAtTime(clamp01(volume) * 0.5, now, glide);
  }
}

/**
 * Vibrates for `pattern` milliseconds where supported (Android browsers; not iPhone).
 * Browsers refuse, and log an error, until the player has touched or clicked the page,
 * so this does nothing before then.
 */
export function vibrate(pattern: number | readonly number[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  if ('userActivation' in navigator && !navigator.userActivation.hasBeenActive) return false;
  try {
    return navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
  } catch {
    return false;
  }
}
