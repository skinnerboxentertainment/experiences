import { describe, expect, it } from 'vitest';
import { meterFill, stripPosition } from '../engine/hud.js';
import { TipQueue, tuningUnlocked } from '../engine/tips.js';

function memory(seen: string[] = []): { has(key: string): boolean; add(key: string): void; seen: string[] } {
  return {
    seen,
    has: (key) => seen.includes(key),
    add: (key) => {
      seen.push(key);
    },
  };
}

describe('TipQueue', () => {
  it('shows a tip for its time, then nothing', () => {
    const tips = new TipQueue(memory(), 2);
    expect(tips.show('lock', 'Locked!')).toBe(true);
    expect(tips.update(0.1)).toBe('Locked!');
    expect(tips.update(1.5)).toBe('Locked!');
    expect(tips.update(0.5)).toBe(null);
  });

  it('shows each tip once ever, counting it seen when it starts showing', () => {
    const store = memory();
    const tips = new TipQueue(store, 1);
    tips.show('lock', 'Locked!');
    expect(store.seen).toEqual([]);
    tips.update(0);
    expect(store.seen).toEqual(['lock']);
    tips.update(2);
    expect(tips.show('lock', 'Locked!')).toBe(false);
    expect(new TipQueue(store).show('lock', 'Locked!')).toBe(false);
  });

  it('queues tips asked for together and does not repeat one already waiting', () => {
    const tips = new TipQueue(memory(), 1);
    tips.show('a', 'First');
    tips.show('b', 'Second');
    expect(tips.show('b', 'Second')).toBe(false);
    expect(tips.update(0)).toBe('First');
    expect(tips.update(1)).toBe('Second');
    expect(tips.update(1)).toBe(null);
  });

  it('holds the clock while held, and starts nothing new', () => {
    const tips = new TipQueue(memory(), 1);
    tips.show('a', 'First');
    expect(tips.update(5, true)).toBe(null);
    expect(tips.update(0)).toBe('First');
    expect(tips.update(5, true)).toBe('First');
    expect(tips.update(0.5)).toBe('First');
  });

  it('can take a tip down early', () => {
    const tips = new TipQueue(memory(), 5);
    tips.show('a', 'First');
    tips.show('b', 'Second');
    tips.update(0);
    tips.dismiss('b');
    expect(tips.update(0)).toBe('First');
    tips.dismiss('a');
    expect(tips.update(0)).toBe('Second');
  });
});

describe('tuningUnlocked', () => {
  it('stays hidden until ?tune is in the address, then is remembered', () => {
    expect(tuningUnlocked('', false)).toEqual({ show: false, remember: false });
    expect(tuningUnlocked('?tune', false)).toEqual({ show: true, remember: true });
    expect(tuningUnlocked('?tune=shake=off', false)).toEqual({ show: true, remember: true });
    expect(tuningUnlocked('?other=1', true)).toEqual({ show: true, remember: true });
  });

  it('hides again with ?tune=off', () => {
    expect(tuningUnlocked('?tune=off', true)).toEqual({ show: false, remember: false });
  });
});

describe('meterFill', () => {
  it('clamps to 0..1 and treats nonsense as empty', () => {
    expect(meterFill(0.4)).toBe(0.4);
    expect(meterFill(-1)).toBe(0);
    expect(meterFill(3)).toBe(1);
    expect(meterFill(Number.NaN)).toBe(0);
  });
});

describe('stripPosition', () => {
  it('puts the beat in the middle, early to the left and late to the right', () => {
    expect(stripPosition(0, 0.3)).toBe(0.5);
    expect(stripPosition(-0.15, 0.3)).toBeCloseTo(0.25);
    expect(stripPosition(0.15, 0.3)).toBeCloseTo(0.75);
  });

  it('pins taps beyond the strip to its ends, and nonsense to the middle', () => {
    expect(stripPosition(-1, 0.3)).toBe(0);
    expect(stripPosition(1, 0.3)).toBe(1);
    expect(stripPosition(Number.NaN, 0.3)).toBe(0.5);
    expect(stripPosition(0.1, 0)).toBe(0.5);
  });
});
