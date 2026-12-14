import { describe, expect, it } from 'vitest';
import { Audio, BELL_BASE_HZ, SOUNDS, noteFrequency, renderBell, zzfxGenerate } from '../engine/index.js';

interface FakeNode {
  readonly kind: string;
  readonly to: FakeNode[];
  connect: (target: FakeNode) => void;
}

/** A parameter whose scheduled targets take effect at once, so tests can read the outcome. */
function param(value = 1) {
  return {
    value,
    setValueAtTime(target: number) {
      this.value = target;
    },
    linearRampToValueAtTime: () => undefined,
    setTargetAtTime(target: number) {
      this.value = target;
    },
  };
}

function node<T extends object>(kind: string, extra: T): FakeNode & T {
  const to: FakeNode[] = [];
  return { kind, to, connect: (target: FakeNode) => to.push(target), ...extra };
}

/** Records what Audio asks of a Web Audio context. */
class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  readonly sampleRate = 44100;
  readonly destination = node('destination', {});
  readonly log: string[] = [];
  readonly gains: (FakeNode & { gain: ReturnType<typeof param> })[] = [];
  readonly oscillators: (FakeNode & { frequency: ReturnType<typeof param> })[] = [];
  readonly sources: (FakeNode & { playbackRate: { value: number } })[] = [];
  buffersCreated = 0;
  outputLatency = 0.02;
  baseLatency = 0.01;

  resume(): Promise<void> {
    this.state = 'running';
    this.log.push('resume');
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    this.log.push('suspend');
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }

  createGain() {
    const gain = node('gain', { gain: param() });
    this.gains.push(gain);
    return gain;
  }

  limiter: FakeNode | undefined;

  createDynamicsCompressor() {
    return (this.limiter = node('limiter', {
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    }));
  }

  createBiquadFilter() {
    return node('filter', { type: 'lowpass', frequency: param(), Q: param() });
  }

  createBuffer(_channels: number, length: number) {
    this.buffersCreated += 1;
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  createBufferSource() {
    const source = node('source', {
      buffer: null,
      playbackRate: { value: 1 },
      start: (at = 0) => {
        this.log.push(at > this.currentTime ? `sound@${at.toFixed(3)}` : 'sound');
      },
    });
    this.sources.push(source);
    return source;
  }

  createOscillator() {
    const oscillator = node('oscillator', {
      type: 'sine',
      frequency: param(0),
      start: (at?: number) => {
        this.log.push(at === undefined ? 'oscillator' : `note@${at.toFixed(3)}`);
      },
      stop: () => {
        this.log.push('stop');
      },
    });
    this.oscillators.push(oscillator);
    return oscillator;
  }
}

function rig(settings = { enabled: true, volume: 0.8 }) {
  const context = new FakeContext();
  let created = 0;
  const audio = new Audio({
    enabled: () => settings.enabled,
    volume: () => settings.volume,
    createContext: () => {
      created += 1;
      return context as unknown as AudioContext;
    },
  });
  return { audio, context, settings, created: () => created };
}

describe('zzfxGenerate', () => {
  it('produces the same samples for the same inputs', () => {
    const a = zzfxGenerate(SOUNDS.coin, 44100, () => 0.5);
    const b = zzfxGenerate(SOUNDS.coin, 44100, () => 0.5);
    expect(a).toEqual(b);
  });

  it('lasts attack + decay + sustain + release + delay seconds', () => {
    // attack 0.1, sustain 0.2, release 0.3 at 1000 samples per second.
    expect(zzfxGenerate([1, 0, 220, 0.1, 0.2, 0.3], 1000).length).toBe(600);
  });

  it('keeps every preset within the -1..1 range', () => {
    for (const params of Object.values(SOUNDS)) {
      const samples = zzfxGenerate(params, 44100, () => 0.5);
      expect(samples.length).toBeGreaterThan(0);
      expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1);
    }
  });
});

