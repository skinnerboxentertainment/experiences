import type { ButtonArea, DPad, Joystick } from './controls.js';
import type { OptionSchema, Options } from './options.js';
import type { Router } from './router.js';
import type { ViewSize } from './types.js';

/** A DOM overlay that mirrors input state. Every element ignores pointers, so events reach the canvas. */
export interface View {
  /** Call once per frame. */
  update(view: ViewSize): void;
  dispose(): void;
}

function disc(style: string): HTMLDivElement {
  const element = document.createElement('div');
  element.style.cssText = `position:absolute;left:0;top:0;border-radius:50%;box-sizing:border-box;pointer-events:none;${style}`;
  return element;
}

function place(element: HTMLElement, x: number, y: number, diameter: number): void {
  element.style.width = `${diameter}px`;
  element.style.height = `${diameter}px`;
  element.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px)`;
}

/** Draws a joystick's base and knob while it is active. `parent` must share the canvas's top-left corner. */
export function mountJoystickView(parent: HTMLElement, joystick: Joystick): View {
  const base = disc('border:2px solid rgba(255,255,255,0.35);background:rgba(255,255,255,0.08);');
  const knob = disc('background:rgba(255,255,255,0.45);');
  parent.append(base, knob);
  return {
    update() {
      const display = joystick.active ? 'block' : 'none';
      base.style.display = display;
      knob.style.display = display;
      if (!joystick.active) return;
      place(base, joystick.origin.x, joystick.origin.y, joystick.radius * 2);
      place(knob, joystick.knob.x, joystick.knob.y, joystick.radius);
    },
    dispose() {
      base.remove();
      knob.remove();
    },
  };
}

/** Anything drawable as an on-screen button: a `TouchButton` or a `ButtonCluster` button. */
export interface ButtonLike {
  readonly area: (view: ViewSize) => ButtonArea;
  readonly down: boolean;
}

/** Draws a button slightly smaller than its hit area. `parent` must share the canvas's top-left corner. */
export function mountButtonView(parent: HTMLElement, button: ButtonLike, label: string): View {
  const element = disc(
    'display:flex;align-items:center;justify-content:center;color:#fff;' +
      'font:600 13px system-ui,sans-serif;border:2px solid rgba(255,255,255,0.4);',
  );
  element.textContent = label;
  parent.append(element);
  return {
    update(view) {
      const area = button.area(view);
      place(element, area.x, area.y, area.radius * 1.6);
      element.style.background = button.down ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)';
    },
    dispose() {
      element.remove();
    },
  };
}

/** Draws a D-pad as a cross whose pressed arms light up. `parent` must share the canvas's top-left corner. */
export function mountDPadView(parent: HTMLElement, dpad: DPad): View {
  const root = document.createElement('div');
  root.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
  const idle = 'rgba(255,255,255,0.14)';
  const lit = 'rgba(255,255,255,0.5)';
  // Arms in order right, up, left, down: [dx, dy] in screen terms (y down).
  const arms = ([[1, 0], [0, -1], [-1, 0], [0, 1]] as const).map(([dx, dy]) => {
    const arm = document.createElement('div');
    arm.style.cssText =
      'position:absolute;box-sizing:border-box;border:2px solid rgba(255,255,255,0.4);border-radius:8px;';
    root.append(arm);
    return { arm, dx, dy };
  });
  const hub = document.createElement('div');
  hub.style.cssText = `position:absolute;box-sizing:border-box;background:${idle};`;
  root.append(hub);
  parent.append(root);
  return {
    update(view) {
      const { x, y, radius } = dpad.area(view);
      const arm = radius * 0.62;
      const width = radius * 0.66;
      root.style.transform = `translate(${x}px, ${y}px)`;
      hub.style.width = `${width}px`;
      hub.style.height = `${width}px`;
      hub.style.transform = `translate(${-width / 2}px, ${-width / 2}px)`;
      const { x: dirX, y: dirY } = dpad.direction;
      for (const { arm: element, dx, dy } of arms) {
        const horizontal = dx !== 0;
        element.style.width = `${horizontal ? arm : width}px`;
        element.style.height = `${horizontal ? width : arm}px`;
        const left = horizontal ? (dx > 0 ? width / 2 - 2 : -width / 2 - arm + 2) : -width / 2;
        const top = horizontal ? -width / 2 : dy > 0 ? width / 2 - 2 : -width / 2 - arm + 2;
        element.style.transform = `translate(${left}px, ${top}px)`;
        // Screen y points down; the pad's direction has up positive.
        const pressed = (dx !== 0 && dx === dirX) || (dy !== 0 && -dy === dirY);
        element.style.background = pressed ? lit : idle;
      }
    },
    dispose() {
      root.remove();
    },
  };
}

/** Draws a ring and an owner label on every live pointer. `parent` must share the canvas's top-left corner. */
export function mountDebugOverlay(parent: HTMLElement, router: Router): View {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
  parent.append(layer);
  return {
    update() {
      const marks = router.activePointers().map(({ pointer, owner }) => {
        const ring = disc(
          `border:2px solid ${owner ? '#5dff9b' : '#ff6b6b'};color:#fff;white-space:nowrap;` +
            'font:11px ui-monospace,monospace;',
        );
        place(ring, pointer.x, pointer.y, 56);
        ring.textContent = `${pointer.id} ${owner ?? 'unclaimed'}`;
        return ring;
      });
      layer.replaceChildren(...marks);
    },
    dispose() {
      layer.remove();
    },
  };
}

