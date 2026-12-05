export type {
  Frame,
  Pointer,
  PointerConsumer,
  PointerKind,
  RawEvent,
  Vec2,
  ViewSize,
} from './types.js';
export { applyDeadZone, toNdc } from './math.js';
export { Router, type ActivePointer } from './router.js';
export {
  GestureSurface,
  swipeDirection,
  type GestureDrag,
  type GestureDragEnd,
  type GestureOptions,
  type GesturePinch,
  type GesturePoint,
  type GestureTap,
  type SwipeDirection,
} from './gestures.js';
export {
  ButtonCluster,
  DPad,
  Joystick,
  TouchButton,
  normalizeDirection,
  quantizeDirection,
  type ButtonArea,
  type ButtonClusterOptions,
  type ClusterButton,
  type DPadOptions,
  type JoystickOptions,
  type TouchButtonOptions,
} from './controls.js';
export {
  ActionMap,
  Keyboard,
  latestDevice,
  type AxisSource,
  type ButtonSource,
  type ButtonState,
} from './actions.js';
export {
  Gamepads,
  XBOX_BUTTONS,
  classifyPad,
  type GamepadsOptions,
  type PadInfo,
  type PadKind,
  type PadLike,
  type PadReader,
  type XboxButton,
} from './gamepad.js';
export {
  Options,
  defineOptions,
  parseOverrides,
  safeLocalStorage,
  type ChoiceSpec,
  type OptionSchema,
  type OptionSpec,
  type OptionValue,
  type OptionValueOf,
  type OptionsConfig,
  type RangeSpec,
  type StorageLike,
  type ToggleSpec,
} from './options.js';
export { DomSource, type DomSourceOptions } from './dom-source.js';
export { harden } from './harden.js';
export { InputSystem, type InputOptions } from './input.js';
export {
  mountButtonView,
  mountDPadView,
  mountDebugOverlay,
  mountJoystickView,
  mountOptionsPanel,
  type ButtonLike,
  type OptionsPanel,
  type View,
} from './views.js';
