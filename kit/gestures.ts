import type { Pointer, PointerConsumer, PointerKind, ViewSize } from './types.js';

export interface GesturePoint {
  readonly x: number;
  readonly y: number;
  readonly kind: PointerKind;
}

export interface GestureTap extends GesturePoint {
  /** 1 for a single tap, 2 for the second tap of a double-tap, and so on. */
  readonly count: number;
  /**
   * When the finger landed, on the event clock (`performance.now()` in a browser). The
   * tap is reported after it lifts, on the next frame, so rhythm games that judge timing
   * by the touch should use this rather than the time the handler runs.
   */
  readonly downTime: number;
}

export interface GestureDrag extends GesturePoint {
  readonly dx: number;
  readonly dy: number;
}

export interface GestureDragEnd extends GesturePoint {
  /** Release velocity in CSS pixels per second. */
  readonly vx: number;
  readonly vy: number;
  /** True when the drag was interrupted by a second finger or a system cancel. */
  readonly cancelled: boolean;
}

export interface GesturePinch {
  /** Midpoint of the two fingers. */
  readonly x: number;
  readonly y: number;
  /** Midpoint movement since the previous pinch event. */
  readonly dx: number;
  readonly dy: number;
  /** Finger distance divided by the distance at the previous pinch event. */
  readonly scale: number;
  /** Radians since the previous pinch event; positive is clockwise on screen. */
  readonly rotation: number;
}

export interface GestureOptions {
  readonly name?: string;
  /** Limits the surface to part of the view. Defaults to accepting every pointer. */
  readonly hitTest?: (pointer: Pointer, view: ViewSize) => boolean;
  /** Movement in CSS pixels that turns a press into a drag. Default 10. */
  readonly tapSlop?: number;
  /** Longest press that still counts as a tap, in ms. Default 250. */
  readonly tapMaxMs?: number;
  /** Longest gap between taps of one multi-tap, in ms. Default 300. */
  readonly multiTapGapMs?: number;
  /** Farthest apart two taps of one multi-tap may land, in CSS pixels. Default 40. */
  readonly multiTapSlop?: number;
  /** Hold time before a long-press fires, in ms. Default 500. */
  readonly longPressMs?: number;
  /**
   * Whether a press that has fired a long-press can still become a drag by moving past
   * the slop: press, hold, then drag. Default false: after a long-press the press does
   * nothing more.
   */
  readonly dragAfterLongPress?: boolean;
  readonly onTap?: (event: GestureTap) => void;
  readonly onLongPress?: (event: GesturePoint) => void;
  readonly onDragStart?: (event: GesturePoint) => void;
  readonly onDrag?: (event: GestureDrag) => void;
  readonly onDragEnd?: (event: GestureDragEnd) => void;
  readonly onPinch?: (event: GesturePinch) => void;
}

/** `held`: a long-press has fired, and the press may still become a drag. */
type Mode = 'idle' | 'pending' | 'held' | 'dragging' | 'pinching' | 'spent';

interface PinchMetrics {
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  readonly angle: number;
}

interface TapRecord {
  readonly time: number;
  readonly x: number;
  readonly y: number;
  readonly count: number;
}

/**
 * Recognizes tap, multi-tap, long-press, one-finger drag and two-finger pinch/rotate/pan.
 *
 * Taps fire immediately; a double-tap arrives as a second tap event with `count: 2`
 * instead of delaying the first. After a long-press, or after one finger of a pinch
 * lifts, the remaining contact does nothing until every finger is up.
 */
export class GestureSurface implements PointerConsumer {
  readonly name: string;
  private readonly options: GestureOptions;
  private readonly tapSlop: number;
  private readonly tapMaxMs: number;
  private readonly multiTapGapMs: number;
  private readonly multiTapSlop: number;
  private readonly longPressMs: number;
  private readonly owned: Pointer[] = [];
  private mode: Mode = 'idle';
  private pinch: PinchMetrics | null = null;
  private lastTap: TapRecord | null = null;

  constructor(options: GestureOptions = {}) {
    this.options = options;
    this.name = options.name ?? 'gestures';
    this.tapSlop = options.tapSlop ?? 10;
    this.tapMaxMs = options.tapMaxMs ?? 250;
    this.multiTapGapMs = options.multiTapGapMs ?? 300;
    this.multiTapSlop = options.multiTapSlop ?? 40;
    this.longPressMs = options.longPressMs ?? 500;
  }