export interface OptionsPanel {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  toggle(): void;
  /** Adds a row with an Open button above Reset and Close, for a page of settings kept elsewhere. */
  addLink(label: string, onPress: () => void, icon?: Element): void;
  dispose(): void;
}

const PANEL_STYLE =
  'position:absolute;top:12px;right:12px;width:min(320px,calc(100% - 24px));' +
  'max-height:calc(100% - 24px);overflow:auto;box-sizing:border-box;padding:16px;' +
  'border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:rgba(16,20,24,0.94);' +
  'color:#dfe7ef;font:14px/1.4 system-ui,sans-serif;display:none;';
const ROW_STYLE =
  'display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;';
const BUTTON_STYLE =
  'min-height:44px;padding:0 16px;border-radius:8px;border:1px solid rgba(255,255,255,0.3);' +
  'background:rgba(255,255,255,0.1);color:inherit;font:inherit;';

function panelButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = BUTTON_STYLE;
  button.addEventListener('click', onClick);
  return button;
}

/**
 * Builds a settings panel from an options schema: a checkbox per toggle, a slider per
 * range and a select per choice, plus Reset and Close. The panel starts closed, takes
 * pointer input itself, and stays in step with the options however they change.
 */
export function mountOptionsPanel<S extends OptionSchema>(
  parent: HTMLElement,
  options: Options<S>,
  title = 'Controls',
): OptionsPanel {
  const panel = document.createElement('div');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);
  panel.style.cssText = PANEL_STYLE;

  const heading = document.createElement('strong');
  heading.textContent = title;
  heading.style.cssText = 'display:block;margin-bottom:8px;font-size:16px;';
  panel.append(heading);

  const syncs: (() => void)[] = [];
  let group: string | undefined;
  for (const [key, spec] of Object.entries(options.schema)) {
    if (spec.group && spec.group !== group) {
      const groupHeading = document.createElement('strong');
      groupHeading.textContent = spec.group;
      groupHeading.style.cssText =
        'display:block;margin:12px 0 2px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8fa0b2;';
      panel.append(groupHeading);
    }
    group = spec.group;
    const row = document.createElement('label');
    row.style.cssText = ROW_STYLE;
    const name = document.createElement('span');
    name.textContent = spec.label;
    row.append(name);

    switch (spec.type) {
      case 'toggle': {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.style.cssText = 'width:24px;height:24px;';
        input.addEventListener('change', () => {
          options.assign(key, input.checked);
        });
        syncs.push(() => {
          input.checked = options.peek(key) === true;
        });
        row.append(input);
        break;
      }
      case 'range': {
        const readout = document.createElement('output');
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(spec.min);
        input.max = String(spec.max);
        input.step = String(spec.step);
        input.style.cssText = 'flex:0 1 120px;min-width:80px;';
        input.addEventListener('input', () => {
          options.assign(key, Number(input.value));
        });
        syncs.push(() => {
          const value = String(options.peek(key));
          input.value = value;
          readout.textContent = value;
        });
        row.append(readout, input);
        break;
      }
      case 'choice': {
        const select = document.createElement('select');
        select.style.cssText = 'min-height:36px;font:inherit;';
        for (const choice of spec.choices) {
          const option = document.createElement('option');
          option.value = choice.value;
          option.textContent = choice.label;
          select.append(option);
        }
        select.addEventListener('change', () => {
          options.assign(key, select.value);
        });
        syncs.push(() => {
          select.value = String(options.peek(key));
        });
        row.append(select);
        break;
      }
    }
    panel.append(row);
  }

  const sync = (): void => {
    for (const apply of syncs) apply();
  };
  const setOpen = (open: boolean): void => {
    panel.style.display = open ? 'block' : 'none';
  };

  const actions = document.createElement('div');
  actions.style.cssText = `${ROW_STYLE}margin-top:8px;`;
  actions.append(
    panelButton('Reset', () => {
      options.reset();
    }),
    panelButton('Close', () => {
      setOpen(false);
    }),
  );
  panel.append(actions);
  parent.append(panel);

  sync();
  const unsubscribe = options.subscribe(sync);

  return {
    get isOpen() {
      return panel.style.display !== 'none';
    },
    open() {
      setOpen(true);
    },
    close() {
      setOpen(false);
    },
    toggle() {
      setOpen(panel.style.display === 'none');
    },
    addLink(label, onPress, icon) {
      const row = document.createElement('div');
      row.style.cssText = ROW_STYLE;
      const name = document.createElement('span');
      name.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
      if (icon) name.append(icon);
      name.append(label);
      row.append(name, panelButton('Open', onPress));
      panel.insertBefore(row, actions);
    },
    dispose() {
      unsubscribe();
      panel.remove();
    },
  };
}
