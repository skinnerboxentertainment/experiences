const SUFFIXES = ['', 'K', 'M', 'B', 'T'];

/**
 * Short form for a game quantity: 950, 12.3, 1.23K, 45.6M, 1.00e15. Values from 1,000
 * up are rounded toward zero so a player never sees more than they have.
 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if (abs < 1000) return Number.isInteger(value) ? String(value) : value.toFixed(1);
  const tier = Math.floor(Math.log10(abs) / 3);
  const suffix = SUFFIXES[tier];
  if (suffix === undefined) return value.toExponential(2).replace('+', '');
  const scaled = value / 1000 ** tier;
  const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
  // The nudge stops binary rounding from dropping a digit: 4.56 * 100 is 455.99999999999994.
  const shown = Math.trunc(scaled * 10 ** digits + Math.sign(scaled) * 1e-9) / 10 ** digits;
  return `${shown.toFixed(digits)}${suffix}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** Writes text only when it differs, so per-frame updates do not churn the page. */
function setText(element: HTMLElement, text: string | undefined): void {
  if (text !== undefined && element.textContent !== text) element.textContent = text;
}

export interface HudStat {
  /** Numbers are shown with `formatNumber`. */
  set(value: number | string): void;
}

export interface HudMeter {
  /** Fills the bar to `fraction` (0 to 1) and shows `text` beside the label. */
  set(fraction: number, text?: string): void;
  /** Colours the bar's fill: any CSS colour. */
  setColor(color: string): void;
}

