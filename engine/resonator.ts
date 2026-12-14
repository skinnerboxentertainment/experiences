/**
 * A struck, ringing body: a few tuned resonant modes that keep sounding after each strike,
 * so the next strike lands on what is still ringing rather than starting a separate
 * sound. Each mode is a Web Audio bandpass filter fed a tiny click; the filter does the
 * ringing. Linear: strikes add up (and can reinforce or cancel), nothing more.
 */

/** One resonant mode, relative to the body's fundamental. */
export interface ResonatorMode {
  /** Frequency as a multiple of the fundamental. */
  readonly ratio: number;
  /** Loudness relative to the fundamental's. */
  readonly gain: number;
  /** Ring time as a multiple of the fundamental's; upper modes usually die sooner. */
  readonly decay: number;
}

export interface ResonatorSettings {
  /** The fundamental, in hertz. */
  readonly freq: number;
  /** Seconds for the fundamental to fall to about 37% (an amplitude time constant). */
  readonly decay: number;
  /** 0 to 1. */
  readonly volume: number;
  /** Defaults to `DEFAULT_MODES`: a bowl-like fundamental, near-octave and near-twelfth. */
  readonly modes?: readonly ResonatorMode[];
}

export const DEFAULT_MODES: readonly ResonatorMode[] = [
  { ratio: 1, gain: 1, decay: 1 },
  { ratio: 2.05, gain: 0.5, decay: 0.6 },
  { ratio: 3.1, gain: 0.25, decay: 0.45 },
];

/** Glide for changes of pitch, ring and volume, in seconds (a time constant). */
const GLIDE = 0.06;
/** How much stored strike energy a body takes before further strikes are scaled down. */
const STRIKE_BUDGET = 2.5;
/** Sharpest filter asked for: beyond this the ring is long enough and coefficients get touchy. */
const MAX_Q = 1500;

/**
 * The Q a Web Audio bandpass filter needs to ring for `decay` seconds (amplitude time
 * constant) at `freq`. For the bandpass type Q is a plain ratio, not decibels.
 * From the filter's pole radius: the ring falls by about alpha per sample, where
 * alpha = sin(w0) / (2Q).
 */
export function resonatorQ(freq: number, decay: number, sampleRate: number): number {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const q = (Math.max(1e-4, decay) * sampleRate * Math.sin(w0)) / 2;
  return Math.min(MAX_Q, Math.max(0.5, q));
}

/**
 * The gain that makes a unit click ring out at a peak of about 1 through a bandpass of
 * this Q, whatever its ring time: the filter's own peak response is about 2 alpha.
 */
export function resonatorMakeup(freq: number, q: number, sampleRate: number): number {
  const alpha = Math.sin((2 * Math.PI * freq) / sampleRate) / (2 * q);
  return (1 + alpha) / (2 * alpha);
}

/**
 * Bounds what fast strikes can pile into a body. `stored` is the strike energy still
 * ringing; a strike that would take it past the budget is scaled down so it lands at the
 * budget. Returns the strength to strike with.
 */
export function budgetedStrike(stored: number, strength: number, budget = STRIKE_BUDGET): number {
  const wanted = Math.max(0, strength);
  if (!(stored + wanted > budget)) return wanted;
  return Math.max(0, budget - stored);
}

interface ModeNodes {
  readonly mode: ResonatorMode;
  readonly filter: BiquadFilterNode;
  readonly gain: GainNode;
}

export class Resonator {
  private settings: ResonatorSettings;
  private nodes: {
    readonly context: BaseAudioContext;
    readonly modes: readonly ModeNodes[];
    readonly output: GainNode;
    readonly click: AudioBuffer;
  } | null = null;
  /** Strike energy still ringing, as of `storedAt` on the audio clock. */
  private stored = 0;
  private storedAt = 0;
  private readonly onStop: () => void;
  private stopped = false;

  constructor(settings: ResonatorSettings, onStop: () => void) {
    this.settings = settings;
    this.onStop = onStop;
  }

  get current(): ResonatorSettings {
    return this.settings;
  }

  /** Glides to new settings; fields left out keep their values. Ringing carries on. */
  set(settings: Partial<ResonatorSettings>): void {
    this.settings = { ...this.settings, ...settings };
    this.apply(GLIDE);
  }

  /** Strikes the body. `strength` around 1 is a firm strike; it is bounded when strikes pile up. */
  strike(strength: number, when?: number): void {
    const nodes = this.nodes;
    if (!nodes || this.stopped) return;
    const { context } = nodes;
    const at = Math.max(context.currentTime, when ?? 0);
    const decay = Math.max(0.01, this.settings.decay);
    this.stored *= Math.exp(-Math.max(0, at - this.storedAt) / decay);
    this.storedAt = at;
    const amount = budgetedStrike(this.stored, strength);
    if (amount <= 0) return;
    this.stored += amount;
    const source = context.createBufferSource();
    source.buffer = nodes.click;
    const level = context.createGain();
    level.gain.value = amount;
    source.connect(level);
    for (const mode of nodes.modes) level.connect(mode.filter);
    source.start(at);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.onStop();
    const nodes = this.nodes;
    if (nodes) nodes.output.gain.setTargetAtTime(0, nodes.context.currentTime, 0.05);
  }

  /** Builds the modes on a running context. Called by `Audio`. */
  attach(context: BaseAudioContext, output: AudioNode): void {
    if (this.nodes || this.stopped) return;
    // A three-sample click that sums to 1: flat enough across the modes' range, and
    // never heard itself, since only the filters' ringing reaches the output.
    const click = context.createBuffer(1, 3, context.sampleRate);
    click.getChannelData(0).set([0.25, 0.5, 0.25]);
    const out = context.createGain();
    out.gain.value = 0;
    out.connect(output);
    const modes = (this.settings.modes ?? DEFAULT_MODES).map((mode) => {
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      const gain = context.createGain();
      filter.connect(gain);
      gain.connect(out);
      return { mode, filter, gain };
    });
    this.nodes = { context, modes, output: out, click };
    this.apply(0);
  }

  private apply(glide: number): void {
    const nodes = this.nodes;
    if (!nodes) return;
    const { context } = nodes;
    const now = context.currentTime;
    const rate = context.sampleRate;
    const set = (target: AudioParam, value: number): void => {
      if (glide > 0) target.setTargetAtTime(value, now, glide);
      else target.value = value;
    };
    for (const { mode, filter, gain } of nodes.modes) {
      const freq = this.settings.freq * mode.ratio;
      // Modes near or past the top of the audible range are left silent.
      const audible = freq > 20 && freq < rate * 0.45;
      const q = resonatorQ(freq, this.settings.decay * mode.decay, rate);
      set(filter.frequency, audible ? freq : 1000);
      set(filter.Q, q);
      set(gain.gain, audible ? mode.gain * resonatorMakeup(freq, q, rate) : 0);
    }
    set(nodes.output.gain, Math.min(1, Math.max(0, this.settings.volume)));
  }
}
