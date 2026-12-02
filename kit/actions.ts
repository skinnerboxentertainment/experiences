import { applyDeadZone } from './math.js';
import type { Vec2 } from './types.js';

export type ButtonSource = () => boolean;
export type AxisSource = () => Vec2;

export interface ButtonState {
  pressed: boolean;
  justPressed: boolean;
  justReleased: boolean;
}

interface ButtonBinding {
  readonly sources: ButtonSource[];
  readonly state: ButtonState;
}

interface AxisBinding {
  readonly sources: AxisSource[];
  value: Vec2;
}

/**
 * Named game actions fed by any mix of devices. Game code reads actions; only the
 * bindings know about touch, keyboard or gamepad.
 */
export class ActionMap<B extends string = string, A extends string = string> {
  private readonly buttons = new Map<B, ButtonBinding>();
  private readonly axes = new Map<A, AxisBinding>();

  /** Adds sources for a button action. The action is pressed while any source is. */
  bindButton(name: B, ...sources: ButtonSource[]): this {
    const binding = this.buttons.get(name);
    if (binding) binding.sources.push(...sources);
    else {
      const state = { pressed: false, justPressed: false, justReleased: false };
      this.buttons.set(name, { sources: [...sources], state });
    }
    return this;
  }

  /** Adds sources for a 2D axis action. The source with the largest deflection wins. */
  bindAxis(name: A, ...sources: AxisSource[]): this {
    const binding = this.axes.get(name);
    if (binding) binding.sources.push(...sources);
    else this.axes.set(name, { sources: [...sources], value: { x: 0, y: 0 } });
    return this;
  }

  /** Samples every source. Call once per frame, after the input system's update. */
  update(): void {
    for (const { sources, state } of this.buttons.values()) {
      let pressed = false;
      // Every source is read every frame so that latching sources are always drained.
      for (const source of sources) pressed = source() || pressed;
      state.justPressed = pressed && !state.pressed;
      state.justReleased = !pressed && state.pressed;
      state.pressed = pressed;
    }
    for (const binding of this.axes.values()) {
      let best: Vec2 = { x: 0, y: 0 };
      let bestLength = 0;
      for (const source of binding.sources) {
        const sample = source();
        const length = Math.hypot(sample.x, sample.y);
        if (length > bestLength) {
          best = sample;
          bestLength = length;
        }
      }
      binding.value =
        bestLength > 1 ? { x: best.x / bestLength, y: best.y / bestLength } : best;
    }
  }

  button(name: B): Readonly<ButtonState> {
    const binding = this.buttons.get(name);
    if (!binding) throw new Error(`Unbound button action: ${name}`);
    return binding.state;
  }

  /** Axis value with length 0..1. */
  axis(name: A): Vec2 {
    const binding = this.axes.get(name);
    if (!binding) throw new Error(`Unbound axis action: ${name}`);
    return binding.value;
  }
}

/** Tracks held keys by `KeyboardEvent.code` and releases them all when the window loses focus. */
export class Keyboard {
  private readonly target: EventTarget;
  private readonly held = new Set<string>();

  constructor(target: EventTarget = window) {
    this.target = target;
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
  }

  key(code: string): ButtonSource {
    return () => this.held.has(code);
  }

  /** Four keys as an axis; x is right, y is up. */
  axis(left: string, right: string, down: string, up: string): AxisSource {
    const level = (code: string): number => (this.held.has(code) ? 1 : 0);
    return () => ({ x: level(right) - level(left), y: level(up) - level(down) });
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.held.clear();
  }

  private readonly onKeyDown = (event: Event): void => {
    this.held.add((event as KeyboardEvent).code);
  };

  private readonly onKeyUp = (event: Event): void => {
    this.held.delete((event as KeyboardEvent).code);
  };

  private readonly onBlur = (): void => {
    this.held.clear();
  };
}

/** The parts of a `Gamepad` this module reads. */
export interface PadLike {
  readonly connected: boolean;
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
}

export type PadReader = () => readonly (PadLike | null)[];

const readPads: PadReader = () => navigator.getGamepads();

function firstPad(read: PadReader): PadLike | null {
  return read().find((pad) => pad?.connected) ?? null;
}

/** Button `index` on the first connected gamepad. */
export function gamepadButton(index: number, read: PadReader = readPads): ButtonSource {
  return () => firstPad(read)?.buttons[index]?.pressed ?? false;
}

/** A stick on the first connected gamepad; x is right, y is up. */
export function gamepadStick(
  side: 'left' | 'right',
  deadZone = 0.15,
  read: PadReader = readPads,
): AxisSource {
  const offset = side === 'left' ? 0 : 2;
  return () => {
    const pad = firstPad(read);
    if (!pad) return { x: 0, y: 0 };
    return applyDeadZone(pad.axes[offset] ?? 0, -(pad.axes[offset + 1] ?? 0), deadZone);
  };
}
