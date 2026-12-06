import { describe, expect, it } from 'vitest';
import { CONTROL_OPTIONS, Controls, type ControlsConfig } from '../engine/index.js';
import { Gamepads, Keyboard, Options, Router, type PadLike, type RawEvent } from '../kit/index.js';
import { FakeTarget, frame, raw } from './helpers.js';

const DT = 0.016;
const JUMP = { id: 'jump', label: 'JUMP', key: 'Space', pad: 'a' } as const;

function pad(init: { axes?: number[]; pressed?: number[]; values?: Record<number, number> } = {}): PadLike {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  for (const index of init.pressed ?? []) buttons[index] = { pressed: true, value: 1 };
  for (const [index, value] of Object.entries(init.values ?? {})) {
    buttons[Number(index)] = { pressed: false, value };
  }
  return {
    id: 'Xbox Wireless Controller',
    index: 0,
    connected: true,
    mapping: 'standard',
    buttons,
    axes: init.axes ?? [0, 0, 0, 0],
  };
}

function rig(config: ControlsConfig = {}) {
  const router = new Router();
  const keys = new FakeTarget();
  const state = { clock: 0, pads: [] as PadLike[] };
  const keyboard = new Keyboard(keys.asEventTarget(), () => state.clock);
  const gamepads = new Gamepads({ read: () => state.pads });
  const options = new Options(CONTROL_OPTIONS);
  const controls = new Controls({ router, keyboard, gamepads, options }, config);
  return {
    router,
    keys,
    state,
    options,
    controls,
    /** One game-loop frame: route events, poll pads, sample controls. */
    step: (now: number, ...events: RawEvent[]): void => {
      state.clock = now;
      router.step(frame(now, ...events));
      gamepads.update(now);
      controls.update(DT);
    },
  };
}

