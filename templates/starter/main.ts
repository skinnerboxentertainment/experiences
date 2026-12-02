import * as THREE from 'three';
import { createExperience } from '../../engine/index.js';

const SPEED = 5;

const app = createExperience({ storageKey: '__SLUG__' });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.5));
app.scene.add(new THREE.GridHelper(40, 40, 0x44556a, 0x2a3442));

const player = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x4cc2ff }),
);
player.position.y = 0.5;
app.scene.add(player);

// Choose the scheme and rig that fit the game; engine/README.md lists them by genre.
const controls = app.controls({
  move: 'stick',
  look: 'drag',
  buttons: [{ id: 'action', label: 'GO', key: 'Space', pad: 'a' }],
});
const rig = app.orbitRig({ target: player.position });

app.onUpdate((dt) => {
  rig.drive(controls);
  player.position.addScaledVector(rig.moveVector(controls.move), SPEED * dt);
  if (controls.button('action').justPressed) {
    app.sound('blip');
    app.burst(player.position, { color: 0x4cc2ff });
  }
});

app.start();
