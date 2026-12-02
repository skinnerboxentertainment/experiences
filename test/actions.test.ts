import { describe, expect, it } from 'vitest';
import {
  ActionMap,
  Keyboard,
  applyDeadZone,
  gamepadButton,
  gamepadStick,
  toNdc,
  type PadLike,
} from '../kit/index.js';
import { FakeTarget } from './helpers.js';

describe('ActionMap', () => {
  it('reports press and release edges for exactly one update each', () => {
    let held = false;
    const actions = new ActionMap<'fire'>().bindButton('fire', () => held);

    actions.update();
    expect(actions.button('fire')).toEqual({ pressed: false, justPressed: false, justReleased: false });

    held = true;
    actions.update();
    expect(actions.button('fire')).toEqual({ pressed: true, justPressed: true, justReleased: false });
    actions.update();
    expect(actions.button('fire')).toEqual({ pressed: true, justPressed: false, justReleased: false });

    held = false;
    actions.update();
    expect(actions.button('fire')).toEqual({ pressed: false, justPressed: false, justReleased: true });
  });

  it('is pressed while any source is, and reads every source each update', () => {
    let reads = 0;
    const actions = new ActionMap<'fire'>()
      .bindButton('fire', () => true)
      .bindButton('fire', () => {
        reads += 1;
        return false;
      });
    actions.update();
    expect(actions.button('fire').pressed).toBe(true);
    expect(reads).toBe(1);
  });

  it('takes the axis source with the largest deflection', () => {
    const actions = new ActionMap<never, 'move'>().bindAxis(
      'move',
      () => ({ x: 0.2, y: 0 }),
      () => ({ x: 0, y: -0.7 }),
    );
    actions.update();
    expect(actions.axis('move')).toEqual({ x: 0, y: -0.7 });
  });

  it('limits an axis to length 1', () => {
    const actions = new ActionMap<never, 'move'>().bindAxis('move', () => ({ x: 1, y: 1 }));
    actions.update();
    const { x, y } = actions.axis('move');
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(x).toBeCloseTo(Math.SQRT1_2);
  });

  it('throws for an action that was never bound', () => {
    const actions = new ActionMap();
    expect(() => actions.button('nope')).toThrow('Unbound button action: nope');
    expect(() => actions.axis('nope')).toThrow('Unbound axis action: nope');
  });
});

describe('Keyboard', () => {
  it('tracks held keys by code and builds an axis from four of them', () => {
    const target = new FakeTarget();
    const keyboard = new Keyboard(target.asEventTarget());
    const space = keyboard.key('Space');
    const move = keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW');

    target.emit('keydown', { code: 'Space' });
    target.emit('keydown', { code: 'KeyW' });
    target.emit('keydown', { code: 'KeyA' });
    expect(space()).toBe(true);
    expect(move()).toEqual({ x: -1, y: 1 });

    target.emit('keyup', { code: 'KeyA' });
    expect(move()).toEqual({ x: 0, y: 1 });
  });

  it('releases everything on blur and stops listening on dispose', () => {
    const target = new FakeTarget();
    const keyboard = new Keyboard(target.asEventTarget());
    const space = keyboard.key('Space');

    target.emit('keydown', { code: 'Space' });
    target.emit('blur');
    expect(space()).toBe(false);

    keyboard.dispose();
    expect(target.listenerCount()).toBe(0);
  });
});

describe('gamepad sources', () => {
  const pad: PadLike = {
    connected: true,
    buttons: [{ pressed: false }, { pressed: true }],
    axes: [0.5, -1, 0.05, 0.05],
  };

  it('reads the first connected pad', () => {
    const read = (): (PadLike | null)[] => [null, { ...pad, connected: false }, pad];
    expect(gamepadButton(1, read)()).toBe(true);
    expect(gamepadButton(0, read)()).toBe(false);
    expect(gamepadButton(7, read)()).toBe(false);
  });

  it('flips stick y so that up is positive, and applies the dead zone', () => {
    const read = (): PadLike[] => [pad];
    const left = gamepadStick('left', 0, read)();
    expect(left.x).toBeGreaterThan(0);
    expect(left.y).toBeGreaterThan(0);
    expect(Math.hypot(left.x, left.y)).toBeCloseTo(1);
    expect(gamepadStick('right', 0.15, read)()).toEqual({ x: 0, y: 0 });
  });

  it('reads zero with no pad connected', () => {
    expect(gamepadButton(0, () => [])()).toBe(false);
    expect(gamepadStick('left', 0.15, () => [null])()).toEqual({ x: 0, y: 0 });
  });
});

describe('math', () => {
  it('applyDeadZone keeps direction and rescales magnitude', () => {
    expect(applyDeadZone(0.1, 0, 0.2)).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone(0.6, 0, 0.2).x).toBeCloseTo(0.5);
    expect(applyDeadZone(0, -3, 0.2).y).toBeCloseTo(-1);
  });

  it('toNdc maps the surface corners to -1..1 with y up', () => {
    const view = { width: 800, height: 600 };
    expect(toNdc(0, 0, view)).toEqual({ x: -1, y: 1 });
    expect(toNdc(800, 600, view)).toEqual({ x: 1, y: -1 });
    expect(toNdc(400, 300, view)).toEqual({ x: 0, y: 0 });
  });
});
