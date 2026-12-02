import { describe, expect, it } from 'vitest';
import { Gamepads, XBOX_BUTTONS, classifyPad, type PadInfo, type PadLike, type XboxButton } from '../kit/index.js';

const XBOX_ID = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';

interface PadInit {
  index?: number;
  id?: string;
  mapping?: string;
  connected?: boolean;
  pressed?: XboxButton[];
  values?: Partial<Record<XboxButton, number>>;
  axes?: number[];
}

function pad(init: PadInit = {}): PadLike {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  for (const name of init.pressed ?? []) buttons[XBOX_BUTTONS[name]] = { pressed: true, value: 1 };
  for (const [name, value] of Object.entries(init.values ?? {})) {
    buttons[XBOX_BUTTONS[name as XboxButton]] = { pressed: false, value };
  }
  return {
    index: init.index ?? 0,
    id: init.id ?? XBOX_ID,
    mapping: init.mapping ?? 'standard',
    connected: init.connected ?? true,
    buttons,
    axes: init.axes ?? [0, 0, 0, 0],
  };
}

/** A Gamepads instance reading from a list the test can replace. */
function rig(initial: (PadLike | null)[] = [], deadZone: number | (() => number) = 0) {
  let pads = initial;
  const gamepads = new Gamepads({ read: () => pads, deadZone });
  return {
    gamepads,
    plug: (next: (PadLike | null)[]): void => {
      pads = next;
    },
  };
}

describe('classifyPad', () => {
  it('recognizes Xbox and XInput ids on the standard mapping', () => {
    expect(classifyPad({ id: XBOX_ID, mapping: 'standard' })).toBe('xbox');
    expect(classifyPad({ id: 'Controller (Vendor: 045e Product: 0b13)', mapping: 'standard' })).toBe('xbox');
  });

  it('calls other standard-mapped pads standard', () => {
    expect(classifyPad({ id: 'DualSense Wireless Controller', mapping: 'standard' })).toBe('standard');
  });

  it('calls pads the browser could not map unsupported, whatever their id', () => {
    expect(classifyPad({ id: XBOX_ID, mapping: '' })).toBe('unsupported');
  });
});

