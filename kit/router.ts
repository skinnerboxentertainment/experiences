import type { Frame, Pointer, PointerConsumer, PointerKind, RawEvent, ViewSize } from './types.js';

/** Time constant of the exponential filter applied to pointer velocity. */
const VELOCITY_SMOOTHING_MS = 50;
/** A pointer that rested this long before lifting is released with zero velocity. */
const VELOCITY_STALE_MS = 100;

type MutablePointer = { -readonly [K in keyof Pointer]: Pointer[K] };

interface Entry {
  readonly pointer: MutablePointer;
  owner: PointerConsumer | null;
}

interface Registration {
  readonly consumer: PointerConsumer;
  readonly priority: number;
}

export interface ActivePointer {
  readonly pointer: Pointer;
  /** Name of the owning consumer, or null if nobody claimed the pointer. */
  readonly owner: string | null;
}

/** Tracks live pointers and gives each one exactly one owner for its lifetime. */
export class Router {
  private registrations: Registration[] = [];
  private readonly active = new Map<number, Entry>();
  private kind: PointerKind | null = null;
  private downTime = Number.NEGATIVE_INFINITY;

  /** Device kind of the most recent pointer-down, for switching prompts or hiding touch UI. */
  get lastKind(): PointerKind | null {
    return this.kind;
  }

  /** Time of the most recent pointer-down. */
  get lastDownTime(): number {
    return this.downTime;
  }

  /**
   * Registers a consumer. Higher priority is offered new pointers first; equal priorities
   * keep registration order. Returns a function that removes the consumer and cancels any
   * pointers it owns.
   */
  add(consumer: PointerConsumer, priority = 0): () => void {
    const registration: Registration = { consumer, priority };
    this.registrations = [...this.registrations, registration].sort(
      (a, b) => b.priority - a.priority,
    );
    return () => {
      this.registrations = this.registrations.filter((r) => r !== registration);
      for (const entry of this.active.values()) {
        if (entry.owner !== consumer) continue;
        entry.owner = null;
        consumer.onCancel?.(entry.pointer);
      }
    };
  }

  step(frame: Frame): void {
    for (const event of frame.events) this.dispatch(event, frame.view);
    for (const { consumer } of this.registrations) consumer.update?.(frame.now, frame.view);
  }

  activePointers(): ActivePointer[] {
    return [...this.active.values()].map((entry) => ({
      pointer: entry.pointer,
      owner: entry.owner?.name ?? null,
    }));
  }

  private dispatch(event: RawEvent, view: ViewSize): void {
    switch (event.type) {
      case 'down':
        this.down(event, view);
        break;
      case 'move':
        this.move(event, view);
        break;
      case 'up':
        this.up(event, view);
        break;
      case 'cancel':
        this.cancel(event.id);
        break;
    }
  }

  private down(event: RawEvent, view: ViewSize): void {
    // A down for an id that is still live means its up was lost; release the old owner first.
    this.cancel(event.id);
    const pointer: MutablePointer = {
      id: event.id,
      kind: event.kind,
      x: event.x,
      y: event.y,
      startX: event.x,
      startY: event.y,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
      pressure: event.pressure,
      downTime: event.time,
      time: event.time,
    };
    this.kind = event.kind;
    this.downTime = event.time;
    const claimed = this.registrations.find((r) => r.consumer.onDown(pointer, view));
    this.active.set(event.id, { pointer, owner: claimed?.consumer ?? null });
  }

  private move(event: RawEvent, view: ViewSize): void {
    const entry = this.active.get(event.id);
    if (!entry) return;
    const pointer = entry.pointer;
    const elapsed = event.time - pointer.time;
    pointer.dx = event.x - pointer.x;
    pointer.dy = event.y - pointer.y;
    if (elapsed > 0) {
      const blend = 1 - Math.exp(-elapsed / VELOCITY_SMOOTHING_MS);
      pointer.vx += ((pointer.dx / elapsed) * 1000 - pointer.vx) * blend;
      pointer.vy += ((pointer.dy / elapsed) * 1000 - pointer.vy) * blend;
    }
    pointer.x = event.x;
    pointer.y = event.y;
    pointer.pressure = event.pressure;
    pointer.time = event.time;
    entry.owner?.onMove?.(pointer, view);
  }

  private up(event: RawEvent, view: ViewSize): void {
    const entry = this.active.get(event.id);
    if (!entry) return;
    const pointer = entry.pointer;
    if (event.time - pointer.time > VELOCITY_STALE_MS) {
      pointer.vx = 0;
      pointer.vy = 0;
    }
    pointer.dx = event.x - pointer.x;
    pointer.dy = event.y - pointer.y;
    pointer.x = event.x;
    pointer.y = event.y;
    pointer.time = event.time;
    this.active.delete(event.id);
    entry.owner?.onUp?.(pointer, view);
  }

  private cancel(id: number): void {
    const entry = this.active.get(id);
    if (!entry) return;
    this.active.delete(id);
    entry.owner?.onCancel?.(entry.pointer);
  }
}
