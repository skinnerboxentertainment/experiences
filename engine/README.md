# engine

A three.js experience with the page, renderer, frame loop, input, control options, HUD
and saving already assembled. An experience's own code is only its world and its rules.

```ts
import * as THREE from 'three';
import { createExperience } from '../../engine/index.js';

const app = createExperience({ storageKey: 'my-game' });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.5));

const player = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
app.scene.add(player);

const controls = app.controls({
  move: 'stick',
  look: 'drag',
  buttons: [{ id: 'jump', label: 'JUMP', key: 'Space', pad: 'a' }],
});
const rig = app.orbitRig({ target: player.position });

app.onUpdate((dt) => {
  rig.drive(controls); // look and zoom
  player.position.addScaledVector(rig.moveVector(controls.move), 5 * dt);
  if (controls.button('jump').justPressed) jump();
});

app.start();
```

`npm run new -- <slug> "<Title>" "<Description>"` creates a folder with exactly this shape.

## What `createExperience` sets up

- A full-screen canvas with a `THREE.WebGLRenderer` (pixel ratio capped at 2), `app.scene`
  and `app.camera`, resized to fit every frame.
- A frame loop: input, then your `onUpdate` callbacks with the step in seconds (capped at
  0.05), then camera rigs, then render.
- Touch, mouse, keyboard and gamepad input through `kit/`, with browser scrolling and
  zooming suppressed on the canvas.
- A gear button and options panel (also Escape and the controller's Menu button) for look
  sensitivity, invert look, left-handed layout, stick dead zone and on-screen controls.
  Choices are saved per experience.
- `app.hud` for interface, `app.save` for progress, `app.pick` for tapping 3D objects.
- `#debug` on the URL draws every live touch with the control that owns it.

## Choosing controls and a camera

`app.controls(config)` gives one scheme across touch, keyboard and gamepad:

| Read | Meaning | Sources |
| --- | --- | --- |
| `controls.move` | Vector, length 0..1; x right, y forward | On-screen stick, WASD, left stick, D-pad |
| `controls.look` | Camera turn this frame, in radians | Drag, arrow keys, right stick |
| `controls.aim` | Vector, length 0..1 | Second on-screen stick (`look: 'stick'`), arrow keys, right stick |
| `controls.zoom` | Factor this frame; above 1 is closer | Pinch, mouse wheel, triggers |
| `controls.button(id)` | `pressed`, `justPressed`, `justReleased` | On-screen button, its `key`, its `pad` button |
| `controls.onTap(fn)` | Taps no control claimed, with `x`, `y`, `count` | Touch, mouse |
| `controls.onDrag(fn)`, `onLongPress(fn)` | Raw drags and long presses | Touch, mouse |

| Kind of experience | `controls` | Camera |
| --- | --- | --- |
| Third-person, exploration | `move: 'stick', look: 'drag'`, buttons | `app.orbitRig({ target: player.position })` |
| Twin-stick, top-down action | `move: 'stick', look: 'stick'`; read `aim` | `app.topDownRig({ target: player.position })` |
| Clicker, incremental, idle | `move: 'none', look: 'drag'`; `onTap` + `app.pick`; `app.hud` | `app.orbitRig` on the subject |
| Puzzle, board, drag-and-drop | `move: 'none', look: 'none'`; `onTap`, `onDrag` + `app.pick` | `app.topDownRig`, or place `app.camera` yourself |
| Viewer, showcase | `move: 'none', look: 'drag'` | `app.orbitRig` |
| One-button, runner | `move: 'none', look: 'none'`, one button | Place `app.camera` yourself |

Up to four buttons, most used first; they cluster in the bottom corner opposite the move
stick and take touches ahead of a stick sharing that corner. Rigs made through `app` are
updated for you. `rig.moveVector(controls.move)` turns stick input into a ground direction
that matches what the player sees.

## HUD

```ts
const coins = app.hud.stat('Coins');           // readout at the top; numbers are shortened (1.23K)
coins.set(1234);
app.hud.toast('Level up');                     // brief message
const fire = app.hud.action('Fire', shoot);    // button in the bottom bar
const shop = app.hud.sheet('Upgrades');        // tab that opens a scrolling list
const item = shop.item({ title: 'Drill', detail: '+1 per tap', action: '10', onPress: buy });
item.update({ action: '15', enabled: coins >= 15 });
```

HUD elements are part of the page, so a press on them never reaches the 3D world.
`formatNumber` is exported for prices and other text.

## Saving

```ts
const save = app.save({ coins: 0, level: 1, muted: false });
save.data.coins += 5; // stored every 10 seconds and when the page is hidden
save.save();          // store now, after something that must not be lost
```

State is a flat record of numbers, strings and booleans. A stored field is used only if
its type matches its default, so fields can be added or changed between releases.

## What has been verified

- Unit tests cover the control scheme on every device, the camera rigs, the button
  layout, number formatting and saving.
- `play/touch-demo` and `play/crystal-clicker` were driven in a desktop browser with
  synthetic touches, a mouse wheel and a simulated Xbox pad: movement, look, zoom, jump,
  picking, the options panel, HUD readouts, the upgrade sheet, buying, and saved progress.

## What has not

- No physical phone, tablet or controller has run these. Layout on small or notched
  screens, and in portrait, is designed for but untested.
- `Experience` itself (page assembly, renderer, loop) has no unit test; it is covered only
  by the browser run above.

## Not included

- Physics, audio, model or texture loading, particles, multiplayer.
- Game-specific settings in the options panel; it holds the standard control options.
- A loading screen, an orientation prompt, or recovery from a lost graphics context.
- More than four on-screen buttons, or button remapping.
