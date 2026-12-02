import { describe, expect, it } from 'vitest';
import { Audio, SOUNDS, noteFrequency, zzfxGenerate } from '../engine/index.js';

/** Records what Audio asks of a Web Audio context. */
class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  readonly sampleRate = 44100;
  readonly destination = { name: 'destination' };
  readonly log: string[] = [];
  readonly gains: { gain: { value: number } }[] = [];
  buffersCreated = 0;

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
    const gain = {
      gain: {
        value: 1,
        setValueAtTime: () => undefined,
        linearRampToValueAtTime: () => undefined,
      },
      connect: () => undefined,
    };
    this.gains.push(gain);
    return gain;
  }

  createBuffer(_channels: number, length: number) {
    this.buffersCreated += 1;
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  createBufferSource() {
    return {
      buffer: null as unknown,
      playbackRate: { value: 1 },
      connect: () => undefined,
      start: () => {
        this.log.push('sound');
      },
    };
  }

  createOscillator() {
    return {
      type: 'sine',
      frequency: { value: 0 },
      connect: () => undefined,
      start: (at: number) => {
        this.log.push(`note@${at.toFixed(3)}`);
      },
      stop: () => undefined,
    };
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

  it('sets the master level from volume, and to zero when sound is off', () => {
    const { audio, context, settings } = rig({ enabled: true, volume: 0.5 });
    audio.unlock();
    const master = context.gains[0];
    expect(master?.gain.value).toBe(0.5);
    settings.enabled = false;
    audio.applyLevel();
    expect(master?.gain.value).toBe(0);
    settings.enabled = true;
    settings.volume = 7;
    audio.applyLevel();
    expect(master?.gain.value).toBe(1);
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
