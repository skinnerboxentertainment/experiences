import {
  ActionMap,
  GestureSurface,
  Joystick,
  TouchButton,
  latestDevice,
  type AxisSource,
  type ButtonArea,
  type ButtonSource,
  type ButtonState,
  type Gamepads,
  type GestureDrag,
  type GesturePoint,
  type GestureTap,
  type Keyboard,
  type Pointer,
  type Router,
  type Vec2,
  type ViewSize,
  type XboxButton,
} from '../kit/index.js';
import type { ControlOptions } from './control-options.js';

/** Radians of look per CSS pixel dragged, at sensitivity 1. */
const DRAG_LOOK = 0.006;
/** Radians of look per second at full stick deflection, at sensitivity 1. */
const STICK_LOOK = 2.4;
/** Natural-log zoom per second with a trigger fully pulled. */
const TRIGGER_ZOOM = 1.2;
const BUTTON_RADIUS = 52;
/** Button centres as [distance from the side edge, distance from the bottom], primary first. */
const BUTTON_SLOTS: readonly (readonly [number, number])[] = [
  [90, 110],
  [205, 80],
  [110, 225],
  [220, 195],
];
const NOWHERE: ButtonArea = { x: -1e6, y: -1e6, radius: 0 };
const ZERO: Vec2 = { x: 0, y: 0 };

export const MAX_BUTTONS = BUTTON_SLOTS.length;

type Side = 'left' | 'right';

/** Hit areas for `count` on-screen buttons clustered in a bottom corner, primary nearest the thumb. */
export function buttonLayout(count: number, view: ViewSize, side: Side): ButtonArea[] {
  if (count > MAX_BUTTONS) {
    throw new RangeError(`At most ${MAX_BUTTONS} on-screen buttons are supported, got ${count}`);
  }
  return BUTTON_SLOTS.slice(0, count).map(([fromEdge, fromBottom]) => ({
    x: side === 'right' ? view.width - fromEdge : fromEdge,
    y: view.height - fromBottom,
    radius: BUTTON_RADIUS,
  }));
}

function inCorner(pointer: Pointer, view: ViewSize, side: Side): boolean {
  const onSide = side === 'left' ? pointer.x < view.width * 0.4 : pointer.x > view.width * 0.6;
  return onSide && pointer.y > view.height * 0.4;
}

export interface ButtonConfig {
  readonly id: string;
  /** Text drawn on the on-screen button. */
  readonly label: string;
  /** `KeyboardEvent.code`, such as `Space`. */
  readonly key?: string;
  readonly pad?: XboxButton;
}

export interface ControlsConfig {
  /**
   * `stick`: on-screen joystick, WASD, left stick and D-pad. `none`: no movement input.
   * Default `stick`.
   */
  readonly move?: 'stick' | 'none';
  /**
   * `drag`: drag anywhere to look. `stick`: a second on-screen joystick that also
   * feeds `aim`. Both add arrow keys and the right stick. `none`: no look input.
   * Default `drag`.
   */
  readonly look?: 'drag' | 'stick' | 'none';
  /** Up to four action buttons, most used first. */
  readonly buttons?: readonly ButtonConfig[];
  /** One extra line for the first-run hints, such as "Tap the crystal". */
  readonly hint?: string;
}

export interface ControlsDeps {
  readonly router: Router;
  readonly keyboard: Keyboard;
  readonly gamepads: Gamepads;
  readonly options: ControlOptions;
}

export interface TouchControl {
  readonly config: ButtonConfig;
  readonly button: TouchButton;
}

/**
 * One control scheme across touch, keyboard and gamepad. Game code reads `move`,
 * `look`, `aim`, `zoom` and `button(id)` and never learns which device produced them.
 * Sensitivity, inversion, handedness, dead zone and on-screen visibility come from the
 * player's control options.
 */
