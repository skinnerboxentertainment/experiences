/** Remembers which tips a player has seen, across visits. */
export interface TipStore {
  has(key: string): boolean;
  add(key: string): void;
}

interface Tip {
  readonly key: string;
  readonly text: string;
}

/**
 * Teaching one thing at a time: tips asked for while another is showing wait their turn,
 * each shows for a few seconds, and each is shown once ever, so the game can ask for a
 * tip whenever its moment comes without checking whether the player has had it.
 */
export class TipQueue {
  private readonly waiting: Tip[] = [];
  private current: Tip | null = null;
  private left = 0;

  constructor(
    private readonly store: TipStore,
    /** Seconds each tip stays up. */
    private readonly seconds = 5,
  ) {}

  /** Asks for a tip. False if it has been seen, or is already showing or waiting. */
  show(key: string, text: string): boolean {
    if (this.store.has(key) || this.current?.key === key || this.waiting.some((tip) => tip.key === key)) return false;
    this.waiting.push({ key, text });
    return true;
  }

  /**
   * Advances the clock and returns the text to show now, or null. While `held` (paused,
   * or something else is on screen) the current tip waits without counting down, and no
   * new one starts. A tip counts as seen once it starts showing.
   */
  update(dt: number, held = false): string | null {
    if (held) return this.current?.text ?? null;
    if (this.current) {
      this.left -= dt;
      if (this.left <= 0) this.current = null;
    }
    if (!this.current) {
      const next = this.waiting.shift();
      if (next) {
        this.current = next;
        this.left = this.seconds;
        this.store.add(next.key);
      }
    }
    return this.current?.text ?? null;
  }

  /** Takes down the current tip early, as when its lesson has just been acted on. */
  dismiss(key?: string): void {
    if (this.current && (key === undefined || this.current.key === key)) this.current = null;
  }
}

/**
 * Whether the Tuning row shows in the options panel. Players never need it, so it stays
 * out of sight until `?tune` (with any value but `off`) is in the address once; from then
 * on it is remembered. `?tune=off` hides it again.
 */
export function tuningUnlocked(search: string, remembered: boolean): { show: boolean; remember: boolean } {
  const tune = new URLSearchParams(search).get('tune');
  if (tune === null) return { show: remembered, remember: remembered };
  const show = tune.trim().toLowerCase() !== 'off';
  return { show, remember: show };
}
