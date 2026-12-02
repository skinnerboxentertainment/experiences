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

`play/touch-demo/main.ts` is a complete three.js example. Add `#debug` to its URL to draw
every live pointer with its owner.

## How it fits together

```
DOM Pointer Events ─► DomSource (queue) ─► Router (one owner per pointer)
                                              ├─ Joystick, TouchButton ─┐
                                              └─ GestureSurface         ├─► ActionMap ─► game
                              Keyboard, gamepadStick, gamepadButton ────┘
```

| Module | Role |
| --- | --- |
| `harden` | CSS and listeners that stop the page scrolling, zooming, selecting or opening a context menu on touch. `InputSystem` applies it unless `harden: false`. |
| `DomSource` | Pointer Events to a queue of plain `RawEvent`s in surface-local CSS pixels. Captures pointers, expands coalesced samples, cancels everything on window blur or page hide. |
| `Router` | Offers each new pointer to consumers by priority; the first to claim it receives all its later events. Tracks per-pointer delta and smoothed velocity. |
| `GestureSurface` | Tap, multi-tap, long-press, one-finger drag, two-finger pinch/rotate/pan. |
| `Joystick`, `TouchButton` | Headless virtual controls. `mountJoystickView` and `mountButtonView` draw them. |
| `ActionMap` | Named buttons (`pressed`, `justPressed`, `justReleased`) and 2D axes fed by any number of sources. |
| `Keyboard`, `gamepadStick`, `gamepadButton` | Non-touch sources for the action map. |
| `mountDebugOverlay` | A ring and owner label on every live pointer. |

To add your own control, implement `PointerConsumer` (`onDown` returns true to claim).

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

## What has not

- **No physical touch device has been used.** Real-finger pointer capture, coalesced
  samples, OS-issued `pointercancel`, and the Safari-specific parts of `harden`
  (`gesturestart`, `-webkit-touch-callout`) are covered only by unit tests with fakes or
  not at all. Test on an iPhone, an Android phone and a touch laptop before relying on it.

## Not included

- Action contexts (swapping binding sets for menus or vehicles): use one `ActionMap` each.
- Distinguishing mouse buttons; every button press is a pointer.
- More than one gamepad; sources read the first connected pad.
- Haptics, audio unlock, wake lock, fullscreen and PWA setup.
- A camera controller or BVH-accelerated picking; the demo's orbit camera and per-object
  raycast are deliberately minimal.
