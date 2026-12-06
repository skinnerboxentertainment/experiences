import {
  ActionMap,
  ButtonCluster,
  DPad,
  GestureSurface,
  Joystick,
  TouchButton,
  latestDevice,
  normalizeDirection,
  quantizeDirection,
  type AxisSource,
  type ButtonArea,
  type ButtonLike,
  type ButtonSource,
  type ButtonState,
  type Gamepads,
  type GestureDrag,
  type GestureDragEnd,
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
/** Classic face buttons: hit radius, and spacing of the pair and the diamond from their centre. */
const CLASSIC_RADIUS_PAIR = 54;
const CLASSIC_RADIUS_DIAMOND = 48;
const CLASSIC_PAIR_OFFSET = { x: 42, y: 30 };
const CLASSIC_DIAMOND_SPACING = 66;
/** Centre of a classic control group, measured from the side edge and the bottom. */
const CLASSIC_CENTRE = { fromEdge: 120, fromBottom: 130 };
const DPAD_RADIUS = 64;
/** Classic controls are sized for screens this wide and shrink on narrower ones, to a limit. */
const CLASSIC_DESIGN_WIDTH = 480;
const CLASSIC_MIN_SCALE = 0.75;
/** How far a stick or key combination must lean before it counts as a direction. */
const DIRECTION_DEAD_ZONE = 0.3;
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

/**
 * Hit areas for `count` face buttons laid out like a classic pad: one centred, two as a
 * diagonal pair (primary up and outward), three or four as a diamond with the primary at
 * the bottom, then right, left and top. Neighbouring hit circles overlap slightly, so a
 * thumb between two buttons presses both.
 */
export function classicButtonLayout(count: number, view: ViewSize, side: Side): ButtonArea[] {
  if (count > MAX_BUTTONS) {
    throw new RangeError(`At most ${MAX_BUTTONS} on-screen buttons are supported, got ${count}`);
  }
  const k = classicScale(view);
  const outward = side === 'right' ? 1 : -1;
  const cx = side === 'right' ? view.width - CLASSIC_CENTRE.fromEdge * k : CLASSIC_CENTRE.fromEdge * k;
  const cy = view.height - CLASSIC_CENTRE.fromBottom * k;
  const pair = CLASSIC_RADIUS_PAIR * k;
  if (count === 1) return [{ x: cx, y: cy, radius: pair }];
  if (count === 2) {
    const x = CLASSIC_PAIR_OFFSET.x * k;
    const y = CLASSIC_PAIR_OFFSET.y * k;
    return [
      { x: cx + outward * x, y: cy - y, radius: pair },
      { x: cx - outward * x, y: cy + y, radius: pair },
    ];
  }
  const s = CLASSIC_DIAMOND_SPACING * k;
  const r = CLASSIC_RADIUS_DIAMOND * k;
  const diamond: ButtonArea[] = [
    { x: cx, y: cy + s, radius: r },
    { x: cx + outward * s, y: cy, radius: r },
    { x: cx - outward * s, y: cy, radius: r },
    { x: cx, y: cy - s, radius: r },
  ];
  return diamond.slice(0, count);
}

/** Centre and radius of the D-pad in its bottom corner. */
export function dpadArea(view: ViewSize, side: Side): ButtonArea {
  const k = classicScale(view);
  return {
    x: side === 'left' ? CLASSIC_CENTRE.fromEdge * k : view.width - CLASSIC_CENTRE.fromEdge * k,
    y: view.height - CLASSIC_CENTRE.fromBottom * k,
    radius: DPAD_RADIUS * k,
  };
}

/** Size factor for the classic controls: 1 on wide screens, smaller on narrow phones. */
function classicScale(view: ViewSize): number {
  return Math.min(1, Math.max(CLASSIC_MIN_SCALE, view.width / CLASSIC_DESIGN_WIDTH));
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
   * `stick`: floating on-screen joystick, WASD, left stick and D-pad, analogue.
   * `dpad`: a fixed on-screen D-pad, WASD, the left stick and the controller's D-pad,
   * all snapped to `directions`; arrow keys too when `look` is `none`. Buttons then use
   * the classic pair or diamond layout. `none`: no movement input. Default `stick`.
   */
  readonly move?: 'stick' | 'dpad' | 'none';
  /** With `move: 'dpad'`: 4 or 8 directions. Default 8. Can be changed later on `Controls.directions`. */
  readonly directions?: 4 | 8;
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

/**
 * Something on screen that a drag can take hold of, rather than look around: see
 * `Controls.onGrab`.
 */
export interface Grabber {
  /** Whether a one-finger drag starting at this point takes hold of the thing. */
  hits(start: GesturePoint): boolean;
  /** Each movement of a drag that took hold. */
  move(drag: GestureDrag): void;
  /** The drag that took hold ended: the finger lifted, or a second finger arrived. */
  end?(end: GestureDragEnd): void;
}

export interface TouchControl {
  readonly config: ButtonConfig;
  readonly button: ButtonLike & { read(): boolean };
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
  readonly dpad: DPad | null;
  readonly touchButtons: readonly TouchControl[];
  private readonly deps: ControlsDeps;
  /** Everything on screen that the "On-screen controls: Never" option turns off. */
  private readonly touchInputs: { enabled: boolean }[] = [];
  private directionCount: 4 | 8;
  private moveValue: Vec2 = ZERO;
  private directionValue: Vec2 = ZERO;
  private readonly actions = new ActionMap<string, 'move' | 'aim'>();
  private readonly tapListeners = new Set<(tap: GestureTap) => void>();
  private readonly longPressListeners = new Set<(point: GesturePoint) => void>();
  private readonly dragListeners = new Set<(drag: GestureDrag) => void>();
  private readonly grabbers: Grabber[] = [];
  /** The grabber holding the current drag, if one took it when it started. */
  private grabbed: Grabber | null = null;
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
    this.directionCount = config.directions ?? 8;

    const moveSide = (): Side => (options.get('leftHanded') ? 'right' : 'left');
    const actionSide = (): Side => (options.get('leftHanded') ? 'left' : 'right');

    let cluster: ButtonCluster | null = null;
    if (moveMode === 'dpad') {
      const clusterButtons = new ButtonCluster({
        buttons: buttons.map((button, index) => ({
          name: button.id,
          area: (view: ViewSize) => classicButtonLayout(buttons.length, view, actionSide())[index] ?? NOWHERE,
        })),
      });
      cluster = clusterButtons;
      this.touchButtons = buttons.map((button, index) => {
        const face = clusterButtons.buttons[index];
        if (!face) throw new Error('Button cluster is missing a button');
        return { config: button, button: face };
      });
      if (buttons.length > 0) this.touchInputs.push(clusterButtons);
    } else {
      this.touchButtons = buttons.map((button, index) => {
        const touch = new TouchButton({
          name: button.id,
          area: (view) => buttonLayout(buttons.length, view, actionSide())[index] ?? NOWHERE,
        });
        this.touchInputs.push(touch);
        return { config: button, button: touch };
      });
    }
    this.dpad =
      moveMode === 'dpad'
        ? new DPad({ area: (view) => dpadArea(view, moveSide()), directions: this.directionCount })
        : null;
    if (this.dpad) this.touchInputs.push(this.dpad);
    this.moveStick =
      moveMode === 'stick'
        ? new Joystick({ name: 'move', zone: (pointer, view) => inCorner(pointer, view, moveSide()) })
        : null;
    this.aimStick =
      lookMode === 'stick'
        ? new Joystick({ name: 'aim', zone: (pointer, view) => inCorner(pointer, view, actionSide()) })
        : null;
    const gestures = new GestureSurface({
      // Press, hold, then drag still drags: a slow, deliberate grip is not lost.
      dragAfterLongPress: true,
      onTap: (tap) => {
        this.tapped = true;
        for (const listener of [...this.tapListeners]) listener(tap);
      },
      onLongPress: (point) => {
        for (const listener of [...this.longPressListeners]) listener(point);
      },
      onDragStart: (start) => {
        this.grabbed = this.grabbers.find((grabber) => grabber.hits(start)) ?? null;
      },
      onDrag: (drag) => {
        if (this.grabbed) this.grabbed.move(drag);
        else if (lookMode === 'drag') {
          this.dragX += drag.dx * DRAG_LOOK;
          this.dragY += drag.dy * DRAG_LOOK;
        }
        for (const listener of [...this.dragListeners]) listener(drag);
      },
      onDragEnd: (end) => {
        const grabbed = this.grabbed;
        this.grabbed = null;
        grabbed?.end?.(end);
      },
      onPinch: (pinch) => {
        this.pendingZoom *= pinch.scale;
      },
    });

    // Buttons win over sticks where they overlap; gestures take whatever is left.
    if (cluster) {
      if (buttons.length > 0) this.cleanups.push(router.add(cluster, 20));
    } else {
      for (const input of this.touchInputs) {
        if (input instanceof TouchButton) this.cleanups.push(router.add(input, 20));
      }
    }
    if (this.dpad) this.cleanups.push(router.add(this.dpad, 10));
    if (this.moveStick) this.cleanups.push(router.add(this.moveStick, 10));
    if (this.moveStick) this.touchInputs.push(this.moveStick);
    if (this.aimStick) this.touchInputs.push(this.aimStick);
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
    if (this.dpad) {
      const dpad = this.dpad;
      moveSources.push(
        () => dpad.value,
        keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW'),
        gamepads.dpad(),
        gamepads.stick('left'),
      );
      if (lookMode === 'none') moveSources.push(keyboard.axis('ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'));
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
        if (stick) stick.deadZone = options.get('deadZone');
      }
      for (const input of this.touchInputs) input.enabled = enabled;
    };
    applyOptions();
    this.cleanups.push(options.subscribe(applyOptions));
  }

  /**
   * Movement with length 0..1; x is right, y is forward (up the screen). With a D-pad
   * it is always one of the allowed directions at full length, or zero.
   */
  get move(): Vec2 {
    return this.moveValue;
  }

  /**
   * Movement snapped to whole numbers, for grid and arcade games: x and y are each -1,
   * 0 or 1. Uses `directions` (8 unless set).
   */
  get direction(): Vec2 {
    return this.directionValue;
  }

  /** 4 or 8. Changing it takes effect on the next frame, for the D-pad and every other source. */
  get directions(): 4 | 8 {
    return this.directionCount;
  }

  set directions(count: 4 | 8) {
    this.directionCount = count;
    if (this.dpad) this.dpad.directions = count;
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
    if (!this.moveStick && !this.aimStick && !this.dpad && this.touchButtons.length === 0) return false;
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

  /**
   * Lets a drag that starts on something move it instead of looking around, such as
   * turning an object by dragging on it while a drag elsewhere still turns the camera.
   * Grabbers are asked in the order they were added; the first whose `hits` accepts the
   * drag's starting point holds it until it ends. Raw `onDrag` listeners still hear every
   * drag. Returns a function that removes the grabber.
   */
  onGrab(grabber: Grabber): () => void {
    this.grabbers.push(grabber);
    return () => {
      const index = this.grabbers.indexOf(grabber);
      if (index >= 0) this.grabbers.splice(index, 1);
      if (this.grabbed === grabber) this.grabbed = null;
    };
  }

  /** True while a drag is held by a grabber (see `onGrab`). */
  get grabbing(): boolean {
    return this.grabbed !== null;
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
    const raw = this.actions.axis('move');
    this.directionValue = quantizeDirection(raw.x, raw.y, this.directionCount, DIRECTION_DEAD_ZONE);
    this.moveValue = this.dpad ? normalizeDirection(this.directionValue) : raw;
    const move = this.moveValue;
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
