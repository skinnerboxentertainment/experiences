# touchkit

Touch-first input for canvas and three.js games: every pointer gets exactly one owner,
gestures and on-screen controls sit on top of that, and game code reads named actions
instead of devices. This folder has no runtime dependencies.

## Quick start

```ts
import { ActionMap, GestureSurface, InputSystem, Joystick, Keyboard, TouchButton } from '../../kit/index.js';

const input = new InputSystem(renderer.domElement);

const joystick = new Joystick({ zone: (p, view) => p.x < view.width * 0.4 });
const jump = new TouchButton({ area: (view) => ({ x: view.width - 90, y: view.height - 110, radius: 56 }) });
const look = new GestureSurface({
  onDrag: (e) => rotateCamera(e.dx, e.dy),
  onPinch: (e) => zoomCamera(e.scale),
  onTap: (e) => pickObjectAt(e.x, e.y),
});

input.router.add(joystick, 10); // higher priority is offered new pointers first
input.router.add(jump, 10);
input.router.add(look, 0); // everything the controls did not claim

const keyboard = new Keyboard();
const actions = new ActionMap<'jump', 'move'>()
  .bindAxis('move', () => joystick.value, keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW'))
  .bindButton('jump', () => jump.read(), keyboard.key('Space'));

renderer.setAnimationLoop(() => {
  input.update(); // drain queued pointer events, route them, run recognizers
  actions.update(); // sample every binding
  const move = actions.axis('move'); // length 0..1, x right, y up
  if (actions.button('jump').justPressed) startJump();
});
```

Experiences normally use this through [engine/](../engine/README.md), which assembles
it with three.js. `engine/controls.ts` is a complete example of wiring the pieces together.

## How it fits together

```
DOM Pointer Events ─► DomSource (queue) ─► Router (one owner per pointer)
                                              ├─ Joystick, TouchButton ─┐
                                              └─ GestureSurface         ├─► ActionMap ─► game
                                                  Keyboard, Gamepads ───┘
```

| Module | Role |
| --- | --- |
| `harden` | CSS and listeners that stop the page scrolling, zooming, selecting or opening a context menu on touch. `InputSystem` applies it unless `harden: false`. |
| `DomSource` | Pointer Events to a queue of plain `RawEvent`s in surface-local CSS pixels. Captures pointers, expands coalesced samples, cancels everything on window blur or page hide. |
| `Router` | Offers each new pointer to consumers by priority; the first to claim it receives all its later events. Tracks per-pointer delta and smoothed velocity. |
| `GestureSurface` | Tap, multi-tap, long-press, one-finger drag, two-finger pinch/rotate/pan. |
| `Joystick`, `TouchButton` | Headless virtual controls. `mountJoystickView` and `mountButtonView` draw them. |
| `ActionMap` | Named buttons (`pressed`, `justPressed`, `justReleased`) and 2D axes fed by any number of sources. |
| `Keyboard` | Held keys by `KeyboardEvent.code`, as button and axis sources. |
| `Gamepads` | Detects pads by polling, classifies them, and exposes the most recently used one as sources named after Xbox buttons. |
| `latestDevice` | Names whichever of pointer, keyboard or gamepad was used last, for showing the right controls. |
| `Options` | Player settings from a schema: validated, saved to `localStorage`, observable. `mountOptionsPanel` builds the settings UI from the same schema. |
| `mountDebugOverlay` | A ring and owner label on every live pointer. |

To add your own control, implement `PointerConsumer` (`onDown` returns true to claim).

## Gamepad

```ts
const gamepads = new Gamepads({ deadZone: () => options.get('deadZone') });
gamepads.onConnect = (pad) => showToast(pad.kind); // 'xbox' | 'standard' | 'unsupported'

actions
  .bindAxis('move', () => joystick.value, gamepads.stick('left'), gamepads.dpad())
  .bindAxis('look', gamepads.stick('right'))
  .bindButton('jump', () => jump.read(), gamepads.button('a'));
const throttle = gamepads.trigger('right'); // 0..1

// each frame, before actions.update():
gamepads.update(now);
```