describe('renderBell', () => {
  it('peaks at 0.9 and ends in silence', () => {
    for (const tone of [
      { inharmonicity: 0, sustain: 0 },
      { inharmonicity: 1, sustain: 1 },
    ]) {
      const samples = renderBell(tone, 8000);
      expect(Math.max(...samples.map(Math.abs))).toBeCloseTo(0.9, 5);
      expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(1e-3);
    }
  });

  it('rings longer with more sustain', () => {
    expect(renderBell({ inharmonicity: 0, sustain: 1 }, 8000).length).toBeGreaterThan(
      renderBell({ inharmonicity: 0, sustain: 0 }, 8000).length * 3,
    );
  });

  it('repeats exactly once a cycle of its base pitch when pure, and not when stretched', () => {
    const rate = BELL_BASE_HZ * 40; // 40 samples per cycle.
    const drift = (inharmonicity: number): number => {
      const samples = renderBell({ inharmonicity, sustain: 1 }, rate);
      let total = 0;
      for (let i = 2000; i < 2400; i += 1) total += Math.abs((samples[i] ?? 0) - (samples[i + 40] ?? 0));
      return total;
    };
    expect(drift(1)).toBeGreaterThan(drift(0) * 3);
  });
});

describe('noteFrequency', () => {
  it('maps semitones above A4 to hertz', () => {
    expect(noteFrequency(0)).toBe(440);
    expect(noteFrequency(12)).toBe(880);
    expect(noteFrequency(-12)).toBe(220);
    expect(noteFrequency(3)).toBeCloseTo(523.25, 2);
  });
});

describe('Audio', () => {
  it('stays silent and creates no context until unlocked', () => {
    const { audio, context, created } = rig();
    audio.play('coin');
    expect(created()).toBe(0);
    expect(context.log).toEqual([]);
    expect(audio.unlocked).toBe(false);
  });

  it('creates one context on unlock, resumes it, and then plays', () => {
    const { audio, context, created } = rig();
    audio.unlock();
    audio.unlock();
    expect(created()).toBe(1);
    expect(audio.unlocked).toBe(true);
    audio.play('coin');
    expect(context.log.filter((entry) => entry === 'sound')).toHaveLength(1);
    audio.dispose();
  });

  it('generates each sound once and reuses it', () => {
    const { audio, context } = rig();
    audio.unlock();
    audio.play('jump');
    audio.play('jump');
    audio.play(SOUNDS.jump);
    expect(context.buffersCreated).toBe(1);
    audio.dispose();
  });

  it('routes effects and music through their own levels, a master switch and a limiter', () => {
    const { audio, context, settings } = rig({ enabled: true, volume: 0.5 });
    audio.unlock();
    const limiter = context.limiter;
    expect(limiter?.to).toEqual([context.destination]);
    const master = context.gains.find((gain) => gain.to.includes(limiter as FakeNode));
    const buses = context.gains.filter((gain) => gain.to.includes(master as FakeNode));
    expect(buses).toHaveLength(2);
    const [effects, music] = buses;
    expect(master?.gain.value).toBe(1);
    expect(effects?.gain.value).toBe(0.5);
    expect(music?.gain.value).toBe(0.6); // The default music volume.
    settings.enabled = false;
    audio.applyLevel();
    expect(master?.gain.value).toBe(0);
    settings.enabled = true;
    settings.volume = 7;
    audio.applyLevel();
    expect(effects?.gain.value).toBe(1);
    audio.dispose();
  });

  it('starts a sound at a given audio time', () => {
    const { audio, context } = rig();
    audio.unlock();
    audio.play('coin', { when: 0.5 });
    expect(context.log).toContain('sound@0.500');
    audio.dispose();
  });

  it('lets at most four of the same sound start within 50 ms', () => {
    const { audio, context } = rig();
    audio.unlock();
    for (let i = 0; i < 10; i += 1) audio.play('blip');
    audio.play('coin');
    expect(context.log.filter((entry) => entry === 'sound')).toHaveLength(5);
    context.currentTime = 0.1;
    audio.play('blip');
    expect(context.log.filter((entry) => entry === 'sound')).toHaveLength(6);
    audio.dispose();
  });

  it('reports the heard time as the audio clock less the output delay', () => {
    const { audio, context } = rig();
    expect(audio.heardTime()).toBeNull();
    audio.unlock();
    context.currentTime = 3;
    expect(audio.heardTime()).toBeCloseTo(2.98, 6);
    audio.dispose();
  });

  it('also takes off a delay the player sets, for headphones the browser does not report', () => {
    const context = new FakeContext();
    const audio = new Audio({ delay: () => 0.2, createContext: () => context as unknown as AudioContext });
    audio.unlock();
    context.currentTime = 3;
    expect(audio.heardTime()).toBeCloseTo(2.78, 6);
    audio.dispose();
  });

  it('pitches bells by playback rate, rendering each rounded tone once', () => {
    const { audio, context } = rig();
    audio.unlock();
    audio.bell(440, { inharmonicity: 0, sustain: 1 });
    audio.bell(330, { inharmonicity: 0.01, sustain: 0.99 });
    audio.bell(220, { inharmonicity: 1, sustain: 0 });
    expect(context.buffersCreated).toBe(2);
    expect(context.sources.map((source) => source.playbackRate.value)).toEqual([2, 1.5, 1]);
    audio.dispose();
  });

  it('starts a drone once unlocked, beating its second voice beatHz above the first', () => {
    const { audio, context } = rig();
    const drone = audio.drone({ freq: 110, beatHz: 4, volume: 0.5, cutoff: 800 });
    expect(context.oscillators).toHaveLength(0);
    audio.unlock();
    expect(context.oscillators.map((oscillator) => oscillator.frequency.value)).toEqual([110, 114]);
    drone.set({ beatHz: 0 });
    expect(context.oscillators.map((oscillator) => oscillator.frequency.value)).toEqual([110, 110]);
    drone.stop();
    expect(context.log.filter((entry) => entry === 'stop')).toHaveLength(2);
    audio.dispose();
  });

  it('suspends while hidden, and does not resume on unlock until shown again', () => {
    const { audio, context } = rig();
    audio.unlock();
    audio.setHidden(true);
    expect(context.state).toBe('suspended');
    audio.unlock();
    expect(context.state).toBe('suspended');
    audio.play('coin');
    expect(context.log).not.toContain('sound');
    audio.setHidden(false);
    expect(context.state).toBe('running');
    audio.dispose();
  });

  it('schedules music notes ahead in eighth-note steps, skipping rests, and loops', () => {
    const { audio, context } = rig();
    audio.unlock();
    // At 150 bpm an eighth note lasts 0.2 s, so a 0.2 s window holds one step at a time.
    audio.playMusic([0, null, 7], { bpm: 150 });
    audio.tick();
    context.currentTime = 0.2;
    audio.tick();
    context.currentTime = 0.4;
    audio.tick();
    context.currentTime = 0.6;
    audio.tick();
    expect(context.log.filter((entry) => entry.startsWith('note'))).toEqual([
      'note@0.000',
      'note@0.400',
      'note@0.600',
    ]);
    // After falling behind (a stalled tab), it restarts just ahead of now rather than catching up.
    // Step 4 (a rest) lands at 5.05 and step 5 at 5.25, instead of replaying the missed steps.
    context.currentTime = 5;
    audio.tick();
    context.currentTime = 5.2;
    audio.tick();
    expect(context.log.filter((entry) => entry.startsWith('note')).at(-1)).toBe('note@5.250');
    const count = context.log.filter((entry) => entry.startsWith('note')).length;
    audio.stopMusic();
    context.currentTime = 6;
    audio.tick();
    expect(context.log.filter((entry) => entry.startsWith('note'))).toHaveLength(count);
    audio.dispose();
  });
});