describe('Gamepads', () => {
  it('announces each pad once when it appears and once when it goes', () => {
    const { gamepads, plug } = rig();
    const log: string[] = [];
    gamepads.onConnect = (info: PadInfo) => log.push(`+${info.index}:${info.kind}`);
    gamepads.onDisconnect = (info: PadInfo) => log.push(`-${info.index}`);

    gamepads.update(0);
    plug([pad(), null, pad({ index: 2, mapping: '' })]);
    gamepads.update(16);
    gamepads.update(32);
    plug([null, null, pad({ index: 2, mapping: '' })]);
    gamepads.update(48);
    plug([pad()]);
    gamepads.update(64);

    expect(log).toEqual(['+0:xbox', '+2:unsupported', '-0', '+0:xbox', '-2']);
  });

  it('treats a disconnected entry as absent', () => {
    const { gamepads } = rig([pad({ connected: false, pressed: ['a'] })]);
    gamepads.update(0);
    expect(gamepads.pad).toBeNull();
    expect(gamepads.button('a')()).toBe(false);
  });

  it('reads buttons by their Xbox names', () => {
    const { gamepads } = rig([pad({ pressed: ['a', 'menu', 'rb'] })]);
    expect(gamepads.button('a')()).toBe(true);
    expect(gamepads.button('menu')()).toBe(true);
    expect(gamepads.button('rb')()).toBe(true);
    expect(gamepads.button('b')()).toBe(false);
  });

  it('reads trigger pull as 0 to 1', () => {
    const { gamepads } = rig([pad({ values: { lt: 0.25, rt: 1 } })]);
    expect(gamepads.trigger('left')()).toBe(0.25);
    expect(gamepads.trigger('right')()).toBe(1);
  });

  it('flips stick y so that up is positive', () => {
    const { gamepads } = rig([pad({ axes: [0.5, -0.5, 0, 1] })]);
    const left = gamepads.stick('left')();
    expect(left.x).toBeGreaterThan(0);
    expect(left.y).toBeGreaterThan(0);
    expect(gamepads.stick('right')().y).toBeCloseTo(-1);
  });

  it('applies a fixed dead zone, and a dead zone function on every read', () => {
    const fixed = rig([pad({ axes: [0.2, 0, 0, 0] })], 0.3).gamepads;
    expect(fixed.stick('left')()).toEqual({ x: 0, y: 0 });

    let deadZone = 0.3;
    const live = rig([pad({ axes: [0.2, 0, 0, 0] })], () => deadZone).gamepads.stick('left');
    expect(live()).toEqual({ x: 0, y: 0 });
    deadZone = 0;
    expect(live().x).toBeCloseTo(0.2);
  });

  it('reads the D-pad as an axis with up positive', () => {
    const { gamepads } = rig([pad({ pressed: ['up', 'left'] })]);
    expect(gamepads.dpad()()).toEqual({ x: -1, y: 1 });
  });

  it('reads zero from every source when no pad is connected', () => {
    const { gamepads } = rig([null]);
    gamepads.update(0);
    expect(gamepads.button('a')()).toBe(false);
    expect(gamepads.trigger('right')()).toBe(0);
    expect(gamepads.stick('left')()).toEqual({ x: 0, y: 0 });
    expect(gamepads.dpad()()).toEqual({ x: 0, y: 0 });
    expect(gamepads.lastActiveAt).toBe(Number.NEGATIVE_INFINITY);
  });

  it('follows whichever pad was used most recently', () => {
    const { gamepads, plug } = rig([pad({ index: 0 }), pad({ index: 1, id: 'DualSense Wireless Controller' })]);
    gamepads.update(0);
    expect(gamepads.pad?.index).toBe(0);
    expect(gamepads.lastActiveAt).toBe(Number.NEGATIVE_INFINITY);

    plug([pad({ index: 0 }), pad({ index: 1, id: 'DualSense Wireless Controller', pressed: ['a'] })]);
    gamepads.update(100);
    expect(gamepads.pad).toEqual({ index: 1, id: 'DualSense Wireless Controller', kind: 'standard' });
    expect(gamepads.button('a')()).toBe(true);
    expect(gamepads.lastActiveAt).toBe(100);

    plug([pad({ index: 0, axes: [0.9, 0, 0, 0] }), pad({ index: 1, id: 'DualSense Wireless Controller' })]);
    gamepads.update(200);
    expect(gamepads.pad?.index).toBe(0);
    expect(gamepads.lastActiveAt).toBe(200);
  });

  it('does not count a resting pad as activity', () => {
    const { gamepads } = rig([pad({ axes: [0.1, -0.1, 0.05, 0], values: { rt: 0.2 } })]);
    gamepads.update(50);
    expect(gamepads.lastActiveAt).toBe(Number.NEGATIVE_INFINITY);
  });

  it('never reads or activates a pad the browser could not map', () => {
    const { gamepads } = rig([pad({ mapping: '', pressed: ['a'], axes: [1, 0, 0, 0] })]);
    gamepads.update(10);
    expect(gamepads.pad).toBeNull();
    expect(gamepads.button('a')()).toBe(false);
    expect(gamepads.lastActiveAt).toBe(Number.NEGATIVE_INFINITY);
  });

  it('falls back to another pad when the active one disconnects', () => {
    const { gamepads, plug } = rig([pad({ index: 0 }), pad({ index: 1, pressed: ['b'] })]);
    gamepads.update(0);
    expect(gamepads.pad?.index).toBe(1);

    plug([pad({ index: 0, pressed: ['x'] }), null]);
    gamepads.update(16);
    expect(gamepads.pad?.index).toBe(0);
    expect(gamepads.button('x')()).toBe(true);
  });
});