Buttons are `a b x y lb rb lt rt view menu ls rs up down left right home`. Any pad the
browser reports with the standard mapping works with these names; `kind` is `xbox` when
its id names an Xbox or XInput device. A pad the browser could not map is announced as
`unsupported` and never read. Browsers reveal a pad only after a button is pressed on it.

## Options

```ts
const options = new Options(
  defineOptions({
    lookSensitivity: { type: 'range', label: 'Look sensitivity', default: 1, min: 0.25, max: 3, step: 0.25 },
    invertY: { type: 'toggle', label: 'Invert look up/down', default: false },
    touchControls: {
      type: 'choice',
      label: 'On-screen controls',
      default: 'auto',
      choices: [
        { value: 'auto', label: 'Automatic' },
        { value: 'never', label: 'Never' },
      ],
    },
  }),
  { storageKey: 'my-game.controls' },
);

options.get('lookSensitivity'); // typed: number
options.subscribe(() => { joystick.deadZone = options.get('deadZone'); });
const panel = mountOptionsPanel(stage, options); // panel.toggle() from a gear button
```

Ranges are clamped and snapped to their step. Saved values that are missing or no longer
valid fall back to the default, so a schema can change between releases. `Joystick` and
`TouchButton` have an `enabled` flag, and `Joystick.deadZone` can be set at any time, so
options can drive them directly.

## Behaviour worth knowing

- **Handlers only enqueue.** Nothing reaches game code until `input.update()`, so input is
  processed at one point in the frame.
- **Frames are plain data.** Set `input.onFrame` to collect `Frame` objects; feeding the
  same frames to `router.step` on a fresh setup reproduces the session. They survive
  `JSON.stringify`.
- **Double-tap does not delay single tap.** The second tap arrives as `count: 2`.
- **A pinch ends for good when either of its two fingers lifts.** Remaining fingers do
  nothing until all are up. The same applies after a long-press.
- **A drag interrupted by a second finger or a system cancel ends with `cancelled: true`.**
- **`TouchButton.read()` latches.** A press shorter than one frame is still reported once.
- **Joystick is floating by default** and owns one pointer; pass `fixedCenter` to pin it.
- **Coordinates** are CSS pixels from the element's top-left. `toNdc` converts for a
  three.js `Raycaster`.

Default gesture thresholds (all options on `GestureSurface`): tap slop 10 px, tap 250 ms,
multi-tap gap 300 ms within 40 px, long-press 500 ms.

## What has been verified

- `npm run check` passes: TypeScript strict mode, typescript-eslint `strictTypeChecked`,
  and the unit tests in `test/`.
- The demo was driven with synthetic touch `PointerEvent`s in a desktop browser:
  joystick and camera drag on two simultaneous pointers with separate owners,
  pinch zoom, tap-to-pick through the raycaster, a sub-frame jump press, double-tap, and
  window blur releasing a held joystick. No console errors.
- Gamepad and options were driven the same way with a simulated Xbox pad standing in for
  `navigator.getGamepads`: connect and disconnect notices, both sticks, a trigger, A and
  Menu, on-screen controls hiding while the pad is in use, and every control in the
  options panel including save and reset.

## What has not

- **No physical touch device has been used.** Real-finger pointer capture, coalesced
  samples, OS-issued `pointercancel`, and the Safari-specific parts of `harden`
  (`gesturestart`, `-webkit-touch-callout`) are covered only by unit tests with fakes or
  not at all. Test on an iPhone, an Android phone and a touch laptop before relying on it.
- **No physical controller has been used.** How a real Xbox pad reports its id and
  mapping in each browser, over USB and Bluetooth, is untested.

## Not included

- Action contexts (swapping binding sets for menus or vehicles): use one `ActionMap` each.
- Distinguishing mouse buttons; every button press is a pointer.
- Local multiplayer; the sources follow one pad, the most recently used.
- Button remapping, rumble, and gamepad navigation of the options panel.
- Haptics, audio unlock, wake lock, fullscreen and PWA setup.
- A camera controller or BVH-accelerated picking; the demo's orbit camera and per-object
  raycast are deliberately minimal.