export class Controls {
  readonly config: ControlsConfig;
  readonly moveStick: Joystick | null;
  readonly aimStick: Joystick | null;
  readonly touchButtons: readonly TouchControl[];
  private readonly deps: ControlsDeps;
  private readonly actions = new ActionMap<string, 'move' | 'aim'>();
  private readonly tapListeners = new Set<(tap: GestureTap) => void>();
  private readonly longPressListeners = new Set<(point: GesturePoint) => void>();
  private readonly dragListeners = new Set<(drag: GestureDrag) => void>();
  private readonly cleanups: (() => void)[] = [];
  private readonly zoomIn: () => number;
  private readonly zoomOut: () => number;
  private dragX = 0;
  private dragY = 0;
  private pendingZoom = 1;
  private lookValue: Vec2 = ZERO;
  private zoomValue = 1;
  private actedValue = false;
  private tapped = false;

  constructor(deps: ControlsDeps, config: ControlsConfig = {}) {
    const { router, keyboard, gamepads, options } = deps;
    const moveMode = config.move ?? 'stick';
    const lookMode = config.look ?? 'drag';
    const buttons = config.buttons ?? [];
    if (buttons.length > MAX_BUTTONS) {
      throw new RangeError(`At most ${MAX_BUTTONS} buttons are supported, got ${buttons.length}`);
    }
    if (new Set(buttons.map((button) => button.id)).size !== buttons.length) {
      throw new Error('Button ids must be unique');
    }
    this.deps = deps;
    this.config = config;

    const moveSide = (): Side => (options.get('leftHanded') ? 'right' : 'left');
    const actionSide = (): Side => (options.get('leftHanded') ? 'left' : 'right');

    this.touchButtons = buttons.map((button, index) => ({
      config: button,
      button: new TouchButton({
        name: button.id,
        area: (view) => buttonLayout(buttons.length, view, actionSide())[index] ?? NOWHERE,
      }),
    }));
    this.moveStick =
      moveMode === 'stick'
        ? new Joystick({ name: 'move', zone: (pointer, view) => inCorner(pointer, view, moveSide()) })
        : null;
    this.aimStick =
      lookMode === 'stick'
        ? new Joystick({ name: 'aim', zone: (pointer, view) => inCorner(pointer, view, actionSide()) })
        : null;
    const gestures = new GestureSurface({
      onTap: (tap) => {
        this.tapped = true;
        for (const listener of [...this.tapListeners]) listener(tap);
      },
      onLongPress: (point) => {
        for (const listener of [...this.longPressListeners]) listener(point);
      },
      onDrag: (drag) => {
        if (lookMode === 'drag') {
          this.dragX += drag.dx * DRAG_LOOK;
          this.dragY += drag.dy * DRAG_LOOK;
        }
        for (const listener of [...this.dragListeners]) listener(drag);
      },
      onPinch: (pinch) => {
        this.pendingZoom *= pinch.scale;
      },
    });

    // Buttons win over sticks where they overlap; gestures take whatever is left.
    for (const { button } of this.touchButtons) this.cleanups.push(router.add(button, 20));
    if (this.moveStick) this.cleanups.push(router.add(this.moveStick, 10));
    if (this.aimStick) this.cleanups.push(router.add(this.aimStick, 10));
    this.cleanups.push(router.add(gestures, 0));

    const moveSources: AxisSource[] = [];
    if (this.moveStick) {
      const stick = this.moveStick;
      moveSources.push(
        () => stick.value,
        keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW'),
        gamepads.stick('left'),
        gamepads.dpad(),
      );
    }
    const aimSources: AxisSource[] = [];
    if (lookMode !== 'none') {
      const stick = this.aimStick;
      if (stick) aimSources.push(() => stick.value);
      aimSources.push(
        keyboard.axis('ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'),
        gamepads.stick('right'),
      );
    }
    this.actions.bindAxis('move', ...moveSources).bindAxis('aim', ...aimSources);
    for (const { config: button, button: touch } of this.touchButtons) {
      const sources: ButtonSource[] = [() => touch.read()];
      if (button.key !== undefined) sources.push(keyboard.key(button.key));
      if (button.pad !== undefined) sources.push(gamepads.button(button.pad));
      this.actions.bindButton(button.id, ...sources);
    }
    this.zoomIn = gamepads.trigger('right');
    this.zoomOut = gamepads.trigger('left');

    const applyOptions = (): void => {
      const enabled = options.get('touchControls') !== 'never';
      for (const stick of [this.moveStick, this.aimStick]) {
        if (!stick) continue;
        stick.deadZone = options.get('deadZone');
        stick.enabled = enabled;
      }
      for (const { button } of this.touchButtons) button.enabled = enabled;
    };
    applyOptions();
    this.cleanups.push(options.subscribe(applyOptions));
  }

