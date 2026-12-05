import { describe, expect, it } from 'vitest';
import { motionReduced } from '../engine/control-options.js';

describe('motionReduced', () => {
  it('follows the device on auto, and the player otherwise', () => {
    expect(motionReduced('auto', true)).toBe(true);
    expect(motionReduced('auto', false)).toBe(false);
    expect(motionReduced('full', true)).toBe(false);
    expect(motionReduced('reduced', false)).toBe(true);
  });
});
