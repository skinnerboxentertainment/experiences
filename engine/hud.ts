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
  private readonly closers: (() => void)[] = [];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'xp-hud');
    const top = el('div', 'xp-top');
    top.append(this.stats, this.topActions);
    this.root.append(top, this.toasts, this.bar);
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
