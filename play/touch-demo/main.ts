import * as THREE from 'three';
import { createExperience } from '../../engine/index.js';

const IDLE_COLOR = 0xffb454;
const PICKED_COLOR = 0x5dff9b;
const MOVE_SPEED = 5;
const START = new THREE.Vector3(0, 0, 4);

const app = createExperience({ storageKey: 'touch-demo' });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.5));
app.scene.add(new THREE.GridHelper(40, 40, 0x44556a, 0x2a3442));

// Level: floor, three platforms and a ramp. Movers collide with all of it.
const stone = new THREE.MeshStandardMaterial({ color: 0x3a4656 });
const level = new THREE.Group();
function block(size: [number, number, number], at: [number, number, number], tilt = 0): void {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), stone);
  mesh.position.set(...at);
  mesh.rotation.z = tilt;
  level.add(mesh);
}
block([40, 1, 40], [0, -0.5, 0]);
block([3, 1, 3], [-5, 0.5, -3]);
block([3, 2, 3], [0, 1, -6]);
block([3, 3, 3], [5, 1.5, -3]);
block([6, 0.4, 2.5], [8, 1, 3], THREE.MathUtils.degToRad(22));
app.scene.add(level);
const world = app.collision(level);

const player = new THREE.Mesh(
  new THREE.BoxGeometry(0.7, 1.6, 0.7),
  new THREE.MeshStandardMaterial({ color: 0x4cc2ff }),
);
app.scene.add(player);
const body = world.mover({ position: START });

const targets: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
for (const [x, y, z] of [[-5, 1.6, -3], [0, 2.6, -6], [5, 3.6, -3], [-7, 0.6, 5], [3, 0.6, 6]] as const) {
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 24, 16),
    new THREE.MeshStandardMaterial({ color: IDLE_COLOR }),
  );
  sphere.position.set(x, y, z);
  app.scene.add(sphere);
  targets.push(sphere);
}

const controls = app.controls({
  move: 'stick',
  look: 'drag',
  buttons: [{ id: 'jump', label: 'JUMP', key: 'Space', pad: 'a' }],
});
const rig = app.orbitRig({ target: player.position });

controls.onTap((tap) => {
  if (tap.count === 2) {
    rig.reset();
    app.hud.toast('Camera reset');
    return;
  }
  const sphere = targets.find((target) => target === app.pick(tap, targets)?.object);
  if (!sphere) return;
  const picked = sphere.material.color.getHex() === PICKED_COLOR;
  sphere.material.color.setHex(picked ? IDLE_COLOR : PICKED_COLOR);
  app.sound(picked ? 'blip' : 'coin');
  app.burst(sphere.position, { color: picked ? IDLE_COLOR : PICKED_COLOR, count: 20 });
  app.popup(picked ? 'off' : 'on!', sphere.position, { color: picked ? '#ffb454' : '#5dff9b' });
  sphere.scale.setScalar(1.4);
  app.tweens.to(sphere.scale, { x: 1, y: 1, z: 1 }, { duration: 0.4, ease: (t) => 1 - (1 - t) ** 3 });
});

app.onUpdate((dt) => {
  rig.drive(controls);
  body.walk(rig.moveVector(controls.move).multiplyScalar(MOVE_SPEED));
  if (controls.button('jump').justPressed && body.jump()) app.sound('jump');
  body.update(dt);
  if (body.landed && body.lastLandingSpeed > 4) {
    app.sound('land', { volume: Math.min(1, body.lastLandingSpeed / 12) });
    app.shake.add(Math.min(0.5, body.lastLandingSpeed / 30));
    app.vibrate(15);
  }
  if (body.position.y < -10) body.teleport(START);
  player.position.set(body.position.x, body.position.y + 0.8, body.position.z);
});

app.hud.toast('Drag to look. Pinch to zoom. Tap a sphere.', 4000);
app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, controls, rig, player, body, targets } });
