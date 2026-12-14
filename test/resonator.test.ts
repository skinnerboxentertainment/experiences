import { describe, expect, it } from 'vitest';
import { budgetedStrike, resonatorMakeup, resonatorQ } from '../engine/index.js';

/**
 * Runs the click through a bandpass biquad exactly as the Web Audio specification defines
 * it (Q a plain ratio for this type), and returns its output.
 */
function ring(freq: number, q: number, rate: number, seconds: number): Float32Array {
  const w0 = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;
  const click = [0.25, 0.5, 0.25];
  const out = new Float32Array(Math.round(seconds * rate));
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let n = 0; n < out.length; n++) {
    const x = click[n] ?? 0;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[n] = y;
  }
  return out;
}

/** The loudest sample in a window, for reading a ring's envelope. */
function peak(samples: Float32Array, from: number, to: number): number {
  let best = 0;
  for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) best = Math.max(best, Math.abs(samples[i] ?? 0));
  return best;
}

describe('resonatorQ and resonatorMakeup', () => {
  const rate = 48000;
  for (const [freq, decay] of [
    [330, 0.06],
    [440, 0.15],
    [587, 0.3],
    [1800, 0.08],
  ] as const) {
    it(`rings ${freq} Hz for ${decay} s at a peak near 1`, () => {
      const q = resonatorQ(freq, decay, rate);
      const out = ring(freq, q, rate, decay * 3);
      const makeup = resonatorMakeup(freq, q, rate);
      const window = Math.round(rate / freq) * 2;
      // Loudness: a unit click comes out near 1 after makeup, whatever the ring time.
      expect(peak(out, 0, window) * makeup).toBeGreaterThan(0.75);
      expect(peak(out, 0, window) * makeup).toBeLessThan(1.25);
      // Ring time: one decay later the envelope has fallen to about 1/e.
      const at = Math.round(decay * rate);
      const ratio = peak(out, at, at + window) / peak(out, 0, window);
      expect(ratio).toBeGreaterThan(Math.exp(-1) * 0.85);
      expect(ratio).toBeLessThan(Math.exp(-1) * 1.15);
    });
  }

  it('keeps Q within a sane range for extreme asks', () => {
    expect(resonatorQ(440, 100, rate)).toBe(1500);
    expect(resonatorQ(440, 0, rate)).toBe(0.5);
  });
});

describe('budgetedStrike', () => {
  it('passes strikes through until the stored energy reaches the budget', () => {
    expect(budgetedStrike(0, 1)).toBe(1);
    expect(budgetedStrike(2, 1)).toBe(0.5);
    expect(budgetedStrike(2.5, 1)).toBe(0);
    expect(budgetedStrike(0, -1)).toBe(0);
  });
});
