import type { Joystick, TouchButton } from './controls.js';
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

/** Draws a button slightly smaller than its hit area. `parent` must share the canvas's top-left corner. */
export function mountButtonView(parent: HTMLElement, button: TouchButton, label: string): View {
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
