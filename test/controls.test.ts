import { describe, expect, it } from 'vitest';
import { Joystick, Router, TouchButton } from '../kit/index.js';
import { frame, raw } from './helpers.js';

function stick(): { router: Router; joystick: Joystick } {
  const router = new Router();
  const joystick = new Joystick({
    zone: (pointer, view) => pointer.x < view.width / 2,
    radius: 50,
    deadZone: 0.2,
  });
  router.add(joystick);
  return { router, joystick };
}

describe('Joystick', () => {
  it('centres where the thumb lands and reads zero until it moves', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 100, 400, 0)));
    expect(joystick.active).toBe(true);
    expect(joystick.origin).toEqual({ x: 100, y: 400 });
    expect(joystick.value).toEqual({ x: 0, y: 0 });
  });

  it('reads right as +x and up the screen as +y', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 100, 400, 0), raw('move', 1, 150, 400, 16)));
    expect(joystick.value.x).toBeCloseTo(1);
    expect(joystick.value.y).toBeCloseTo(0);

    router.step(frame(32, raw('move', 1, 100, 350, 32)));
    expect(joystick.value.x).toBeCloseTo(0);
    expect(joystick.value.y).toBeCloseTo(1);
  });

  it('reads zero inside the dead zone and rescales outside it', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 100, 400, 0), raw('move', 1, 105, 400, 16)));
    expect(joystick.value).toEqual({ x: 0, y: 0 });

    // 30 of 50 px is 0.6 deflection; (0.6 - 0.2) / (1 - 0.2) = 0.5.
    router.step(frame(32, raw('move', 1, 130, 400, 32)));
    expect(joystick.value.x).toBeCloseTo(0.5);
  });

  it('clamps deflection and the knob to the radius', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 100, 400, 0), raw('move', 1, 300, 400, 16)));
    expect(joystick.value.x).toBeCloseTo(1);
    expect(joystick.knob).toEqual({ x: 150, y: 400 });
  });

  it('declines pointers outside its zone and a second pointer while active', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 700, 400, 0)));
    expect(joystick.active).toBe(false);

    router.step(frame(16, raw('down', 2, 100, 400, 16), raw('down', 3, 120, 400, 20)));
    expect(router.activePointers().map((a) => a.owner)).toEqual([null, 'joystick', null]);
  });

  it('returns to zero on release and on cancel', () => {
    const { router, joystick } = stick();
    router.step(frame(0, raw('down', 1, 100, 400, 0), raw('move', 1, 150, 400, 16)));
    router.step(frame(32, raw('up', 1, 150, 400, 32)));
    expect(joystick.active).toBe(false);
    expect(joystick.value).toEqual({ x: 0, y: 0 });

    router.step(frame(48, raw('down', 2, 100, 400, 48), raw('move', 2, 150, 400, 60)));
    router.step(frame(64, raw('cancel', 2, 150, 400, 64)));
    expect(joystick.active).toBe(false);
    expect(joystick.value).toEqual({ x: 0, y: 0 });
  });

  it('applies a dead zone changed after construction', () => {
    const { router, joystick } = stick();
    joystick.deadZone = 0.8;
    router.step(frame(0, raw('down', 1, 100, 400, 0), raw('move', 1, 130, 400, 16)));
    expect(joystick.value).toEqual({ x: 0, y: 0 });
  });

  it('claims nothing while disabled', () => {
    const { router, joystick } = stick();
    joystick.enabled = false;
    router.step(frame(0, raw('down', 1, 100, 400, 0)));
    expect(joystick.active).toBe(false);
  });

  it('measures from a fixed centre when one is given', () => {
    const router = new Router();
    const joystick = new Joystick({
      zone: () => true,
      radius: 50,
      deadZone: 0,
      fixedCenter: (view) => ({ x: 100, y: view.height - 100 }),
    });
    router.add(joystick);
    router.step(frame(0, raw('down', 1, 125, 500, 0)));
    expect(joystick.origin).toEqual({ x: 100, y: 500 });
    expect(joystick.value.x).toBeCloseTo(0.5);
  });
});

describe('TouchButton', () => {
  function button(): { router: Router; jump: TouchButton } {
    const router = new Router();
    const jump = new TouchButton({ name: 'jump', area: () => ({ x: 700, y: 500, radius: 50 }) });
    router.add(jump);
    return { router, jump };
  }

  it('claims pointers inside its radius only', () => {
    const { router, jump } = button();
    router.step(frame(0, raw('down', 1, 600, 500, 0)));
    expect(jump.down).toBe(false);
    router.step(frame(16, raw('down', 2, 720, 510, 16)));
    expect(jump.down).toBe(true);
  });

  it('claims nothing while disabled', () => {
    const { router, jump } = button();
    jump.enabled = false;
    router.step(frame(0, raw('down', 1, 700, 500, 0)));
    expect(jump.read()).toBe(false);
  });

  it('stays down until every finger lifts', () => {
    const { router, jump } = button();
    router.step(frame(0, raw('down', 1, 700, 500, 0), raw('down', 2, 710, 500, 5)));
    router.step(frame(16, raw('up', 1, 700, 500, 16)));
    expect(jump.down).toBe(true);
    router.step(frame(32, raw('cancel', 2, 710, 500, 32)));
    expect(jump.down).toBe(false);
  });

  it('reports a press that began and ended inside one frame exactly once', () => {
    const { router, jump } = button();
    router.step(frame(0, raw('down', 1, 700, 500, 0), raw('up', 1, 700, 500, 8)));
    expect(jump.down).toBe(false);
    expect(jump.read()).toBe(true);
    expect(jump.read()).toBe(false);
  });
});