describe('Controls', () => {
  describe('move', () => {
    it('comes from the on-screen stick in the bottom-left corner', () => {
      const { controls, step } = rig();
      step(0, raw('down', 1, 100, 400, 0), raw('move', 1, 160, 400, 8));
      expect(controls.moveStick?.active).toBe(true);
      expect(controls.move.x).toBeCloseTo(1);
      expect(controls.move.y).toBeCloseTo(0);
    });

    it('comes from WASD', () => {
      const { controls, keys, step } = rig();
      keys.emit('keydown', { code: 'KeyW' });
      step(0);
      expect(controls.move).toEqual({ x: 0, y: 1 });
    });

    it('comes from the left stick and the D-pad', () => {
      const { controls, state, step } = rig();
      state.pads = [pad({ axes: [0, -1, 0, 0] })];
      step(0);
      expect(controls.move.y).toBeCloseTo(1);

      state.pads = [pad({ pressed: [15] })];
      step(16);
      expect(controls.move).toEqual({ x: 1, y: 0 });
    });

    it('is off entirely when move is none', () => {
      const { controls, keys, step } = rig({ move: 'none' });
      keys.emit('keydown', { code: 'KeyW' });
      step(0, raw('down', 1, 100, 400, 0), raw('move', 1, 160, 400, 8));
      expect(controls.moveStick).toBeNull();
      expect(controls.move).toEqual({ x: 0, y: 0 });
    });
  });

  describe('look', () => {
    it('is the drag since the last frame, then returns to zero', () => {
      const { controls, step } = rig();
      step(0, raw('down', 1, 500, 100, 0), raw('move', 1, 560, 130, 8));
      expect(controls.look.x).toBeCloseTo(60 * 0.006);
      expect(controls.look.y).toBeCloseTo(30 * 0.006);
      step(16);
      expect(controls.look).toEqual({ x: 0, y: 0 });
    });

    it('scales with sensitivity and flips vertically when inverted', () => {
      const { controls, options, step } = rig();
      options.set('lookSensitivity', 2);
      options.set('invertY', true);
      step(0, raw('down', 1, 500, 100, 0), raw('move', 1, 560, 130, 8));
      expect(controls.look.x).toBeCloseTo(60 * 0.006 * 2);
      expect(controls.look.y).toBeCloseTo(-30 * 0.006 * 2);
    });

    it('comes from the right stick at a rate per second, up meaning look up', () => {
      const { controls, state, step } = rig();
      state.pads = [pad({ axes: [0, 0, 1, 0] })];
      step(0);
      expect(controls.look.x).toBeCloseTo(2.4 * DT);

      state.pads = [pad({ axes: [0, 0, 0, -1] })];
      step(16);
      expect(controls.look.y).toBeCloseTo(-2.4 * DT);
    });

    it('comes from the arrow keys', () => {
      const { controls, keys, step } = rig();
      keys.emit('keydown', { code: 'ArrowRight' });
      step(0);
      expect(controls.look.x).toBeCloseTo(2.4 * DT);
    });

    it('lets a drag that starts on a grabbed thing move it instead of looking', () => {
      const { controls, step } = rig();
      const moves: number[] = [];
      let ended = 0;
      // Only drags that start on the left half of the screen take hold.
      controls.onGrab({ hits: (start) => start.x < 400, move: (drag) => moves.push(drag.dx), end: () => (ended += 1) });
      step(0, raw('down', 1, 300, 100, 0), raw('move', 1, 360, 100, 8));
      expect(controls.grabbing).toBe(true);
      expect(controls.look).toEqual({ x: 0, y: 0 });
      // It keeps hold even when the finger moves off the thing.
      step(16, raw('move', 1, 460, 100, 16));
      expect(controls.look).toEqual({ x: 0, y: 0 });
      step(32, raw('up', 1, 460, 100, 32));
      expect(moves).toEqual([60, 100]);
      expect(ended).toBe(1);
      expect(controls.grabbing).toBe(false);
    });

    it('still takes hold when the finger rests before it moves', () => {
      const { controls, step } = rig();
      const moves: number[] = [];
      controls.onGrab({ hits: () => true, move: (drag) => moves.push(drag.dx) });
      step(0, raw('down', 1, 300, 100, 0));
      step(700);
      step(716, raw('move', 1, 330, 100, 716));
      expect(controls.grabbing).toBe(true);
      expect(moves).toEqual([30]);
    });

    it('looks around with a drag that starts off every grabber', () => {
      const { controls, step } = rig();
      const moves: number[] = [];
      controls.onGrab({ hits: (start) => start.x < 400, move: (drag) => moves.push(drag.dx) });
      step(0, raw('down', 1, 500, 100, 0), raw('move', 1, 560, 100, 8));
      expect(controls.grabbing).toBe(false);
      expect(controls.look.x).toBeCloseTo(60 * 0.006);
      expect(moves).toEqual([]);
    });

    it('stops grabbing once the grabber is removed', () => {
      const { controls, step } = rig();
      const remove = controls.onGrab({ hits: () => true, move: () => undefined });
      remove();
      step(0, raw('down', 1, 300, 100, 0), raw('move', 1, 360, 100, 8));
      expect(controls.look.x).toBeCloseTo(60 * 0.006);
    });

    it('ignores drags when look is none, but still reports them to drag listeners', () => {
      const { controls, step } = rig({ look: 'none' });
      const drags: number[] = [];
      controls.onDrag((drag) => drags.push(drag.dx));
      step(0, raw('down', 1, 500, 100, 0), raw('move', 1, 560, 100, 8));
      expect(controls.look).toEqual({ x: 0, y: 0 });
      expect(drags).toEqual([60]);
    });

    it('adds a second on-screen stick that feeds aim when look is stick', () => {
      const { controls, step } = rig({ look: 'stick' });
      step(0, raw('down', 1, 700, 400, 0), raw('move', 1, 700, 340, 8));
      expect(controls.aimStick?.active).toBe(true);
      expect(controls.aim.y).toBeCloseTo(1);
      expect(controls.look.y).toBeCloseTo(-2.4 * DT);
    });
  });

  describe('zoom', () => {
    it('is the pinch scale for that frame, then 1', () => {
      const { controls, step } = rig();
      step(0, raw('down', 1, 400, 100, 0), raw('down', 2, 500, 100, 2), raw('move', 2, 600, 100, 8));
      expect(controls.zoom).toBeCloseTo(2);
      step(16);
      expect(controls.zoom).toBe(1);
    });

    it('zooms in with the right trigger and out with the left', () => {
      const { controls, state, step } = rig();
      state.pads = [pad({ values: { 7: 1 } })];
      step(0);
      expect(controls.zoom).toBeGreaterThan(1);
      state.pads = [pad({ values: { 6: 1 } })];
      step(16);
      expect(controls.zoom).toBeLessThan(1);
    });

    it('accepts extra zoom, ignoring factors that are not positive', () => {
      const { controls, step } = rig();
      controls.addZoom(1.5);
      controls.addZoom(0);
      controls.addZoom(-2);
      step(0);
      expect(controls.zoom).toBeCloseTo(1.5);
    });
  });

  describe('buttons', () => {
    it('press from the on-screen button, its key, or its pad button', () => {
      const touch = rig({ buttons: [JUMP] });
      touch.step(0, raw('down', 1, 710, 490, 0));
      expect(touch.controls.button('jump')).toMatchObject({ pressed: true, justPressed: true });
      touch.step(16, raw('up', 1, 710, 490, 16));
      expect(touch.controls.button('jump')).toMatchObject({ pressed: false, justReleased: true });

      const key = rig({ buttons: [JUMP] });
      key.keys.emit('keydown', { code: 'Space' });
      key.step(0);
      expect(key.controls.button('jump').justPressed).toBe(true);

      const gamepad = rig({ buttons: [JUMP] });
      gamepad.state.pads = [pad({ pressed: [0] })];
      gamepad.step(0);
      expect(gamepad.controls.button('jump').justPressed).toBe(true);
    });

    it('take touches ahead of a stick that shares their corner', () => {
      const { controls, step } = rig({ look: 'stick', buttons: [JUMP] });
      step(0, raw('down', 1, 710, 490, 0));
      expect(controls.button('jump').pressed).toBe(true);
      expect(controls.aimStick?.active).toBe(false);
    });

    it('reject too many buttons, repeated ids and unknown ids', () => {
      const five = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id }));
      expect(() => rig({ buttons: five })).toThrow(RangeError);
      expect(() => rig({ buttons: [JUMP, JUMP] })).toThrow('Button ids must be unique');
      expect(() => rig().controls.button('fire')).toThrow('Unbound button action: fire');
    });
  });

  describe('taps', () => {
    it('reach listeners when no control claimed the touch, until unsubscribed', () => {
      const { controls, step } = rig({ buttons: [JUMP] });
      const taps: string[] = [];
      const off = controls.onTap((tap) => taps.push(`${tap.x},${tap.y}`));

      step(0, raw('down', 1, 400, 100, 0), raw('up', 1, 400, 100, 60));
      step(1000, raw('down', 2, 710, 490, 1000), raw('up', 2, 710, 490, 1060));
      expect(taps).toEqual(['400,100']);

      off();
      step(2000, raw('down', 3, 400, 100, 2000), raw('up', 3, 400, 100, 2060));
      expect(taps).toEqual(['400,100']);
    });

    it('report long presses', () => {
      const { controls, step } = rig();
      let pressed = 0;
      controls.onLongPress(() => {
        pressed += 1;
      });
      step(0, raw('down', 1, 400, 100, 0));
      step(600);
      expect(pressed).toBe(1);
    });
  });

  describe('options', () => {
    it('mirror the layout when left-handed', () => {
      const { controls, options, step } = rig({ buttons: [JUMP] });
      options.set('leftHanded', true);
      step(0, raw('down', 1, 700, 400, 0), raw('down', 2, 90, 490, 2));
      expect(controls.moveStick?.active).toBe(true);
      expect(controls.button('jump').pressed).toBe(true);
    });

    it('apply the dead zone to the on-screen stick', () => {
      const { controls, options, step } = rig();
      options.set('deadZone', 0.4);
      step(0, raw('down', 1, 100, 400, 0), raw('move', 1, 120, 400, 8));
      expect(controls.move).toEqual({ x: 0, y: 0 });
    });

    it('turn on-screen controls off, leaving touches to gestures', () => {
      const { controls, options, router, step } = rig({ buttons: [JUMP] });
      options.set('touchControls', 'never');
      step(0, raw('down', 1, 100, 400, 0), raw('down', 2, 710, 490, 2));
      expect(router.activePointers().map((a) => a.owner)).toEqual(['gestures', 'gestures']);
      expect(controls.touchVisible).toBe(false);
    });
  });

  describe('touchVisible', () => {
    it('is false when the scheme has no on-screen controls', () => {
      expect(rig({ move: 'none' }).controls.touchVisible).toBe(false);
    });

    it('follows the most recently used device in automatic mode', () => {
      const { controls, keys, state, step } = rig();
      expect(controls.touchVisible).toBe(true);

      state.clock = 10;
      keys.emit('keydown', { code: 'KeyW' });
      expect(controls.touchVisible).toBe(false);

      step(20, raw('down', 1, 400, 100, 20));
      expect(controls.touchVisible).toBe(true);

      state.pads = [pad({ pressed: [0] })];
      step(30);
      expect(controls.touchVisible).toBe(false);
    });

    it('is forced on by the always setting', () => {
      const { controls, keys, options, state } = rig();
      options.set('touchControls', 'always');
      state.clock = 10;
      keys.emit('keydown', { code: 'KeyW' });
      expect(controls.touchVisible).toBe(true);
    });
  });

  describe('acted', () => {
    it('is false while idle and true for one frame per action', () => {
      const { controls, keys, step } = rig({ buttons: [JUMP] });
      step(0);
      expect(controls.acted).toBe(false);

      step(16, raw('down', 1, 400, 100, 16), raw('up', 1, 400, 100, 60));
      expect(controls.acted).toBe(true);
      step(32);
      expect(controls.acted).toBe(false);

      keys.emit('keydown', { code: 'Space' });
      step(48);
      expect(controls.acted).toBe(true);
      keys.emit('keyup', { code: 'Space' });
      step(64);
      expect(controls.acted).toBe(false);

      keys.emit('keydown', { code: 'KeyD' });
      step(80);
      expect(controls.acted).toBe(true);
    });
  });

  describe('device', () => {
    it('follows the most recent input', () => {
      const { controls, keys, state, step } = rig();
      state.clock = 10;
      keys.emit('keydown', { code: 'KeyW' });
      expect(controls.device).toBe('keyboard');
      step(20, raw('down', 1, 400, 100, 20));
      expect(controls.device).toBe('touch');
      state.pads = [pad({ pressed: [0] })];
      step(30);
      expect(controls.device).toBe('gamepad');
    });
  });

  it('releases the router and stops following options on dispose', () => {
    const { controls, options, router, step } = rig({ buttons: [JUMP] });
    controls.dispose();
    options.set('touchControls', 'never');
    step(0, raw('down', 1, 100, 400, 0));
    expect(router.activePointers().map((a) => a.owner)).toEqual([null]);
    expect(controls.moveStick?.enabled).toBe(true);
  });
});
