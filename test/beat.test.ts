import { describe, expect, it } from 'vitest';
import { BeatClock } from '../engine/index.js';

describe('BeatClock', () => {
  it('counts beats from its start time at its tempo', () => {
    const clock = new BeatClock(120, 10);
    expect(clock.beatAt(10)).toBe(0);
    expect(clock.beatAt(11)).toBe(2);
    expect(clock.timeOfBeat(3)).toBe(11.5);
    expect(clock.period).toBe(0.5);
    expect(clock.phase(10.25)).toBeCloseTo(0.5, 9);
  });

  it('changes tempo without the beat count jumping', () => {
    const clock = new BeatClock(60);
    clock.setBpm(120, 4);
    expect(clock.beatAt(4)).toBe(4);
    expect(clock.beatAt(5)).toBe(6);
    expect(clock.timeOfBeat(6)).toBe(5);
    expect(clock.bpm).toBe(120);
  });

  it('moves onto another timeline, keeping the count', () => {
    const clock = new BeatClock(60);
    clock.rebase(100, 2);
    expect(clock.beatAt(2)).toBe(100);
    expect(clock.beatAt(3)).toBe(101);
  });

  it('finds the nearest beat on a grid and how early or late a time is', () => {
    const clock = new BeatClock(60);
    expect(clock.nearest(2.9)).toEqual({ beat: 3, offset: expect.closeTo(-0.1, 9) as number });
    expect(clock.nearest(3.05)).toEqual({ beat: 3, offset: expect.closeTo(0.05, 9) as number });
    expect(clock.nearest(3.4, 2).beat).toBe(3.5);
  });

  it('ignores a tempo that is not a positive number', () => {
    expect(new BeatClock(0).bpm).toBe(90);
    const clock = new BeatClock(100);
    clock.setBpm(Number.NaN, 1);
    expect(clock.bpm).toBe(90);
  });
});
