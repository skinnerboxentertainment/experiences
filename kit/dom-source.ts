import type { PointerKind, RawEvent, ViewSize } from './types.js';

export interface DomSourceOptions {
  /** Receives `blur`. Defaults to `window`. */
  readonly windowTarget?: EventTarget;
  /** Receives `visibilitychange`. Defaults to `document`. */
  readonly documentTarget?: EventTarget;
  /** Defaults to checking `document.visibilityState`. */
  readonly isHidden?: () => boolean;
  /** Clock for synthesized cancels. Defaults to `performance.now`. */
  readonly now?: () => number;
}

function kindOf(pointerType: string): PointerKind {
  return pointerType === 'touch' || pointerType === 'pen' ? pointerType : 'mouse';
}

/**
 * Turns Pointer Events on one element into a queue of `RawEvent`s. Handlers only
 * enqueue; the game loop calls `drain` once per frame.
 */
export class DomSource {
  private readonly element: HTMLElement;
  private readonly windowTarget: EventTarget;
  private readonly documentTarget: EventTarget;
  private readonly isHidden: () => boolean;
  private readonly now: () => number;
  private queue: RawEvent[] = [];
  /** Last event of every pointer that is down, keyed by pointer id. */
  private readonly live = new Map<number, RawEvent>();

  constructor(element: HTMLElement, options: DomSourceOptions = {}) {
    this.element = element;
    this.windowTarget = options.windowTarget ?? window;
    this.documentTarget = options.documentTarget ?? document;
    this.isHidden = options.isHidden ?? (() => document.visibilityState === 'hidden');
    this.now = options.now ?? (() => performance.now());
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.onCancel);
    element.addEventListener('lostpointercapture', this.onCancel);
    this.windowTarget.addEventListener('blur', this.cancelAll);
    this.documentTarget.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Returns the events queued since the previous call and empties the queue. */
  drain(): RawEvent[] {
    const events = this.queue;
    this.queue = [];
    return events;
  }

  view(): ViewSize {
    return { width: this.element.clientWidth, height: this.element.clientHeight };
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onDown);
    this.element.removeEventListener('pointermove', this.onMove);
    this.element.removeEventListener('pointerup', this.onUp);
    this.element.removeEventListener('pointercancel', this.onCancel);
    this.element.removeEventListener('lostpointercapture', this.onCancel);
    this.windowTarget.removeEventListener('blur', this.cancelAll);
    this.documentTarget.removeEventListener('visibilitychange', this.onVisibility);
    this.queue = [];
    this.live.clear();
  }

  private readonly onDown = (event: PointerEvent): void => {
    try {
      this.element.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone or is synthetic. Without capture, events still
      // arrive while the pointer stays over the element.
    }
    this.record('down', event);
  };

  private readonly onMove = (event: PointerEvent): void => {
    // Moves from a pointer that is not down are hover.
    if (!this.live.has(event.pointerId)) return;
    const samples = 'getCoalescedEvents' in event ? event.getCoalescedEvents() : [];
    if (samples.length === 0) this.record('move', event);
    else for (const sample of samples) this.record('move', sample);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (this.live.has(event.pointerId)) this.record('up', event);
  };

  private readonly onCancel = (event: PointerEvent): void => {
    if (this.live.has(event.pointerId)) this.record('cancel', event);
  };

  private readonly onVisibility = (): void => {
    if (this.isHidden()) this.cancelAll();
  };

  private readonly cancelAll = (): void => {
    const time = this.now();
    for (const last of this.live.values()) this.queue.push({ ...last, type: 'cancel', time });
    this.live.clear();
  };

  private record(type: RawEvent['type'], event: PointerEvent): void {
    const rect = this.element.getBoundingClientRect();
    const raw: RawEvent = {
      type,
      id: event.pointerId,
      kind: kindOf(event.pointerType),
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      pressure: event.pressure,
      time: event.timeStamp,
    };
    if (type === 'down' || type === 'move') this.live.set(raw.id, raw);
    else this.live.delete(raw.id);
    this.queue.push(raw);
  }
}
