import { applyDeadZone } from './math.js';
import type { Pointer, PointerConsumer, Vec2, ViewSize } from './types.js';

export interface JoystickOptions {
  readonly name?: string;
  /** Where a new pointer may start the stick. */
  readonly zone: (pointer: Pointer, view: ViewSize) => boolean;
  /** Travel from centre to full deflection, in CSS pixels. Default 60. */
  readonly radius?: number;
  /** Fraction of the radius that reads as zero. Default 0.15. */
  readonly deadZone?: number;
  /** Pins the stick centre. Without it the stick is floating: it centres where the thumb lands. */
  readonly fixedCenter?: (view: ViewSize) => Vec2;
}

/** A virtual analogue stick driven by one pointer. */
export class Joystick implements PointerConsumer {
  readonly name: string;
  readonly radius: number;
  /** Fraction of the radius that reads as zero. May be changed at any time. */
  deadZone: number;
  /** When false the stick claims no new pointers. */
  enabled = true;
  private readonly options: JoystickOptions;
  private pointerId: number | null = null;
  private center: Vec2 = { x: 0, y: 0 };
  private thumb: Vec2 = { x: 0, y: 0 };
  private output: Vec2 = { x: 0, y: 0 };

  constructor(options: JoystickOptions) {
    this.options = options;
    this.name = options.name ?? 'joystick';
    this.radius = options.radius ?? 60;
    this.deadZone = options.deadZone ?? 0.15;
  }

  /** Stick deflection with length 0..1. x is right, y is up the screen. */
  get value(): Vec2 {
    return this.output;
  }

  get active(): boolean {
    return this.pointerId !== null;
  }

  /** Stick centre in surface coordinates; meaningful while `active`. */
  get origin(): Vec2 {
    return this.center;
  }

  /** Thumb position clamped to the stick radius; meaningful while `active`. */
  get knob(): Vec2 {
    return this.thumb;
  }

  onDown(pointer: Pointer, view: ViewSize): boolean {
    if (!this.enabled || this.pointerId !== null || !this.options.zone(pointer, view)) {
      return false;
    }
    this.pointerId = pointer.id;
    this.center = this.options.fixedCenter?.(view) ?? { x: pointer.x, y: pointer.y };
    this.track(pointer);
    return true;
  }

  onMove(pointer: Pointer): void {
    this.track(pointer);
  }

  onUp(): void {
    this.reset();
  }

  onCancel(): void {
    this.reset();
  }

  private track(pointer: Pointer): void {
    const offsetX = pointer.x - this.center.x;
    const offsetY = pointer.y - this.center.y;
    const length = Math.hypot(offsetX, offsetY);
    const clamp = length > this.radius ? this.radius / length : 1;
    this.thumb = { x: this.center.x + offsetX * clamp, y: this.center.y + offsetY * clamp };
    this.output = applyDeadZone(
      (offsetX * clamp) / this.radius,
      (-offsetY * clamp) / this.radius,
      this.deadZone,
    );
  }

  private reset(): void {
    this.pointerId = null;
    this.output = { x: 0, y: 0 };
  }
}

export interface ButtonArea {
  readonly x: number;
  readonly y: number;
  /** Hit radius in CSS pixels. Make it larger than the drawn button. */
  readonly radius: number;
}

export interface TouchButtonOptions {
  readonly name?: string;
  readonly area: (view: ViewSize) => ButtonArea;
}

/** A circular on-screen button. Any number of fingers may hold it. */
export class TouchButton implements PointerConsumer {
  readonly name: string;
  readonly area: (view: ViewSize) => ButtonArea;
  /** When false the button claims no new pointers. */
  enabled = true;
  private readonly held = new Set<number>();
  private latched = false;

  constructor(options: TouchButtonOptions) {
    this.name = options.name ?? 'button';
    this.area = options.area;
  }

  /** True while at least one finger is on the button. */
  get down(): boolean {
    return this.held.size > 0;
  }

  /**
   * Polling read for an action map. Also returns true once for a press that began and
   * ended since the previous read, so a tap shorter than one frame is not lost.
   */
  read(): boolean {
    const pressed = this.down || this.latched;
    this.latched = false;
    return pressed;
  }

  onDown(pointer: Pointer, view: ViewSize): boolean {
    if (!this.enabled) return false;
    const area = this.area(view);
    if (Math.hypot(pointer.x - area.x, pointer.y - area.y) > area.radius) return false;
    this.held.add(pointer.id);
    this.latched = true;
    return true;
  }

  onUp(pointer: Pointer): void {
    this.held.delete(pointer.id);
  }

  onCancel(pointer: Pointer): void {
    this.held.delete(pointer.id);
  }
}
