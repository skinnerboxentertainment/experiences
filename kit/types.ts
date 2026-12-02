export type PointerKind = 'touch' | 'mouse' | 'pen';

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

/** One device sample, already converted to surface-local coordinates. */
export interface RawEvent {
  readonly type: 'down' | 'move' | 'up' | 'cancel';
  readonly id: number;
  readonly kind: PointerKind;
  /** CSS pixels from the surface's left edge. */
  readonly x: number;
  /** CSS pixels from the surface's top edge. */
  readonly y: number;
  readonly pressure: number;
  /** Milliseconds, on the same clock as `Frame.now`. */
  readonly time: number;
}

/** Everything the input system consumes in one game-loop tick. Plain data, so it can be stored and replayed. */
export interface Frame {
  readonly now: number;
  readonly view: ViewSize;
  readonly events: readonly RawEvent[];
}

/** A pointer that is currently down. The router mutates one object per pointer for its whole lifetime. */
export interface Pointer {
  readonly id: number;
  readonly kind: PointerKind;
  readonly x: number;
  readonly y: number;
  readonly startX: number;
  readonly startY: number;
  /** Movement carried by the most recent event, in CSS pixels. */
  readonly dx: number;
  readonly dy: number;
  /** Smoothed velocity in CSS pixels per second. */
  readonly vx: number;
  readonly vy: number;
  readonly pressure: number;
  readonly downTime: number;
  /** Time of the most recent event for this pointer. */
  readonly time: number;
}

/**
 * Something that can own pointers. The router offers each new pointer to consumers in
 * priority order; the first to return true from `onDown` receives every later event for
 * that pointer and no other consumer sees it.
 */
export interface PointerConsumer {
  readonly name: string;
  onDown(pointer: Pointer, view: ViewSize): boolean;
  onMove?(pointer: Pointer, view: ViewSize): void;
  onUp?(pointer: Pointer, view: ViewSize): void;
  onCancel?(pointer: Pointer): void;
  /** Called once per frame after that frame's events, for time-based behaviour. */
  update?(now: number, view: ViewSize): void;
}
