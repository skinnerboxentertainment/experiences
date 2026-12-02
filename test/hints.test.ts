import { describe, expect, it } from 'vitest';
import { injectBoot } from '../build/boot.js';
import { controlHints, keyLabel, type ControlsConfig } from '../engine/index.js';

const THIRD_PERSON: ControlsConfig = {
  move: 'stick',
  look: 'drag',
  buttons: [
    { id: 'jump', label: 'JUMP', key: 'Space', pad: 'a' },
    { id: 'use', label: 'USE', key: 'KeyE', pad: 'x' },
  ],
  hint: 'Find the key',
};

describe('keyLabel', () => {
  it('names keys the way players know them', () => {
    expect(keyLabel('KeyE')).toBe('E');
    expect(keyLabel('Digit1')).toBe('1');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('Escape')).toBe('Esc');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel('ArrowUp')).toBe('Up arrow');
  });
});

describe('controlHints', () => {
  it('describes touch controls, with the extra hint last', () => {
    expect(controlHints(THIRD_PERSON, 'touch')).toEqual([
      'Left thumb: move',
      'Drag: look around',
      'Pinch: zoom',
      'Buttons: JUMP, USE',
      'Find the key',
    ]);
  });

  it('swaps thumbs when left-handed', () => {
    expect(controlHints({ move: 'stick', look: 'stick' }, 'touch', true)).toEqual([
      'Right thumb: move',
      'Left thumb: aim',
      'Pinch: zoom',
    ]);
  });

  it('describes keyboard controls with key names', () => {
    expect(controlHints(THIRD_PERSON, 'keyboard')).toEqual([
      'W A S D: move',
      'Arrow keys: look',
      'Mouse wheel: zoom',
      'Space: JUMP',
      'E: USE',
      'Find the key',
    ]);
  });

  it('describes controller controls with Xbox button names', () => {
    expect(controlHints(THIRD_PERSON, 'gamepad')).toEqual([
      'Left stick: move',
      'Right stick: look',
      'Triggers: zoom',
      'A: JUMP',
      'X: USE',
      'Find the key',
    ]);
  });

  it('describes a D-pad scheme on every device', () => {
    const retro: ControlsConfig = {
      move: 'dpad',
      look: 'none',
      buttons: [{ id: 'a', label: 'A', key: 'KeyJ', pad: 'a' }],
    };
    expect(controlHints(retro, 'touch')).toEqual(['Left thumb: D-pad', 'Buttons: A']);
    expect(controlHints(retro, 'keyboard')).toEqual(['Arrow keys or W A S D: move', 'J: A']);
    expect(controlHints(retro, 'gamepad')).toEqual(['D-pad or left stick: move', 'A: A']);
  });

  it('leaves out controls a scheme does not have, and buttons with no binding', () => {
    const tapOnly: ControlsConfig = { move: 'none', look: 'none', buttons: [{ id: 'go', label: 'GO' }] };
    expect(controlHints(tapOnly, 'keyboard')).toEqual([]);
    expect(controlHints(tapOnly, 'gamepad')).toEqual([]);
    expect(controlHints(tapOnly, 'touch')).toEqual(['Buttons: GO']);
    expect(controlHints({ move: 'none', look: 'drag', hint: 'Tap the crystal' }, 'touch')).toEqual([
      'Drag: look around',
      'Pinch: zoom',
      'Tap the crystal',
    ]);
  });
});

describe('injectBoot', () => {
  const PAGE =
    '<!doctype html><html><head><title>Coin &amp; rush</title></head><body class="x">' +
    '<script type="module" src="./main.ts"></script></body></html>';

  it('puts the loading screen first in the body, titled from the page', () => {
    const html = injectBoot(PAGE);
    const body = html.indexOf('<body class="x">') + '<body class="x">'.length;
    expect(html.indexOf('<style>')).toBe(body);
    expect(html).toContain('<div class="xp-boot-title">Coin &amp; rush</div>');
    expect(html.indexOf('class="xp-boot"')).toBeLessThan(html.indexOf('src="./main.ts"'));
  });

  it('listens for the engine being ready and for uncaught errors', () => {
    const html = injectBoot(PAGE);
    expect(html).toContain("addEventListener('xp:ready'");
    expect(html).toContain("addEventListener('error'");
    expect(html).toContain("addEventListener('unhandledrejection'");
  });

  it('does not inject twice', () => {
    const once = injectBoot(PAGE);
    expect(injectBoot(once)).toBe(once);
  });

  it('refuses a page with no body', () => {
    expect(() => injectBoot('<html></html>')).toThrow('no <body> tag');
  });
});
