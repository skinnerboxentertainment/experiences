import { DomSource, type DomSourceOptions } from './dom-source.js';
import { harden } from './harden.js';
import { Router } from './router.js';
import type { Frame } from './types.js';

export interface InputOptions {
  /** Apply `harden` to the element. Default true. */
  readonly harden?: boolean;
  readonly source?: DomSourceOptions;
}

/** Wires a DOM element to a router. Call `update` once per game-loop frame. */
export class InputSystem {
  readonly router = new Router();
  /** Receives every frame before it is processed. Store the frames to replay a session. */
  onFrame: ((frame: Frame) => void) | null = null;
  private readonly source: DomSource;
  private readonly unharden: (() => void) | null;

  constructor(element: HTMLElement, options: InputOptions = {}) {
    this.source = new DomSource(element, options.source);
    this.unharden = options.harden === false ? null : harden(element);
  }

  update(now: number = performance.now()): void {
    const frame: Frame = { now, view: this.source.view(), events: this.source.drain() };
    this.onFrame?.(frame);
    this.router.step(frame);
  }

  dispose(): void {
    this.source.dispose();
    this.unharden?.();
  }
}
