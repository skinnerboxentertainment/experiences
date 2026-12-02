export type Easing = (t: number) => number;

/** Easing curves: map progress 0..1 to eased progress, starting at 0 and ending at 1. */
export const ease = {
  linear: (t) => t,
  quadIn: (t) => t * t,
  quadOut: (t) => t * (2 - t),
  quadInOut: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  cubicOut: (t) => 1 - (1 - t) ** 3,
  sineInOut: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  /** Overshoots slightly, then settles: good for things popping into place. */
  backOut: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  /** Springy wobble: good for bouncy scale-ups. */
  elasticOut: (t) =>
    t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1,
  bounceOut: (t) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
} satisfies Record<string, Easing>;

export interface TweenOptions {
  /** Seconds. Default 0.3. */
  readonly duration?: number;
  /** Seconds before starting. Default 0. */
  readonly delay?: number;
  /** Default `ease.quadOut`. */
  readonly ease?: Easing;
  /** Extra plays after the first; `Infinity` loops forever. Default 0. */
  readonly repeat?: number;
  /** Play every other repeat backwards. Default false. */
  readonly yoyo?: boolean;
  readonly onUpdate?: () => void;
  readonly onComplete?: () => void;
}

export interface Tween {
  readonly finished: boolean;
  /** Stops where it is, without calling `onComplete`. */
  cancel(): void;
}

interface Running {
  readonly target: Record<string, number>;
  readonly keys: readonly string[];
  from: number[];
  readonly to: readonly number[];
  readonly duration: number;
  readonly ease: Easing;
  readonly yoyo: boolean;
  readonly options: TweenOptions;
  wait: number;
  elapsed: number;
  repeatsLeft: number;
  started: boolean;
  reversed: boolean;
  finished: boolean;
}

/**
 * Animates numeric properties over time, driven by the experience's frame loop, so
 * tweens pause with the game. Works on any object with number fields, including
 * `mesh.position`, `mesh.scale`, `material` and plain objects.
 */
export class Tweens {
  private running: Running[] = [];

  /** Number of tweens still running. */
  get count(): number {
    return this.running.length;
  }

  /**
   * Animates `target`'s listed properties from their values when the tween starts
   * (after any delay) to `props`.
   */
  to<T extends object>(target: T, props: Partial<Record<keyof T & string, number>>, options: TweenOptions = {}): Tween {
    const keys = Object.keys(props) as (keyof T & string)[];
    const running: Running = {
      target: target as unknown as Record<string, number>,
      keys,
      from: [],
      to: keys.map((key) => props[key] ?? 0),
      duration: Math.max(0, options.duration ?? 0.3),
      ease: options.ease ?? ease.quadOut,
      yoyo: options.yoyo ?? false,
      options,
      wait: Math.max(0, options.delay ?? 0),
      elapsed: 0,
      repeatsLeft: options.repeat ?? 0,
      started: false,
      reversed: false,
      finished: false,
    };
    this.running.push(running);
    return {
      get finished() {
        return running.finished;
      },
      cancel: () => {
        running.finished = true;
        this.running = this.running.filter((item) => item !== running);
      },
    };
  }

  /** Calls `callback` after `seconds` of game time. */
  delay(seconds: number, callback: () => void): Tween {
    return this.to({ t: 0 }, { t: 1 }, { duration: 0, delay: seconds, onComplete: callback });
  }

  /** Cancels every tween on `target`, or every tween if no target is given. */
  cancel(target?: object): void {
    for (const item of this.running) {
      if (target === undefined || item.target === target) item.finished = true;
    }
    this.running = this.running.filter((item) => !item.finished);
  }

  update(dt: number): void {
    for (const item of [...this.running]) {
      if (item.finished) continue;
      let time = dt;
      if (item.wait > 0) {
        const used = Math.min(item.wait, time);
        item.wait -= used;
        time -= used;
        if (item.wait > 0) continue;
      }
      if (!item.started) {
        item.started = true;
        item.from = item.keys.map((key) => Number(item.target[key]));
      }
      item.elapsed += time;
      for (;;) {
        const progress = item.duration === 0 ? 1 : Math.min(1, item.elapsed / item.duration);
        const eased = item.ease(item.reversed ? 1 - progress : progress);
        item.keys.forEach((key, index) => {
          const from = item.from[index] ?? 0;
          const to = item.to[index] ?? 0;
          item.target[key] = from + (to - from) * eased;
        });
        item.options.onUpdate?.();
        if (progress < 1) break;
        if (item.repeatsLeft > 0) {
          item.repeatsLeft -= 1;
          item.elapsed -= item.duration;
          if (item.yoyo) item.reversed = !item.reversed;
          if (item.duration === 0) item.elapsed = 0;
          if (item.elapsed <= 0) break;
          continue;
        }
        item.finished = true;
        item.options.onComplete?.();
        break;
      }
    }
    this.running = this.running.filter((item) => !item.finished);
  }
}
