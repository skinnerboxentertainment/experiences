import { safeLocalStorage, type StorageLike } from '../kit/index.js';

export type FlowState = 'title' | 'playing' | 'paused' | 'over';

export interface FlowConfig {
  /** Shown large on the title and game-over screens. */
  readonly title: string;
  /** One line under the title, such as how to play. */
  readonly hint?: string;
  /** Show a score readout and keep a best score. Default true. */
  readonly score?: boolean;
  /** `higher` (default) keeps the largest score as best; `lower` keeps the smallest, for times. */
  readonly best?: 'higher' | 'lower';
  /** A version label such as `v0.5`, shown small on the title and pause screens with the build time. */
  readonly version?: string;
}

/**
 * The small line under the title card: the version and when this copy of the site was
 * built, in the player's local time, so a reload shows at a glance whether a new build
 * arrived. Either part is left out when missing; an invalid time counts as missing.
 */
export function versionLine(version?: string, builtAt?: string, locale?: string): string {
  const parts: string[] = [];
  if (version) parts.push(version);
  const time = builtAt ? new Date(builtAt) : null;
  if (time && !Number.isNaN(time.getTime())) {
    const when = time.toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    parts.push(`built ${when}`);
  }
  return parts.join(' · ');
}

/**
 * The title → playing → game over → playing loop, with pause, score and a saved best
 * score. Pure state: the experience draws the screens and routes input to it.
 */
export class GameFlow {
  readonly config: FlowConfig;
  private current: FlowState = 'title';
  private scoreValue = 0;
  private bestValue: number | null;
  private newBest = false;
  private readonly startListeners = new Set<() => void>();
  private readonly endListeners = new Set<() => void>();
  private readonly changeListeners = new Set<() => void>();
  private readonly storage: StorageLike | null;
  private readonly bestKey: string;

  constructor(config: FlowConfig, bestKey: string, storage: StorageLike | null = safeLocalStorage()) {
    this.config = config;
    this.bestKey = bestKey;
    this.storage = storage;
    this.bestValue = this.loadBest();
  }

  get state(): FlowState {
    return this.current;
  }

  get playing(): boolean {
    return this.current === 'playing';
  }

  get score(): number {
    return this.scoreValue;
  }

  set score(value: number) {
    if (this.current !== 'playing' || !Number.isFinite(value)) return;
    this.scoreValue = value;
    this.changed();
  }

  /** Best score so far, or null before the first finished game. */
  get best(): number | null {
    return this.bestValue;
  }

  /** True on the game-over screen when the last game set a new best. */
  get isNewBest(): boolean {
    return this.newBest;
  }

  addScore(amount: number): void {
    this.score = this.scoreValue + amount;
  }

  /** Runs at the start of every game, including restarts: reset the world here. */
  onStart(listener: () => void): () => void {
    this.startListeners.add(listener);
    return () => {
      this.startListeners.delete(listener);
    };
  }

  /** Runs when a game ends. */
  onEnd(listener: () => void): () => void {
    this.endListeners.add(listener);
    return () => {
      this.endListeners.delete(listener);
    };
  }

  /** Runs after any change of state or score. */
  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  /** Starts a game from the title or game-over screen. */
  start(): void {
    if (this.current !== 'title' && this.current !== 'over') return;
    this.current = 'playing';
    this.scoreValue = 0;
    this.newBest = false;
    for (const listener of [...this.startListeners]) listener();
    this.changed();
  }

  /** Ends the game and records the best score. Does nothing unless playing or paused. */
  end(): void {
    if (this.current !== 'playing' && this.current !== 'paused') return;
    this.current = 'over';
    if (this.config.score !== false) {
      const lower = this.config.best === 'lower';
      const better =
        this.bestValue === null ||
        (lower ? this.scoreValue < this.bestValue : this.scoreValue > this.bestValue);
      if (better) {
        this.bestValue = this.scoreValue;
        this.newBest = true;
        this.saveBest();
      }
    }
    for (const listener of [...this.endListeners]) listener();
    this.changed();
  }

  pause(): void {
    if (this.current !== 'playing') return;
    this.current = 'paused';
    this.changed();
  }

  resume(): void {
    if (this.current !== 'paused') return;
    this.current = 'playing';
    this.changed();
  }

  /** The screen's main button: start, resume or play again. */
  confirm(): void {
    if (this.current === 'paused') this.resume();
    else this.start();
  }

  private changed(): void {
    for (const listener of [...this.changeListeners]) listener();
  }

  private loadBest(): number | null {
    try {
      const raw = this.storage?.getItem(this.bestKey);
      const value = raw === null || raw === undefined ? Number.NaN : Number(raw);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  private saveBest(): void {
    try {
      this.storage?.setItem(this.bestKey, String(this.bestValue));
    } catch {
      // Storage refused; the best score lasts for this visit.
    }
  }
}
