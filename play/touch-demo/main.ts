import * as THREE from 'three';
import { createExperience } from '../../engine/index.js';

const IDLE_COLOR = 0xffb454;
const PICKED_COLOR = 0x5dff9b;
const MOVE_SPEED = 5;
const JUMP_SPEED = 7;
const GRAVITY = 20;
const GROUND = 0.5;

const app = createExperience({ storageKey: 'touch-demo' });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.5));
app.scene.add(new THREE.GridHelper(40, 40, 0x44556a, 0x2a3442));

const player = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x4cc2ff }),
);
player.position.y = GROUND;
app.scene.add(player);

const targets: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
for (let i = 0; i < 8; i++) {
  const angle = (i / 8) * Math.PI * 2;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 24, 16),
    new THREE.MeshStandardMaterial({ color: IDLE_COLOR }),
  );
  sphere.position.set(Math.cos(angle) * 6, 0.6, Math.sin(angle) * 6);
  sphere.name = `Sphere ${i + 1}`;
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
  const hit = app.pick(tap, targets);
  const sphere = targets.find((target) => target === hit?.object);
  if (!sphere) return;
  const picked = sphere.material.color.getHex() === PICKED_COLOR;
  sphere.material.color.setHex(picked ? IDLE_COLOR : PICKED_COLOR);
  app.hud.toast(sphere.name);
});

let fallSpeed = 0;

app.onUpdate((dt) => {
  rig.drive(controls);
  player.position.addScaledVector(rig.moveVector(controls.move), MOVE_SPEED * dt);

  const grounded = player.position.y <= GROUND;
  if (grounded && controls.button('jump').justPressed) fallSpeed = JUMP_SPEED;
  else if (!grounded) fallSpeed -= GRAVITY * dt;
  player.position.y = Math.max(GROUND, player.position.y + fallSpeed * dt);
  if (player.position.y === GROUND && fallSpeed < 0) fallSpeed = 0;
});

app.hud.toast('Drag to look. Pinch to zoom. Tap a sphere.', 4000);
app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, controls, rig, player, targets } });