  /** Movement with length 0..1; x is right, y is forward. */
  get move(): Vec2 {
    return this.actions.axis('move');
  }

  /** Aim direction with length 0..1 from the aim stick, arrow keys or right stick. */
  get aim(): Vec2 {
    return this.actions.axis('aim');
  }

  /**
   * Camera turn for this frame in radians, with sensitivity and inversion applied.
   * x is horizontal and y vertical; pass it to a rig's `turn`.
   */
  get look(): Vec2 {
    return this.lookValue;
  }

  /** Zoom for this frame as a factor: above 1 zooms in, below 1 out, 1 is no change. */
  get zoom(): number {
    return this.zoomValue;
  }

  /** True if the player moved, looked, zoomed, tapped or pressed a button this frame. */
  get acted(): boolean {
    return this.actedValue;
  }

  /**
   * The device the player is using: whichever was touched, typed on or pressed most
   * recently, or before any input, a guess from the screen type.
   */
  get device(): 'touch' | 'keyboard' | 'gamepad' {
    const latest = latestDevice({
      pointer: this.deps.router.lastDownTime,
      keyboard: this.deps.keyboard.lastActiveAt,
      gamepad: this.deps.gamepads.lastActiveAt,
    });
    if (latest === 'keyboard' || latest === 'gamepad') return latest;
    if (latest === 'pointer') return 'touch';
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    return coarse ? 'touch' : 'keyboard';
  }

  /** True while on-screen controls should be drawn. */
  get touchVisible(): boolean {
    if (!this.moveStick && !this.aimStick && this.touchButtons.length === 0) return false;
    const mode = this.deps.options.get('touchControls');
    if (mode !== 'auto') return mode === 'always';
    const device = latestDevice({
      pointer: this.deps.router.lastDownTime,
      keyboard: this.deps.keyboard.lastActiveAt,
      gamepad: this.deps.gamepads.lastActiveAt,
    });
    return device === null || device === 'pointer';
  }

  button(id: string): Readonly<ButtonState> {
    return this.actions.button(id);
  }

  /** Taps that no stick or button claimed. Returns a function that removes the listener. */
  onTap(listener: (tap: GestureTap) => void): () => void {
    this.tapListeners.add(listener);
    return () => {
      this.tapListeners.delete(listener);
    };
  }

  onLongPress(listener: (point: GesturePoint) => void): () => void {
    this.longPressListeners.add(listener);
    return () => {
      this.longPressListeners.delete(listener);
    };
  }

  /** Raw one-finger drags, for games that drag things rather than look around. */
  onDrag(listener: (drag: GestureDrag) => void): () => void {
    this.dragListeners.add(listener);
    return () => {
      this.dragListeners.delete(listener);
    };
  }

  /** Adds zoom from another source, such as a mouse wheel. */
  addZoom(factor: number): void {
    if (factor > 0) this.pendingZoom *= factor;
  }

  /** Call once per frame after the router and gamepads have updated. */
  update(dt: number): void {
    const { options } = this.deps;
    this.actions.update();
    const aim = this.actions.axis('aim');
    const sensitivity = options.get('lookSensitivity');
    const vertical = options.get('invertY') ? -sensitivity : sensitivity;
    this.lookValue = {
      x: (this.dragX + aim.x * STICK_LOOK * dt) * sensitivity,
      y: (this.dragY - aim.y * STICK_LOOK * dt) * vertical,
    };
    this.zoomValue =
      this.pendingZoom * Math.exp((this.zoomIn() - this.zoomOut()) * TRIGGER_ZOOM * dt);
    const move = this.actions.axis('move');
    this.actedValue =
      this.tapped ||
      Math.hypot(move.x, move.y) > 0.2 ||
      Math.hypot(aim.x, aim.y) > 0.2 ||
      this.lookValue.x !== 0 ||
      this.lookValue.y !== 0 ||
      Math.abs(this.zoomValue - 1) > 1e-3 ||
      this.touchButtons.some(({ config: button }) => this.actions.button(button.id).pressed);
    this.tapped = false;
    this.dragX = 0;
    this.dragY = 0;
    this.pendingZoom = 1;
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
  }
}