  onDown(pointer: Pointer, view: ViewSize): boolean {
    if (this.options.hitTest && !this.options.hitTest(pointer, view)) return false;
    const first = this.owned[0];
    this.owned.push(pointer);
    if (!first) {
      this.mode = 'pending';
    } else if (this.owned.length === 2 && (this.mode === 'pending' || this.mode === 'held' || this.mode === 'dragging')) {
      if (this.mode === 'dragging') this.endDrag(first, true);
      this.mode = 'pinching';
      this.pinch = this.measure();
    }
    return true;
  }

  onMove(pointer: Pointer): void {
    switch (this.mode) {
      case 'pending':
      case 'held': {
        if (pointer !== this.owned[0]) return;
        const dx = pointer.x - pointer.startX;
        const dy = pointer.y - pointer.startY;
        if (Math.hypot(dx, dy) <= this.tapSlop) return;
        this.mode = 'dragging';
        this.options.onDragStart?.({ x: pointer.startX, y: pointer.startY, kind: pointer.kind });
        this.options.onDrag?.({ x: pointer.x, y: pointer.y, dx, dy, kind: pointer.kind });
        return;
      }
      case 'dragging':
        if (pointer !== this.owned[0]) return;
        this.options.onDrag?.({
          x: pointer.x,
          y: pointer.y,
          dx: pointer.dx,
          dy: pointer.dy,
          kind: pointer.kind,
        });
        return;
      case 'pinching': {
        if (pointer !== this.owned[0] && pointer !== this.owned[1]) return;
        const previous = this.pinch;
        const next = this.measure();
        if (!previous || !next) return;
        this.pinch = next;
        const turn = next.angle - previous.angle;
        this.options.onPinch?.({
          x: next.x,
          y: next.y,
          dx: next.x - previous.x,
          dy: next.y - previous.y,
          scale: previous.distance > 0 ? next.distance / previous.distance : 1,
          rotation: Math.atan2(Math.sin(turn), Math.cos(turn)),
        });
        return;
      }
      case 'idle':
      case 'spent':
        return;
    }
  }

  onUp(pointer: Pointer): void {
    const index = this.release(pointer);
    if (this.mode === 'pending') this.tap(pointer);
    else if (this.mode === 'dragging') this.endDrag(pointer, false);
    else if (this.mode === 'pinching' && index < 2) this.mode = 'spent';
    this.settle();
  }

  onCancel(pointer: Pointer): void {
    const index = this.release(pointer);
    if (this.mode === 'dragging') this.endDrag(pointer, true);
    else if (this.mode === 'pinching' && index < 2) this.mode = 'spent';
    this.settle();
  }

  update(now: number): void {
    if (this.mode !== 'pending') return;
    const pointer = this.owned[0];
    if (!pointer || now - pointer.downTime < this.longPressMs) return;
    this.mode = this.options.dragAfterLongPress ? 'held' : 'spent';
    this.options.onLongPress?.({ x: pointer.x, y: pointer.y, kind: pointer.kind });
  }

  private release(pointer: Pointer): number {
    const index = this.owned.indexOf(pointer);
    if (index >= 0) this.owned.splice(index, 1);
    return index;
  }

  private settle(): void {
    if (this.owned.length > 0) return;
    this.mode = 'idle';
    this.pinch = null;
  }

  private tap(pointer: Pointer): void {
    if (pointer.time - pointer.downTime > this.tapMaxMs) return;
    const last = this.lastTap;
    const continues =
      last !== null &&
      pointer.time - last.time <= this.multiTapGapMs &&
      Math.hypot(pointer.x - last.x, pointer.y - last.y) <= this.multiTapSlop;
    const count = continues ? last.count + 1 : 1;
    this.lastTap = { time: pointer.time, x: pointer.x, y: pointer.y, count };
    this.options.onTap?.({ x: pointer.x, y: pointer.y, count, kind: pointer.kind, downTime: pointer.downTime });
  }

  private endDrag(pointer: Pointer, cancelled: boolean): void {
    this.options.onDragEnd?.({
      x: pointer.x,
      y: pointer.y,
      vx: pointer.vx,
      vy: pointer.vy,
      cancelled,
      kind: pointer.kind,
    });
  }

  private measure(): PinchMetrics | null {
    const [a, b] = this.owned;
    if (!a || !b) return null;
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }
}

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

/** Classifies a drag's release velocity (CSS pixels per second) as a swipe, or null if too slow. */
export function swipeDirection(vx: number, vy: number, minSpeed = 600): SwipeDirection | null {
  if (Math.hypot(vx, vy) < minSpeed) return null;
  if (Math.abs(vx) >= Math.abs(vy)) return vx > 0 ? 'right' : 'left';
  return vy > 0 ? 'down' : 'up';
}