describe('Audio.resonator', () => {
  it('builds its modes once sound is unlocked, and a strike rings them', () => {
    const { audio, context } = rig();
    const body = audio.resonator({ freq: 440, decay: 0.2, volume: 0.5 });
    body.strike(1);
    expect(context.sources).toHaveLength(0);
    audio.unlock();
    body.strike(1);
    expect(context.sources).toHaveLength(1);
    const source = context.sources[0];
    // The click feeds a gain that fans out to one bandpass filter per mode.
    const level = source?.to[0] as unknown as FakeNode;
    expect(level.kind).toBe('gain');
    expect(level.to.map((target) => target.kind)).toEqual(['filter', 'filter', 'filter']);
    expect((level.to[0] as unknown as { frequency: { value: number } }).frequency.value).toBe(440);
  });

  it('bounds what strikes piling up at once can add', () => {
    const { audio, context } = rig();
    audio.unlock();
    const body = audio.resonator({ freq: 440, decay: 0.2, volume: 0.5 });
    for (let i = 0; i < 6; i++) body.strike(1);
    // 1 + 1 + 0.5 reaches the budget; the rest are dropped until the ring dies down.
    expect(context.sources).toHaveLength(3);
    context.currentTime = 2;
    body.strike(1);
    expect(context.sources).toHaveLength(4);
  });

  it('glides to a new pitch with the ringing carrying on', () => {
    const { audio, context } = rig();
    audio.unlock();
    const body = audio.resonator({ freq: 440, decay: 0.2, volume: 0.5 });
    body.strike(1);
    body.set({ freq: 880 });
    const level = context.sources[0]?.to[0] as unknown as FakeNode;
    expect((level.to[0] as unknown as { frequency: { value: number } }).frequency.value).toBe(880);
  });
});
