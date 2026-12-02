import { describe, expect, it } from 'vitest';
import { CONTROL_OPTIONS, Controls, classicButtonLayout, dpadArea, type ControlsConfig } from '../engine/index.js';
import {
  ButtonCluster,
  DPad,
  Gamepads,
  Keyboard,
  Options,
  Router,
  normalizeDirection,
  quantizeDirection,
  type PadLike,
  type RawEvent,
} from '../kit/index.js';
import { FakeTarget, VIEW, frame, raw } from './helpers.js';

describe('quantizeDirection', () => {
  it('snaps to the nearest of 8 directions', () => {
    expect(quantizeDirection(1, 0.1, 8)).toEqual({ x: 1, y: 0 });
    expect(quantizeDirection(0.9, 0.8, 8)).toEqual({ x: 1, y: 1 });
    expect(quantizeDirection(-0.2, 1, 8)).toEqual({ x: 0, y: 1 });
    expect(quantizeDirection(-1, -0.9, 8)).toEqual({ x: -1, y: -1 });
    expect(quantizeDirection(0.1, -1, 8)).toEqual({ x: 0, y: -1 });
  });

  it('snaps to the dominant axis with 4 directions, choosing horizontal on an exact diagonal', () => {
    expect(quantizeDirection(0.9, 0.8, 4)).toEqual({ x: 1, y: 0 });
    expect(quantizeDirection(0.3, -0.9, 4)).toEqual({ x: 0, y: -1 });
    expect(quantizeDirection(1, 1, 4)).toEqual({ x: 1, y: 0 });
    expect(quantizeDirection(-1, 1, 4)).toEqual({ x: -1, y: 0 });
  });

  it('returns zero inside the dead zone', () => {
    expect(quantizeDirection(0.2, 0.1, 8, 0.3)).toEqual({ x: 0, y: 0 });
    expect(quantizeDirection(0, 0, 4)).toEqual({ x: 0, y: 0 });
  });

  it('never returns negative zero', () => {
    for (const [x, y] of [[0, 1], [0, -1], [-1, 0], [1, 0]] as const) {
      const result = quantizeDirection(x, y, 8);
      expect(Object.is(result.x, -0) || Object.is(result.y, -0)).toBe(false);
    }
  });
});

