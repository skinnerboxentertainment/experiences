# engine

A three.js experience with the page, renderer, frame loop, input, options, HUD, sound,
collision, game flow, effects and saving already assembled. An experience's own code is
only its world and its rules.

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
- A gear button and options panel (also Escape and the controller's Menu button) for
  sound, volume, vibration, look sensitivity, invert look, left-handed layout, stick dead
  zone and on-screen controls. Choices are saved per experience.
- Sound that unlocks on the player's first touch, click or key, and goes quiet while the
  page is hidden.
- `app.hud` for interface, `app.save` for progress, `app.pick` for tapping 3D objects.
- A loading screen with the page's title while the engine downloads, and an error screen
  with Reload if anything throws. Both are added to each page at build time, so they work
  before the engine has loaded.
- Control hints on the first visit, worded for the device in hand (touch, keyboard or
  controller), with a ring showing where the move stick is on touch screens. They show
  once play starts and clear after the player acts or after 7 seconds.
- `#debug` on the URL draws every live touch with the control that owns it.

## Choosing controls and a camera

`app.controls(config)` gives one scheme across touch, keyboard and gamepad:

| Read | Meaning | Sources |
| --- | --- | --- |
| `controls.move` | Vector, length 0..1; x right, y forward | On-screen stick or D-pad, WASD, left stick, controller D-pad |
| `controls.direction` | Whole numbers -1, 0 or 1 per axis, snapped to `controls.directions` (4 or 8) | Same as `move` |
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
| Retro, arcade, grid | `move: 'dpad', look: 'none', directions: 4 or 8`, 2 or 4 buttons; read `direction` | `app.topDownRig` |

Add `hint: 'Tap the crystal'` to `controls` for one game-specific line in the first-run
hints.

For a viewer or an object on a stand, `app.orbitRig({ target, free: true })` drops the
tilt limits so the camera can tumble right round, over the top and underneath, turning
smoothly through the poles. `rig.free` can be switched while playing.

`move: 'dpad'` gives a fixed D-pad in the bottom corner and lays the buttons out like a
classic pad: two as a diagonal pair, three or four as a diamond (primary at the bottom).
The thumb can slide round the D-pad without lifting and roll between buttons; a thumb
between two buttons presses both. Keyboard and controller input snap to the same 4 or 8
directions, and arrow keys move too when `look` is `none`. `controls.directions` can be
switched between 4 and 8 while playing. The controls shrink on screens narrower than
480 px so the D-pad never reaches the buttons. Use `app.hud.action(label, fn, { place:
'top' })` for HUD buttons, so the bottom corners stay clear. `play/retro-pad` is the
example.

Up to four buttons, most used first; they cluster in the bottom corner opposite the move
stick and take touches ahead of a stick sharing that corner. Rigs made through `app` are
updated for you. `rig.moveVector(controls.move)` turns stick input into a ground direction
that matches what the player sees.

## Sound and vibration

```ts
app.sound('coin');                           // a built-in effect
app.sound('blip', { pitch: 1.2, volume: 0.5 });
app.sound([1, 0.05, 600, 0, 0.1, 0.2, 2]);   // any ZzFX parameter list
app.audio.playMusic([0, 3, 7, 3, 5, null, 2, null], { bpm: 140 }); // looping melody
app.vibrate(20);                             // Android only; iPhones ignore it
```

Built-in effects: `blip click coin jump land hit explode powerup error success`. They are
synthesized in code by ZzFX (MIT; the generator is copied into `engine/zzfx.ts`), so no
audio files are downloaded. New effects can be designed at
https://killedbyapixel.github.io/ZzFX/ and pasted in as a parameter list. Music notes are
semitones above A4 (0 is A4, 3 is C5, -12 is A3), one per eighth note, `null` for a rest.

```ts
app.bell(440, { inharmonicity: 0, sustain: 1 });   // a pure, ringing singing bowl
app.bell(330, { inharmonicity: 1, sustain: 0 }, { when: app.audio.now + 0.1 }); // dull clang, later
const hum = app.drone({ freq: 110, beatHz: 6, volume: 0.3, cutoff: 600 }); // held, beating tone
hum.set({ beatHz: 0 });                            // glides; 0 is a still, in-tune unison
const body = app.resonator({ freq: 440, decay: 0.15, volume: 0.4 }); // a struck body that rings on
body.strike(1);                                    // each strike adds to what is still ringing
body.set({ decay: 0.3 });                          // ring longer; the ring carries on, gliding
app.beat.setBpm(100, app.musicTime());             // the beat quickens without jumping
const onBeat = 1 - app.beat.phase(app.musicTime()); // 1 on the beat, falling to 0
```

Effects and music have their own volumes in the options panel, and everything passes a
limiter, so stacked sounds cannot clip. `app.musicTime()` is when sound now playing
reaches the player's ears: judge and draw beats against it, not the frame clock.

## Collision and movement

```ts
const world = app.collision(levelGroup);     // floors, walls, ramps, platforms
const body = world.mover({ position: start });

app.onUpdate((dt) => {
  body.walk(rig.moveVector(controls.move).multiplyScalar(5));
  if (controls.button('jump').justPressed && body.jump()) app.sound('jump');
  body.update(dt);
  if (body.landed && body.lastLandingSpeed > 4) app.shake.add(0.3);
  player.position.copy(body.position);      // feet position
});
```

A mover is a capsule that falls, jumps, stands on floors and ramps, and slides along
walls. Level geometry is built once from meshes; call `world.rebuild()` after moving level
pieces. `world.raycast(origin, direction, far)` finds the nearest surface. For stacking,
joints or vehicles, a full physics engine (Rapier) can be added per game; it is a 1.2 MB
download, so it is not part of the engine.

## Game flow

```ts
const flow = app.flow({ title: 'Coin rush', hint: 'Grab coins for 30 seconds' });
flow.onStart(() => resetWorld());            // every start, including Play again
flow.addScore(1);
flow.end();                                  // game over; best score is saved
```

This adds a title screen with a big Play button (which also unlocks sound), a pause
screen, a game-over screen with score and best, and a score readout. While a flow exists,
`onUpdate` callbacks, tweens and particles run only during play. The game pauses when the
options panel opens or the page is hidden. Enter, Space and the controller's A button
press the screen's button; a 0.6-second guard stops a held button from skipping the
game-over screen. Use `best: 'lower'` for games scored by time.

## Effects

```ts
app.burst(position, { color: 0xffd23f, count: 24 });      // particle burst
app.popup('+10', position, { color: '#ffd23f' });         // floating text in the world
app.shake.add(0.4);                                        // camera shake, 0..1
app.tweens.to(mesh.scale, { x: 1, y: 1, z: 1 }, { duration: 0.3, ease: ease.backOut });
app.tweens.delay(2, () => spawnEnemy());                   // runs on game time
```

Tweens work on any object with number fields and support delay, repeat (including
`Infinity`), yoyo and the curves in `ease`. Particles are drawn in one batch of up to 512;
popups are page text, so any characters work.

## HUD

```ts
const coins = app.hud.stat('Coins');           // readout at the top; numbers are shortened (1.23K)
coins.set(1234);
app.hud.toast('Level up');                     // brief message
const power = app.hud.meter('Power');          // a bar at the top that fills and drains
power.set(0.4);                                // shows 40%; or power.set(0.4, 'x3 6s')
app.hud.banner('LEVEL UP', { color: '#ffe066' }); // big words across the screen for big moments
app.tip('first-jump', 'Tap twice to double-jump'); // a teaching card, shown once ever
const timing = app.hud.timingStrip();          // marks each tap early or late against the beat
timing.setRange(0.3, 0.09); timing.setVisible(true); timing.mark(-0.04);
const fire = app.hud.action('Fire', shoot);    // button in the bottom bar
const shop = app.hud.sheet('Upgrades');        // tab that opens a scrolling list
const item = shop.item({ title: 'Drill', detail: '+1 per tap', action: '10', onPress: buy });
item.update({ action: '15', enabled: coins >= 15 });
const extras = app.settingsSheet('Extras');    // no tab: a row in the gear's options panel opens it
```

HUD elements are part of the page, so a press on them never reaches the 3D world.
`formatNumber` is exported for prices and other text.

Tips queue so only one shows at a time, and wait while play is paused or the control hints
are up. Ask for one at the moment its lesson applies; the engine remembers which the
player has seen. Use toasts for passing news, banners for big moments, popups (in the
world) for the result of an action, and tips to teach.

## Saving

```ts
const save = app.save({ coins: 0, level: 1, muted: false });
save.data.coins += 5; // stored every 10 seconds and when the page is hidden
save.save();          // store now, after something that must not be lost
```

State is a flat record of numbers, strings and booleans. A stored field is used only if
its type matches its default, so fields can be added or changed between releases.

## Turning things by dragging

```ts
const detents = new Detents(THREE.MathUtils.degToRad(15)); // a heavy dial: 15° clicks; 0 is smooth
controls.onGrab({
  hits: (start) => Math.hypot(start.x - area.x, start.y - area.y) <= area.radius, // starts on it?
  move(drag) {
    const view = arcballDrag(drag.x - drag.dx, drag.y - drag.dy, drag.x, drag.y, area);
    for (const click of detents.add(viewToWorld(view, app.camera.quaternion))) {
      object.quaternion.premultiply(click);
    }
  },
  end: () => detents.release(),
});
```

`controls.onGrab` lets a drag that starts on something move it, while a drag that starts
anywhere else still turns the camera (`look: 'drag'`). The first grabber whose `hits`
accepts the starting point holds the drag until the finger lifts, even if it slides off;
`controls.grabbing` says whether one is held. `area` is the object's outline on screen in
CSS pixels.

`arcballDrag` turns an object like a ball under the finger: a drag through the middle
tilts it, a drag around the outline rolls it. Make the arcball's radius a little smaller
than the outline to give the object a ring near its edge that rolls it.

## Tuning: feel, flow and juice

Keep every number that shapes how an experience feels in one typed list, not scattered
through the code, so each can be tried in hand and switched off on its own.

```ts
// tuning.ts
export const TUNING = defineOptions({
  push: { type: 'range', label: 'Push strength', group: 'Feel', default: 1, min: 0.25, max: 2.5, step: 0.25 },
  encore: { type: 'toggle', label: 'Fling and Encore', group: 'Flow', default: true },
  shake: { type: 'toggle', label: 'Screen shake', group: 'Juice', default: true },
});

// main.ts
const tune = app.tuning(TUNING);   // a tuning-fork row in the gear's options panel opens it
if (tune.get('shake')) app.shake.add(0.2);
```

- Group settings as Feel (how input answers), Flow (rules and pacing), Juice (extra
  response: give each effect its own switch, and scale them with one amount) and
  Experimental (new mechanics, off by default until they prove themselves).
- Changes save on the device, apart from the game's own save. The panel's Reset returns
  every setting to its default.
- `?tune=key=value,key=value` in the address sets settings (toggles take `on`/`off`;
  values out of range are clamped), and `?tune=reset` resets them, so a build can be
  shared with a setting already changed.
- The Tuning row is hidden from players: it appears in the gear's options once `?tune`
  (bare, or with settings) has been in the address, and stays until `?tune=off`.
- `app.reducedMotion` is true when the player, or their device, asks for less motion.
  Screen shake already stops then; also calm camera moves and fast backgrounds.
- `app.settingsSheet(title)` is still there for a list of buttons rather than settings.

## What has been verified

- Unit tests cover the control scheme on every device, the camera rigs, the button
  layout, number formatting, saving, sound scheduling with a stand-in audio context,
  collision and movement against real three.js geometry, game flow, tweens, particles
  and shake.
- The ZzFX generator in `engine/zzfx.ts` was compared with the original ZzFX Micro 1.4.0
  on six parameter sets and produced the same samples.
- Every push runs the render check in `smoke/`: each experience is opened in a headless
  phone-sized Chromium with software WebGL, must draw, starts its game if it has a start
  screen, takes taps, and must log no errors. It was shown to fail on a game that throws
  after starting and on one that draws nothing.
- The game-over guard was timed in headless Chromium: a press 79 ms after game over was
  ignored and one 0.7 seconds later restarted.
- The D-pad and button cluster are unit-tested for snapping, sliding, rolling, presses
  shorter than a frame, two thumbs, and layout clearance on a 360 px phone; disabling
  the roll tracking failed four of those tests. The render check drives Retro pad with
  real multi-touch: a held diagonal, a slide to up, A pressed while holding a direction,
  switching to 4-way, and switching to two buttons.
- The render check also covers the loading screen (shown while the engine is held back,
  gone after the first frame), the error screen (shown for an uncaught error, dismissible)
  and the hints (shown on a first visit, cleared by a tap, not shown after a reload; in a
  game with a start screen, only after Play). The hints test was shown to fail when the
  "seen" flag is not saved.
- Every build checks that no page downloads more than 360 KB of gzipped JavaScript
  (`scripts/size.js`); each experience page was about 153 KB when the check was added
  at 180 KB, raised to 360 KB once Resonance reached 176 KB.
- The repository owner played the three examples on one phone (model and browser not
  recorded): sound and vibration worked, and the controls and layout held up.

## What has not

- Only one phone has run these. Vibration working suggests it was Android, so iPhone
  behaviour (sound unlock timing, the silent switch) is unconfirmed. Tablets, small or
  notched screens, and a physical controller are untested.
- The built-in sound effects were written for this engine and have been heard on one
  phone, but not tuned by ear.
- The first-run hints and the loading screen have not been seen on a real phone.
- `Experience` itself (page assembly, renderer, loop) has no unit test; it is covered by
  the render check and by the browser runs above.

## Not included

- Full rigid-body physics, positional audio, model or texture loading, multiplayer.
- Game-specific settings in the options panel; it holds the standard options.
- An orientation prompt, a progress bar on the loading screen, or recovery from a lost
  graphics context.
- More than four on-screen buttons, or button remapping.
