import type { Frame, PointerKind, RawEvent, ViewSize } from '../kit/index.js';

export const VIEW: ViewSize = { width: 800, height: 600 };

export function raw(
  type: RawEvent['type'],
  id: number,
  x: number,
  y: number,
  time: number,
  kind: PointerKind = 'touch',
): RawEvent {
  return { type, id, kind, x, y, pressure: 0.5, time };
}

export function frame(now: number, ...events: RawEvent[]): Frame {
  return { now, view: VIEW, events };
}

type Listener = (event: unknown) => void;

/** Stand-in for a DOM event target that delivers plain objects, so tests can set read-only event fields. */
export class FakeTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: object = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }

  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  asEventTarget(): EventTarget {
    return this as unknown as EventTarget;
  }
}

export class FakeSurface extends FakeTarget {
  clientWidth = 800;
  clientHeight = 600;
  captureThrows = false;
  readonly captured: number[] = [];

  getBoundingClientRect(): { left: number; top: number } {
    return { left: 10, top: 20 };
  }

  setPointerCapture(id: number): void {
    if (this.captureThrows) throw new Error('InvalidPointerId');
    this.captured.push(id);
  }

  asElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}