describe('normalizeDirection', () => {
  it('makes diagonals length 1 and leaves zero alone', () => {
    const diagonal = normalizeDirection({ x: 1, y: -1 });
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
    expect(normalizeDirection({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('DPad', () => {
  // Centre (100, 500), radius 60.
  function pad(directions: 4 | 8 = 8) {
    const router = new Router();
    const dpad = new DPad({ area: () => ({ x: 100, y: 500, radius: 60 }), directions });
    router.add(dpad);
    return { router, dpad };
  }

  it('reads the direction from the thumb, with up positive', () => {
    const { router, dpad } = pad();
    router.step(frame(0, raw('down', 1, 150, 450, 0)));
    expect(dpad.active).toBe(true);
    expect(dpad.direction).toEqual({ x: 1, y: 1 });
    expect(Math.hypot(dpad.value.x, dpad.value.y)).toBeCloseTo(1);
  });

  it('follows the thumb as it slides round without lifting', () => {
    const { router, dpad } = pad();
    router.step(frame(0, raw('down', 1, 150, 500, 0)));
    expect(dpad.direction).toEqual({ x: 1, y: 0 });
    router.step(frame(16, raw('move', 1, 100, 560, 16)));
    expect(dpad.direction).toEqual({ x: 0, y: -1 });
    router.step(frame(32, raw('move', 1, 40, 500, 32)));
    expect(dpad.direction).toEqual({ x: -1, y: 0 });
  });

  it('reads nothing in the middle, and nothing after release', () => {
    const { router, dpad } = pad();
    router.step(frame(0, raw('down', 1, 105, 505, 0)));
    expect(dpad.direction).toEqual({ x: 0, y: 0 });
    router.step(frame(16, raw('move', 1, 160, 500, 16), raw('up', 1, 160, 500, 20)));
    expect(dpad.active).toBe(false);
    expect(dpad.direction).toEqual({ x: 0, y: 0 });
  });

  it('allows only 4 directions when set to 4, and can be switched live', () => {
    const { router, dpad } = pad(4);
    router.step(frame(0, raw('down', 1, 150, 445, 0)));
    expect(dpad.direction).toEqual({ x: 0, y: 1 });
    dpad.directions = 8;
    router.step(frame(16, raw('move', 1, 151, 445, 16)));
    expect(dpad.direction).toEqual({ x: 1, y: 1 });
  });

  it('takes touches a little outside the cross, but not far away or while disabled', () => {
    const { router, dpad } = pad();
    router.step(frame(0, raw('down', 1, 100 + 80, 500, 0)));
    expect(dpad.active).toBe(true);
    router.step(frame(16, raw('up', 1, 180, 500, 16), raw('down', 2, 100 + 90, 500, 20)));
    expect(dpad.active).toBe(false);
    dpad.enabled = false;
    router.step(frame(32, raw('down', 3, 120, 500, 32)));
    expect(dpad.active).toBe(false);
  });
});

describe('ButtonCluster', () => {
  // A at (300, 100) and B at (380, 100), radius 45: they overlap between x = 335 and 345.
  function cluster() {
    const router = new Router();
    const buttons = new ButtonCluster({
      buttons: [
        { name: 'a', area: () => ({ x: 300, y: 100, radius: 45 }) },
        { name: 'b', area: () => ({ x: 380, y: 100, radius: 45 }) },
      ],
    });
    router.add(buttons);
    const [a, b] = buttons.buttons;
    if (!a || !b) throw new Error('missing buttons');
    return { router, buttons, a, b };
  }

  it('presses the button under the thumb and ignores touches elsewhere', () => {
    const { router, a, b } = cluster();
    router.step(frame(0, raw('down', 1, 600, 100, 0)));
    expect(router.activePointers()[0]?.owner).toBeNull();
    router.step(frame(16, raw('down', 2, 300, 110, 16)));
    expect([a.down, b.down]).toEqual([true, false]);
  });

  it('follows the thumb rolling from one button to the next', () => {
    const { router, a, b } = cluster();
    router.step(frame(0, raw('down', 1, 300, 100, 0)));
    router.step(frame(16, raw('move', 1, 340, 100, 16)));
    expect([a.down, b.down]).toEqual([true, true]);
    router.step(frame(32, raw('move', 1, 390, 100, 32)));
    expect([a.down, b.down]).toEqual([false, true]);
    router.step(frame(48, raw('up', 1, 390, 100, 48)));
    expect([a.down, b.down]).toEqual([false, false]);
  });

  it('keeps the thumb while it crosses a gap and presses buttons again on return', () => {
    const { router, a } = cluster();
    router.step(frame(0, raw('down', 1, 300, 100, 0), raw('move', 1, 300, 200, 8)));
    expect(a.down).toBe(false);
    expect(router.activePointers()[0]?.owner).toBe('buttons');
    router.step(frame(16, raw('move', 1, 300, 100, 16)));
    expect(a.down).toBe(true);
  });

  it('reports a press shorter than a frame once, including a quick roll onto a button', () => {
    const { router, a, b } = cluster();
    router.step(frame(0, raw('down', 1, 300, 100, 0), raw('move', 1, 380, 100, 4), raw('up', 1, 380, 100, 8)));
    expect([a.read(), b.read()]).toEqual([true, true]);
    expect([a.read(), b.read()]).toEqual([false, false]);
  });

  it('lets two thumbs hold different buttons', () => {
    const { router, a, b } = cluster();
    router.step(frame(0, raw('down', 1, 290, 100, 0), raw('down', 2, 395, 100, 2)));
    expect([a.down, b.down]).toEqual([true, true]);
    router.step(frame(16, raw('cancel', 1, 290, 100, 16)));
    expect([a.down, b.down]).toEqual([false, true]);
  });

  it('claims nothing while disabled', () => {
    const { router, buttons, a } = cluster();
    buttons.enabled = false;
    router.step(frame(0, raw('down', 1, 300, 100, 0)));
    expect(a.down).toBe(false);
  });
});

describe('classicButtonLayout', () => {
  it('places a pair diagonally with the primary up and outward, overlapping slightly', () => {
    const [primary, secondary] = classicButtonLayout(2, VIEW, 'right');
    if (!primary || !secondary) throw new Error('missing');
    expect(primary.x).toBeGreaterThan(secondary.x);
    expect(primary.y).toBeLessThan(secondary.y);
    const gap = Math.hypot(primary.x - secondary.x, primary.y - secondary.y);
    expect(gap).toBeLessThan(primary.radius + secondary.radius);
    expect(gap).toBeGreaterThan(Math.max(primary.radius, secondary.radius));
  });

  it('places four as a diamond: primary bottom, then right, left, top', () => {
    const [bottom, right, left, top] = classicButtonLayout(4, VIEW, 'right');
    if (!bottom || !right || !left || !top) throw new Error('missing');
    expect(bottom.y).toBeGreaterThan(right.y);
    expect(right.x).toBeGreaterThan(left.x);
    expect(top.y).toBeLessThan(left.y);
    for (const area of [bottom, right, left, top]) {
      expect(area.x + area.radius).toBeLessThanOrEqual(VIEW.width);
      expect(area.y + area.radius).toBeLessThanOrEqual(VIEW.height);
    }
  });

  it('keeps the D-pad reach clear of every button on a narrow phone', () => {
    const phone = { width: 360, height: 780 };
    const pad = dpadArea(phone, 'left');
    for (const area of classicButtonLayout(4, phone, 'right')) {
      const gap = Math.hypot(area.x - pad.x, area.y - pad.y) - area.radius - pad.radius * 1.4;
      expect(gap).toBeGreaterThan(0);
    }
  });

  it('shrinks on narrow screens, to a limit, and stays full size on wide ones', () => {
    expect(dpadArea({ width: 800, height: 600 }, 'left').radius).toBe(64);
    expect(dpadArea({ width: 412, height: 900 }, 'left').radius).toBeCloseTo(64 * (412 / 480));
    expect(dpadArea({ width: 200, height: 600 }, 'left').radius).toBe(48);
  });

  it('mirrors for the left side and keeps the D-pad on the opposite side', () => {
    const right = classicButtonLayout(4, VIEW, 'right');
    const left = classicButtonLayout(4, VIEW, 'left');
    expect(left.map((area) => area.x)).toEqual(right.map((area) => VIEW.width - area.x));
    expect(dpadArea(VIEW, 'left').x).toBeLessThan(VIEW.width / 2);
    expect(dpadArea(VIEW, 'right').x).toBeGreaterThan(VIEW.width / 2);
  });
});

describe('Controls with a D-pad', () => {
  const FOUR_BUTTONS: ControlsConfig = {
    move: 'dpad',
    look: 'none',
    buttons: [
      { id: 'a', label: 'A', key: 'KeyJ', pad: 'a' },
      { id: 'b', label: 'B', key: 'KeyK', pad: 'b' },
      { id: 'x', label: 'X', key: 'KeyU', pad: 'x' },
      { id: 'y', label: 'Y', key: 'KeyI', pad: 'y' },
    ],
  };

  function pad(axes: number[], pressed: number[] = []): PadLike {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 }));
    return { id: 'Xbox Wireless Controller', index: 0, connected: true, mapping: 'standard', buttons, axes };
  }

  function rig(config: ControlsConfig = FOUR_BUTTONS) {
    const router = new Router();
    const keys = new FakeTarget();
    const state = { pads: [] as PadLike[] };
    const keyboard = new Keyboard(keys.asEventTarget(), () => 0);
    const gamepads = new Gamepads({ read: () => state.pads });
    const options = new Options(CONTROL_OPTIONS);
    const controls = new Controls({ router, keyboard, gamepads, options }, config);
    const step = (now: number, ...events: RawEvent[]): void => {
      router.step(frame(now, ...events));
      gamepads.update(now);
      controls.update(0.016);
    };
    return { controls, keys, state, options, router, step };
  }

  it('moves in 8 snapped directions from the on-screen pad at full length', () => {
    const { controls, step } = rig();
    const centre = dpadArea(VIEW, 'left');
    step(0, raw('down', 1, centre.x + 40, centre.y - 40, 0));
    expect(controls.direction).toEqual({ x: 1, y: 1 });
    expect(Math.hypot(controls.move.x, controls.move.y)).toBeCloseTo(1);
  });

  it('snaps keyboard and controller input to the same directions, live-switchable to 4', () => {
    const { controls, keys, state, step } = rig();
    keys.emit('keydown', { code: 'ArrowUp' });
    keys.emit('keydown', { code: 'ArrowRight' });
    step(0);
    expect(controls.direction).toEqual({ x: 1, y: 1 });
    controls.directions = 4;
    step(16);
    expect(controls.direction).toEqual({ x: 1, y: 0 });
    keys.emit('keyup', { code: 'ArrowUp' });
    keys.emit('keyup', { code: 'ArrowRight' });

    state.pads = [pad([0.3, -0.9, 0, 0])];
    step(32);
    expect(controls.direction).toEqual({ x: 0, y: 1 });
    expect(controls.move).toEqual({ x: 0, y: 1 });
  });

  it('ignores a barely tilted stick', () => {
    const { controls, state, step } = rig();
    state.pads = [pad([0.2, 0, 0, 0])];
    step(0);
    expect(controls.move).toEqual({ x: 0, y: 0 });
  });

  it('lays buttons out as a diamond, rollable, each also on its key and pad button', () => {
    const { controls, keys, state, step } = rig();
    const [aArea, bArea] = classicButtonLayout(4, VIEW, 'right');
    if (!aArea || !bArea) throw new Error('missing');
    step(0, raw('down', 1, aArea.x, aArea.y, 0));
    expect(controls.button('a').justPressed).toBe(true);
    step(16, raw('move', 1, bArea.x, bArea.y, 16));
    expect(controls.button('a').justReleased).toBe(true);
    expect(controls.button('b').justPressed).toBe(true);
    step(32, raw('up', 1, bArea.x, bArea.y, 32));

    keys.emit('keydown', { code: 'KeyI' });
    step(48);
    expect(controls.button('y').pressed).toBe(true);
    state.pads = [pad([0, 0, 0, 0], [2])];
    step(64);
    expect(controls.button('x').pressed).toBe(true);
  });

  it('uses W A S D but not arrow keys for movement when the game also looks around', () => {
    const { controls, keys, step } = rig({ move: 'dpad', look: 'drag' });
    keys.emit('keydown', { code: 'ArrowLeft' });
    step(0);
    expect(controls.direction).toEqual({ x: 0, y: 0 });
    keys.emit('keydown', { code: 'KeyA' });
    step(16);
    expect(controls.direction).toEqual({ x: -1, y: 0 });
  });

  it('turns the pad and buttons off with the "never" option, and mirrors when left-handed', () => {
    const { controls, options, router, step } = rig();
    options.set('leftHanded', true);
    const right = dpadArea(VIEW, 'right');
    step(0, raw('down', 1, right.x + 40, right.y, 0));
    expect(controls.direction).toEqual({ x: 1, y: 0 });
    step(16, raw('up', 1, right.x + 40, right.y, 16));

    options.set('touchControls', 'never');
    step(32, raw('down', 2, right.x + 40, right.y, 32));
    expect(router.activePointers().map((a) => a.owner)).toEqual(['gestures']);
    expect(controls.direction).toEqual({ x: 0, y: 0 });
  });
});
