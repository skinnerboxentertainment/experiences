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

/**
 * Snaps a direction (x right, y up) to the nearest of 4 or 8 directions, returning
 * whole numbers: `{ x: 1, y: 1 }` is up-right. Inside `deadZone` (same units as the
 * input) it returns zero. In 4-way mode an exact diagonal resolves to horizontal.
 */
export function quantizeDirection(x: number, y: number, directions: 4 | 8, deadZone = 0): Vec2 {
  if (Math.hypot(x, y) <= deadZone || (x === 0 && y === 0)) return { x: 0, y: 0 };
  if (directions === 4) {
    return Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(y) };
  }
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  const angle = (sector * Math.PI) / 4;
  // Round away floating-point dust such as cos(90 degrees) = 6e-17.
  return { x: Math.round(Math.cos(angle)) || 0, y: Math.round(Math.sin(angle)) || 0 };
}

/** A whole-number direction scaled to length 1, so diagonals are not faster. */
export function normalizeDirection(direction: Vec2): Vec2 {
  const length = Math.hypot(direction.x, direction.y);
  return length === 0 ? { x: 0, y: 0 } : { x: direction.x / length, y: direction.y / length };
}

export interface DPadOptions {
  readonly name?: string;
  /** Centre and radius of the drawn cross. Touches up to 1.4 radii away are taken. */
  readonly area: (view: ViewSize) => ButtonArea;
  /** Default 8. */
  readonly directions?: 4 | 8;
  /** Fraction of the radius around the centre that reads as no direction. Default 0.25. */
  readonly deadZone?: number;
}

/** How far outside the drawn cross a touch still lands on it. */
const DPAD_REACH = 1.4;

/**
 * A fixed directional pad driven by one thumb. The direction follows the thumb's
 * angle from the centre, so sliding round the pad changes direction without lifting.
 */
export class DPad implements PointerConsumer {
  readonly name: string;
  readonly area: (view: ViewSize) => ButtonArea;
  /** May be changed at any time. */
  directions: 4 | 8;
  deadZone: number;
  /** When false the pad claims no new pointers. */
  enabled = true;
  private pointerId: number | null = null;
  private current: Vec2 = { x: 0, y: 0 };

  constructor(options: DPadOptions) {
    this.name = options.name ?? 'dpad';
    this.area = options.area;
    this.directions = options.directions ?? 8;
    this.deadZone = options.deadZone ?? 0.25;
  }

  /** Whole-number direction: x is -1, 0 or 1 (right positive), y likewise (up positive). */
  get direction(): Vec2 {
    return this.current;
  }

  /** The direction scaled to length 0 or 1. */
  get value(): Vec2 {
    return normalizeDirection(this.current);
  }

  get active(): boolean {
    return this.pointerId !== null;
  }

  onDown(pointer: Pointer, view: ViewSize): boolean {
    if (!this.enabled || this.pointerId !== null) return false;
    const area = this.area(view);
    if (Math.hypot(pointer.x - area.x, pointer.y - area.y) > area.radius * DPAD_REACH) return false;
    this.pointerId = pointer.id;
    this.track(pointer, view);
    return true;
  }

  onMove(pointer: Pointer, view: ViewSize): void {
    this.track(pointer, view);
  }

  onUp(): void {
    this.reset();
  }

  onCancel(): void {
    this.reset();
  }

  private track(pointer: Pointer, view: ViewSize): void {
    const area = this.area(view);
    this.current = quantizeDirection(
      (pointer.x - area.x) / area.radius,
      (area.y - pointer.y) / area.radius,
      this.directions,
      this.deadZone,
    );
  }

  private reset(): void {
    this.pointerId = null;
    this.current = { x: 0, y: 0 };
  }
}

export interface ClusterButton {
  readonly name: string;
  /** Hit circle; draw the button inside it. */
  readonly area: (view: ViewSize) => ButtonArea;
  /** True while a thumb is over the button. */
  readonly down: boolean;
  /** Like `TouchButton.read`: also true once for a press shorter than a frame. */
  read(): boolean;
}

export interface ButtonClusterOptions {
  readonly name?: string;
  readonly buttons: readonly { readonly name: string; readonly area: (view: ViewSize) => ButtonArea }[];
}

/**
 * A group of face buttons that a thumb can roll across, as on a physical pad: a
 * touch that starts on any button keeps pressing whichever buttons it is over as it
 * slides, including two at once where their hit circles overlap.
 */
export class ButtonCluster implements PointerConsumer {
  readonly name: string;
  readonly buttons: readonly ClusterButton[];
  /** When false the cluster claims no new pointers. */
  enabled = true;
  private readonly areas: readonly ((view: ViewSize) => ButtonArea)[];
  private readonly held = new Map<number, Set<number>>();
  private readonly latched: boolean[];

  constructor(options: ButtonClusterOptions) {
    this.name = options.name ?? 'buttons';
    this.areas = options.buttons.map((button) => button.area);
    this.latched = options.buttons.map(() => false);
    const isDown = (index: number): boolean => this.isDown(index);
    this.buttons = options.buttons.map((button, index) => ({
      name: button.name,
      area: button.area,
      get down(): boolean {
        return isDown(index);
      },
      read: (): boolean => {
        const pressed = this.isDown(index) || (this.latched[index] ?? false);
        this.latched[index] = false;
        return pressed;
      },
    }));
  }

  onDown(pointer: Pointer, view: ViewSize): boolean {
    if (!this.enabled) return false;
    const hits = this.hitsAt(pointer, view);
    if (hits.size === 0) return false;
    this.held.set(pointer.id, hits);
    for (const index of hits) this.latched[index] = true;
    return true;
  }

  onMove(pointer: Pointer, view: ViewSize): void {
    const before = this.held.get(pointer.id);
    if (!before) return;
    const hits = this.hitsAt(pointer, view);
    for (const index of hits) if (!before.has(index)) this.latched[index] = true;
    this.held.set(pointer.id, hits);
  }

  onUp(pointer: Pointer): void {
    this.held.delete(pointer.id);
  }

  onCancel(pointer: Pointer): void {
    this.held.delete(pointer.id);
  }

  private isDown(index: number): boolean {
    for (const hits of this.held.values()) if (hits.has(index)) return true;
    return false;
  }

  private hitsAt(pointer: Pointer, view: ViewSize): Set<number> {
    const hits = new Set<number>();
    this.areas.forEach((area, index) => {
      const { x, y, radius } = area(view);
      if (Math.hypot(pointer.x - x, pointer.y - y) <= radius) hits.add(index);
    });
    return hits;
  }
}
