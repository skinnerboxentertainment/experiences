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
}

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
  /** Master volume 0 to 1, read every time the output level is set. Default 0.8. */
  readonly volume?: () => number;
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
  private master: GainNode | null = null;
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
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
      this.applyLevel();
    }
    if (!this.hidden && this.context.state !== 'running') void this.context.resume();
    this.startScheduler();
  }

  /** Re-reads `enabled` and `volume`. Call after either changes. */
  applyLevel(): void {
    if (!this.master) return;
    const enabled = this.options.enabled?.() ?? true;
    this.master.gain.value = enabled ? Math.max(0, Math.min(1, this.options.volume?.() ?? 0.8)) : 0;
  }

  /** Plays a sound effect by name or ZzFX parameters. Silent until unlocked. */
  play(sound: SoundName | ZzfxParams, options: PlayOptions = {}): void {
    const context = this.context;
    const master = this.master;
    if (!context || !master || context.state !== 'running') return;
    const params = typeof sound === 'string' ? SOUNDS[sound] : sound;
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
    gain.connect(master);
    source.start();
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
    void this.context?.close();
    this.context = null;
    this.master = null;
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
        gain.connect(master);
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
