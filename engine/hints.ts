import type { ViewSize, XboxButton } from '../kit/index.js';
import type { ControlsConfig } from './controls.js';

export type HintDevice = 'touch' | 'keyboard' | 'gamepad';

const PAD_LABELS: Record<XboxButton, string> = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  lb: 'LB',
  rb: 'RB',
  lt: 'LT',
  rt: 'RT',
  view: 'View',
  menu: 'Menu',
  ls: 'Left stick press',
  rs: 'Right stick press',
  up: 'D-pad up',
  down: 'D-pad down',
  left: 'D-pad left',
  right: 'D-pad right',
  home: 'Home',
};

/** A `KeyboardEvent.code` as players know it: `KeyE` is E, `Digit1` is 1, `ShiftLeft` is Shift. */
export function keyLabel(code: string): string {
  const match = /^(?:Key|Digit|Numpad)(.+)$/.exec(code);
  if (match?.[1]) return match[1];
  const named: Record<string, string> = {
    Space: 'Space',
    Enter: 'Enter',
    Escape: 'Esc',
    ArrowUp: 'Up arrow',
    ArrowDown: 'Down arrow',
    ArrowLeft: 'Left arrow',
    ArrowRight: 'Right arrow',
  };
  return named[code] ?? code.replace(/(Left|Right)$/, '');
}

/** One line per control the player has, worded for the device in their hands. */
export function controlHints(config: ControlsConfig, device: HintDevice, leftHanded = false): string[] {
  const move = config.move ?? 'stick';
  const look = config.look ?? 'drag';
  const buttons = config.buttons ?? [];
  const lines: string[] = [];
  const moveThumb = leftHanded ? 'Right thumb' : 'Left thumb';
  const aimThumb = leftHanded ? 'Left thumb' : 'Right thumb';

  switch (device) {
    case 'touch':
      if (move === 'stick') lines.push(`${moveThumb}: move`);
      if (move === 'dpad') lines.push(`${moveThumb}: D-pad`);
      if (look === 'stick') lines.push(`${aimThumb}: aim`);
      if (look === 'drag') lines.push('Drag: look around');
      if (look !== 'none') lines.push('Pinch: zoom');
      if (buttons.length > 0) lines.push(`Buttons: ${buttons.map((button) => button.label).join(', ')}`);
      break;
    case 'keyboard':
      if (move === 'stick') lines.push('W A S D: move');
      if (move === 'dpad') lines.push(look === 'none' ? 'Arrow keys or W A S D: move' : 'W A S D: move');
      if (look !== 'none') lines.push(`Arrow keys: ${look === 'stick' ? 'aim' : 'look'}`);
      if (look !== 'none') lines.push('Mouse wheel: zoom');
      for (const button of buttons) {
        if (button.key) lines.push(`${keyLabel(button.key)}: ${button.label}`);
      }
      break;
    case 'gamepad':
      if (move === 'stick') lines.push('Left stick: move');
      if (move === 'dpad') lines.push('D-pad or left stick: move');
      if (look !== 'none') lines.push(`Right stick: ${look === 'stick' ? 'aim' : 'look'}`);
      if (look !== 'none') lines.push('Triggers: zoom');
      for (const button of buttons) {
        if (button.pad) lines.push(`${PAD_LABELS[button.pad]}: ${button.label}`);
      }
      break;
  }
  if (config.hint) lines.push(config.hint);
  return lines;
}

/**
 * The first-run hint card, plus on touch screens a dashed ring showing where the move
 * stick appears. Purely visual: it never takes touches.
 */
export class HintsView {
  private readonly card: HTMLElement;
  private readonly rings: HTMLElement[] = [];
  private shownFor = '';

  constructor(parent: HTMLElement) {
    this.card = document.createElement('div');
    this.card.className = 'xp-hints';
    this.card.hidden = true;
    parent.append(this.card);
  }

  get visible(): boolean {
    return !this.card.hidden;
  }

  /** Shows `lines`, and rings at `ringCentres` (CSS pixels). Rebuilds only when the content changes. */
  show(lines: readonly string[], ringCentres: readonly { x: number; y: number; label: string }[]): void {
    const key = JSON.stringify([lines, ringCentres.map((ring) => ring.label)]);
    if (key !== this.shownFor) {
      this.shownFor = key;
      this.card.replaceChildren(
        ...lines.map((line) => {
          const row = document.createElement('div');
          row.textContent = line;
          return row;
        }),
      );
      for (const ring of this.rings) ring.remove();
      this.rings.length = 0;
      for (const centre of ringCentres) {
        const ring = document.createElement('div');
        ring.className = 'xp-hint-ring';
        ring.textContent = centre.label;
        this.card.before(ring);
        this.rings.push(ring);
      }
    }
    ringCentres.forEach((centre, index) => {
      const ring = this.rings[index];
      if (ring) ring.style.transform = `translate(${centre.x}px, ${centre.y}px) translate(-50%, -50%)`;
    });
    this.card.hidden = lines.length === 0;
  }

  hide(): void {
    this.card.hidden = true;
    for (const ring of this.rings) ring.remove();
    this.rings.length = 0;
    this.shownFor = '';
  }
}

/** Where to draw the "move here" ring for a stick in a bottom corner. */
export function stickRingCentre(view: ViewSize, side: 'left' | 'right'): { x: number; y: number } {
  return { x: side === 'left' ? view.width * 0.18 : view.width * 0.82, y: view.height * 0.72 };
}