/** How far a meter's bar fills for a value: clamped to 0 to 1, and empty for nonsense. */
export function meterFill(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export interface HudTimingStrip {
  /**
   * Marks a tap `offset` seconds from the beat: negative early, to the left; positive
   * late, to the right. Marks fade after a few seconds; the latest few stay.
   */
  mark(offset: number, color?: string): void;
  /** Seconds either side of the beat the strip spans, and the Perfect window's half-width. */
  setRange(reach: number, window: number): void;
  setVisible(visible: boolean): void;
}

/** Where on a timing strip (0 left, 0.5 the beat, 1 right) a tap `offset` seconds out lands. */
export function stripPosition(offset: number, reach: number): number {
  if (!Number.isFinite(offset) || !(reach > 0)) return 0.5;
  return Math.min(1, Math.max(0, 0.5 + offset / (2 * reach)));
}

/** Marks a timing strip keeps on screen at once. */
const STRIP_MARKS = 12;

export interface BannerOptions {
  /** CSS colour. Default white. */
  readonly color?: string;
  /** Font size in CSS pixels. Default 34. */
  readonly size?: number;
  /** Milliseconds on screen. Default 1400. */
  readonly milliseconds?: number;
}

export interface HudAction {
  setLabel(label: string): void;
  setEnabled(enabled: boolean): void;
}

export interface SheetItemConfig {
  readonly title: string;
  readonly detail?: string;
  /** Text on the item's button, such as a price. */
  readonly action: string;
  readonly onPress: () => void;
}

export interface SheetItemState {
  readonly title?: string;
  readonly detail?: string;
  readonly action?: string;
  readonly enabled?: boolean;
}

export interface HudSheetItem {
  /** Changes only the fields given. */
  update(state: SheetItemState): void;
}

export interface HudSheet {
  readonly isOpen: boolean;
  item(config: SheetItemConfig): HudSheetItem;
  open(): void;
  close(): void;
}

/**
 * Game interface drawn in the page over the canvas: readouts along the top, action
 * buttons and menu tabs along the bottom, scrolling lists that slide up from the tabs,
 * and brief messages. Its elements take touches themselves, so a press on the HUD never
 * reaches the game world.
 */
export class Hud {
  readonly root: HTMLElement;
  private readonly stats = el('div', 'xp-stats');
  private readonly topActions = el('div', 'xp-top-actions');
  private readonly toasts = el('div', 'xp-toasts');
  private readonly bar = el('div', 'xp-bar');
  private readonly banners = el('div', 'xp-banners');
  private readonly tipCard = el('div', 'xp-tip');
  private readonly closers: (() => void)[] = [];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'xp-hud');
    const top = el('div', 'xp-top');
    top.append(this.stats, this.topActions);
    this.tipCard.hidden = true;
    this.tipCard.setAttribute('role', 'status');
    this.root.append(top, this.toasts, this.banners, this.tipCard, this.bar);
    parent.append(this.root);
  }

  /** Adds a labelled readout to the top of the screen. */
  stat(label: string): HudStat {
    const value = el('strong', 'xp-stat-value', '0');
    const stat = el('div', 'xp-stat');
    stat.append(el('span', 'xp-stat-label', label), value);
    this.stats.append(stat);
    return {
      set(next) {
        setText(value, typeof next === 'number' ? formatNumber(next) : next);
      },
    };
  }

  /** Adds a labelled bar to the top of the screen, for a level that fills and drains. */
  meter(label: string): HudMeter {
    const value = el('strong', 'xp-stat-value', '0%');
    const fill = el('span', 'xp-meter-fill');
    const track = el('span', 'xp-meter');
    track.append(fill);
    const meter = el('div', 'xp-stat xp-stat-meter');
    meter.append(el('span', 'xp-stat-label', label), value, track);
    this.stats.append(meter);
    let shown = -1;
    return {
      set(fraction, text) {
        const next = meterFill(fraction);
        // Rounded to a thousandth so a steady level does not restyle every frame.
        const rounded = Math.round(next * 1000) / 1000;
        if (rounded !== shown) {
          shown = rounded;
          fill.style.transform = `scaleX(${rounded})`;
        }
        setText(value, text ?? `${Math.floor(next * 100)}%`);
      },
      setColor(color) {
        if (fill.style.background !== color) fill.style.background = color;
      },
    };
  }

  /**
   * Announces a big moment in large words across the middle of the screen, above the
   * scene, where they read clearly whatever is behind. A new banner replaces the last.
   */
  banner(text: string, options: BannerOptions = {}): void {
    const banner = el('div', 'xp-banner', text);
    banner.style.color = options.color ?? '#ffffff';
    banner.style.fontSize = `${options.size ?? 34}px`;
    const milliseconds = options.milliseconds ?? 1400;
    banner.style.animationDuration = `${milliseconds}ms`;
    this.banners.replaceChildren(banner);
    setTimeout(() => {
      banner.remove();
    }, milliseconds);
  }

  /**
   * Adds a strip under the readouts that marks how early or late each tap was against a
   * beat, around a band for the Perfect window: for rhythm games, to see a habit of
   * tapping early or late. Starts hidden.
   */
  timingStrip(): HudTimingStrip {
    const strip = el('div', 'xp-timing');
    const band = el('span', 'xp-timing-window');
    strip.append(band, el('span', 'xp-timing-beat'), el('span', 'xp-timing-label', 'Early'), el('span', 'xp-timing-label xp-timing-late', 'Late'));
    strip.hidden = true;
    this.root.append(strip);
    let reach = 0.3;
    return {
      mark(offset, color = '#ffffff') {
        const mark = el('span', 'xp-timing-mark');
        mark.style.left = `${(stripPosition(offset, reach) * 100).toFixed(1)}%`;
        mark.style.background = color;
        strip.append(mark);
        const marks = strip.querySelectorAll('.xp-timing-mark');
        if (marks.length > STRIP_MARKS) marks[0]?.remove();
        setTimeout(() => {
          mark.remove();
        }, 4000);
      },
      setRange(nextReach, window) {
        if (nextReach > 0) reach = nextReach;
        const width = Math.min(1, Math.max(0, window / reach));
        band.style.left = `${((0.5 - width / 2) * 100).toFixed(1)}%`;
        band.style.width = `${(width * 100).toFixed(1)}%`;
      },
      setVisible(visible) {
        strip.hidden = !visible;
      },
    };
  }

  /** Shows a teaching tip card low on the screen, or hides it with null. See `Experience.tip`. */
  setTip(text: string | null): void {
    this.tipCard.hidden = text === null;
    if (text !== null) setText(this.tipCard, text);
  }

  /**
   * Adds a button to the bottom bar, or with `place: 'top'` to the top row, which keeps
   * the bottom corners free for on-screen controls such as a D-pad and face buttons.
   */
  action(label: string, onPress: () => void, options: { place?: 'bottom' | 'top' } = {}): HudAction {
    const button = el('button', 'xp-button', label);
    button.type = 'button';
    button.addEventListener('click', onPress);
    (options.place === 'top' ? this.topActions : this.bar).append(button);
    return {
      setLabel(next) {
        button.textContent = next;
      },
      setEnabled(enabled) {
        button.disabled = !enabled;
      },
    };
  }

  /**
   * Adds a tab to the bottom bar that opens a scrolling list: a shop, upgrades, an inventory.
   * With `tab: false` there is no tab; the sheet gets its own close button and is opened
   * from code (see `Experience.settingsSheet`).
   */
  sheet(title: string, options: { readonly tab?: boolean; readonly icon?: Element } = {}): HudSheet {
    const withTab = options.tab !== false;
    const panel = el('div', 'xp-sheet');
    panel.hidden = true;
    const head = el('div', 'xp-sheet-head');
    const heading = el('strong', 'xp-sheet-title', title);
    if (options.icon) heading.prepend(options.icon);
    head.append(heading);
    panel.append(head);
    const tab = el('button', 'xp-button', title);
    tab.type = 'button';
    const close = (): void => {
      panel.hidden = true;
      tab.setAttribute('aria-expanded', 'false');
    };
    const open = (): void => {
      for (const closeOther of this.closers) closeOther();
      panel.hidden = false;
      tab.setAttribute('aria-expanded', 'true');
    };
    close();
    tab.addEventListener('click', () => {
      if (panel.hidden) open();
      else close();
    });
    this.closers.push(close);
    if (withTab) {
      this.bar.append(tab);
    } else {
      const closeButton = el('button', 'xp-button xp-sheet-close', '✕');
      closeButton.type = 'button';
      closeButton.setAttribute('aria-label', `Close ${title}`);
      closeButton.addEventListener('click', close);
      head.append(closeButton);
    }
    this.root.append(panel);

    return {
      get isOpen() {
        return !panel.hidden;
      },
      open,
      close,
      item(config) {
        const name = el('strong', 'xp-item-title', config.title);
        const detail = el('span', 'xp-item-detail', config.detail);
        const text = el('div', 'xp-item-text');
        text.append(name, detail);
        const button = el('button', 'xp-button', config.action);
        button.type = 'button';
        button.addEventListener('click', config.onPress);
        const row = el('div', 'xp-item');
        row.append(text, button);
        panel.append(row);
        return {
          update(state) {
            setText(name, state.title);
            setText(detail, state.detail);
            setText(button, state.action);
            if (state.enabled !== undefined) button.disabled = !state.enabled;
          },
        };
      },
    };
  }

  /** Shows a short message near the top of the screen. */
  toast(text: string, milliseconds = 1800): void {
    const toast = el('div', 'xp-toast', text);
    this.toasts.append(toast);
    setTimeout(() => {
      toast.remove();
    }, milliseconds);
  }
}
