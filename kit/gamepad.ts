import type { AxisSource, ButtonSource } from './actions.js';
import { applyDeadZone } from './math.js';

/** Button indices of the W3C "standard" gamepad mapping, under their Xbox names. */
export const XBOX_BUTTONS = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  view: 8,
  menu: 9,
  ls: 10,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
  home: 16,
} as const;

export type XboxButton = keyof typeof XBOX_BUTTONS;

/** The parts of a browser `Gamepad` this module reads. */
export interface PadLike {
  readonly id: string;
  readonly index: number;
  readonly connected: boolean;
  readonly mapping: string;
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly axes: readonly number[];
}

export type PadReader = () => readonly (PadLike | null)[];

/**
 * `xbox`: standard mapping and the id names an Xbox or XInput device.
 * `standard`: standard mapping from another maker; the same indices apply.
 * `unsupported`: the browser could not map it, so its indices mean nothing here.
 */
export type PadKind = 'xbox' | 'standard' | 'unsupported';

export interface PadInfo {
  readonly index: number;
  readonly id: string;
  readonly kind: PadKind;
}

export function classifyPad(pad: Pick<PadLike, 'id' | 'mapping'>): PadKind {
  if (pad.mapping !== 'standard') return 'unsupported';
  return /xbox|xinput|045e/i.test(pad.id) ? 'xbox' : 'standard';
}

export interface GamepadsOptions {
  /** Defaults to `navigator.getGamepads`. */
  readonly read?: PadReader;
  /** Radial stick dead zone, 0 to below 1. A function is re-read on every sample. Default 0.15. */
  readonly deadZone?: number | (() => number);
}

/** Deflection or trigger pull that counts as someone using a pad. */
const ACTIVITY_THRESHOLD = 0.5;

/**
 * Detects gamepads by polling and exposes the most recently used standard-mapped pad
 * as action-map sources. Browsers only reveal a pad after a button press on it, so a
 * pad plugged in earlier appears at its first press.
 */
export class Gamepads {
  /** Called once when a pad is first seen, including pads the browser could not map. */
  onConnect: ((pad: PadInfo) => void) | null = null;
  onDisconnect: ((pad: PadInfo) => void) | null = null;
  private readonly read: PadReader;
  private readonly deadZoneOption: number | (() => number);
  private readonly known = new Map<number, PadInfo>();
  private activeIndex: number | null = null;
  private activeAt = Number.NEGATIVE_INFINITY;

  constructor(options: GamepadsOptions = {}) {
    this.read = options.read ?? (() => navigator.getGamepads());
    this.deadZoneOption = options.deadZone ?? 0.15;
  }

  /** Time passed to the `update` that last saw a button, trigger or stick in use. */
  get lastActiveAt(): number {
    return this.activeAt;
  }

  /** The pad the sources read, or null when no standard-mapped pad is connected. */
  get pad(): PadInfo | null {
    const pad = this.current();
    return pad ? { index: pad.index, id: pad.id, kind: classifyPad(pad) } : null;
  }

  /** Call once per frame, before the action map's update. */
  update(now: number): void {
    const seen = new Set<number>();
    for (const pad of this.read()) {
      if (!pad?.connected) continue;
      seen.add(pad.index);
      let info = this.known.get(pad.index);
      if (info?.id !== pad.id) {
        info = { index: pad.index, id: pad.id, kind: classifyPad(pad) };
        this.known.set(pad.index, info);
        this.onConnect?.(info);
      }
      if (info.kind !== 'unsupported' && this.inUse(pad)) {
        this.activeIndex = pad.index;
        this.activeAt = now;
      }
    }
    for (const [index, info] of this.known) {
      if (seen.has(index)) continue;
      this.known.delete(index);
      if (this.activeIndex === index) this.activeIndex = null;
      this.onDisconnect?.(info);
    }
  }

  button(name: XboxButton): ButtonSource {
    const index: number = XBOX_BUTTONS[name];
    return () => this.current()?.buttons[index]?.pressed ?? false;
  }

  /** Trigger pull from 0 to 1. */
  trigger(side: 'left' | 'right'): () => number {
    const index: number = side === 'left' ? XBOX_BUTTONS.lt : XBOX_BUTTONS.rt;
    return () => this.current()?.buttons[index]?.value ?? 0;
  }

  /** A stick with the dead zone applied; x is right, y is up. */
  stick(side: 'left' | 'right'): AxisSource {
    const offset = side === 'left' ? 0 : 2;
    return () => {
      const pad = this.current();
      if (!pad) return { x: 0, y: 0 };
      const deadZone =
        typeof this.deadZoneOption === 'function' ? this.deadZoneOption() : this.deadZoneOption;
      return applyDeadZone(pad.axes[offset] ?? 0, -(pad.axes[offset + 1] ?? 0), deadZone);
    };
  }

  /** The D-pad as an axis; x is right, y is up. */
  dpad(): AxisSource {
    const level = (pad: PadLike, name: XboxButton): number =>
      pad.buttons[XBOX_BUTTONS[name]]?.pressed ? 1 : 0;
    return () => {
      const pad = this.current();
      if (!pad) return { x: 0, y: 0 };
      return { x: level(pad, 'right') - level(pad, 'left'), y: level(pad, 'up') - level(pad, 'down') };
    };
  }

  private current(): PadLike | null {
    let fallback: PadLike | null = null;
    for (const pad of this.read()) {
      if (!pad?.connected || pad.mapping !== 'standard') continue;
      if (pad.index === this.activeIndex) return pad;
      fallback ??= pad;
    }
    return fallback;
  }

  private inUse(pad: PadLike): boolean {
    if (pad.buttons.some((button) => button.pressed || button.value > ACTIVITY_THRESHOLD)) {
      return true;
    }
    const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
    return Math.hypot(lx, ly) > ACTIVITY_THRESHOLD || Math.hypot(rx, ry) > ACTIVITY_THRESHOLD;
  }
}
