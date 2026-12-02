import * as THREE from 'three';
import { createExperience, ease, type ButtonConfig } from '../../engine/index.js';

// Layout comes from the URL so the 2/4 button toggle can rebuild the page: ?buttons=2&dirs=4
const params = new URLSearchParams(location.search);
const BUTTONS = params.get('buttons') === '2' ? 2 : 4;
const ARENA = 8;
const SPEED = 6;
const ARROWS: Record<string, string> = {
  '1,0': '→', '1,1': '↗', '0,1': '↑', '-1,1': '↖',
  '-1,0': '←', '-1,-1': '↙', '0,-1': '↓', '1,-1': '↘', '0,0': '·',
};

const app = createExperience({ storageKey: 'retro-pad', background: 0x12141f });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x303050, 2.4));

const level = new THREE.Group();
const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x343a5c });
for (const [w, d, x, z] of [
  [ARENA * 2 + 2, ARENA * 2 + 2, 0, 0],
  [ARENA * 2 + 2, 1, 0, -ARENA - 0.5],
  [ARENA * 2 + 2, 1, 0, ARENA + 0.5],
  [1, ARENA * 2, -ARENA - 0.5, 0],
  [1, ARENA * 2, ARENA + 0.5, 0],
] as const) {
  const floor = w > 2 && d > 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, floor ? 1 : 1.2, d), wallMaterial);
  mesh.position.set(x, floor ? -0.5 : 0.6, z);
  level.add(mesh);
}
app.scene.add(level);
const body = app.collision(level).mover({ radius: 0.45, height: 0.9 });

const playerColours = [0x4cc2ff, 0x5dff9b, 0xffd23f, 0xff7ad9];
const player = new THREE.Group();
const hull = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.9), new THREE.MeshStandardMaterial({ color: playerColours[0] }));
const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 4).rotateZ(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
nose.position.x = 0.6;
player.add(hull, nose);
app.scene.add(player);

const targets = Array.from({ length: 5 }, () => {
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshStandardMaterial({ color: 0xff7a59, flatShading: true }));
  app.scene.add(mesh);
  return mesh;
});
const placeTarget = (mesh: THREE.Mesh): void => {
  mesh.position.set((Math.random() * 2 - 1) * (ARENA - 1), 0.6, (Math.random() * 2 - 1) * (ARENA - 1));
  mesh.scale.setScalar(0.01);
  app.tweens.to(mesh.scale, { x: 1, y: 1, z: 1 }, { duration: 0.3, ease: ease.backOut });
};
targets.forEach(placeTarget);

const bolts: { mesh: THREE.Mesh; velocity: THREE.Vector3; life: number }[] = [];
const boltGeometry = new THREE.SphereGeometry(0.16, 10, 8);
const boltMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3a0 });

const allButtons: ButtonConfig[] = [
  { id: 'fire', label: 'A', key: 'KeyJ', pad: 'a' },
  { id: 'dash', label: 'B', key: 'KeyK', pad: 'b' },
  { id: 'bomb', label: 'X', key: 'KeyU', pad: 'x' },
  { id: 'paint', label: 'Y', key: 'KeyI', pad: 'y' },
];
const controls = app.controls({
  move: 'dpad',
  look: 'none',
  directions: params.get('dirs') === '4' ? 4 : 8,
  buttons: allButtons.slice(0, BUTTONS),
  hint: BUTTONS === 4 ? 'A fire, B dash, X bomb, Y paint' : 'A fire, B dash',
});
app.topDownRig({ target: player.position, height: 15, tilt: 0.5 });

const score = app.hud.stat('Score');
const padReadout = app.hud.stat('Pad');
const setUrl = (key: string, value: string): void => {
  params.set(key, value);
  history.replaceState(null, '', `?${params.toString()}`);
};
const directionToggle = app.hud.action(`${controls.directions}-WAY`, () => {
  controls.directions = controls.directions === 8 ? 4 : 8;
  directionToggle.setLabel(`${controls.directions}-WAY`);
  setUrl('dirs', String(controls.directions));
  app.sound('click');
}, { place: 'top' });
app.hud.action(`${BUTTONS} BTN`, () => {
  setUrl('buttons', BUTTONS === 4 ? '2' : '4');
  location.reload();
}, { place: 'top' });

const facing = new THREE.Vector3(1, 0, 0);
let points = 0;
let dashTime = 0;
let bombCooldown = 0;
let colour = 0;

function hit(target: THREE.Mesh): void {
  points += 10;
  app.sound('explode', { volume: 0.6, pitch: 1.4 });
  app.burst(target.position, { color: 0xff7a59, count: 24 });
  app.popup('+10', target.position, { color: '#ffd23f' });
  app.vibrate(20);
  placeTarget(target);
}

app.onUpdate((dt) => {
  const dir = controls.direction;
  if (dir.x !== 0 || dir.y !== 0) facing.set(dir.x, 0, -dir.y).normalize();

  if (controls.button('dash').justPressed && dashTime <= 0) {
    dashTime = 0.18;
    app.sound('jump', { pitch: 1.5 });
  }
  dashTime -= dt;
  const speed = dashTime > 0 ? SPEED * 3.5 : SPEED;
  const wish = dashTime > 0 ? facing.clone() : new THREE.Vector3(controls.move.x, 0, -controls.move.y);
  body.walk(wish.multiplyScalar(speed));
  body.update(dt);
  player.position.set(body.position.x, 0.3, body.position.z);
  player.rotation.y = Math.atan2(-facing.z, facing.x);

  if (controls.button('fire').justPressed) {
    const mesh = new THREE.Mesh(boltGeometry, boltMaterial);
    mesh.position.copy(player.position).addScaledVector(facing, 0.8);
    app.scene.add(mesh);
    bolts.push({ mesh, velocity: facing.clone().multiplyScalar(16), life: 1 });
    app.sound('blip', { pitch: 1.6, volume: 0.6 });
  }
  if (BUTTONS === 4) {
    bombCooldown -= dt;
    if (controls.button('bomb').justPressed && bombCooldown <= 0) {
      bombCooldown = 1.5;
      app.sound('explode');
      app.shake.add(0.5);
      app.burst(player.position, { color: 0x9ad8ff, count: 60, speed: 9, gravity: 0 });
      for (const target of targets) if (target.position.distanceTo(player.position) < 3.5) hit(target);
    }
    if (controls.button('paint').justPressed) {
      colour = (colour + 1) % playerColours.length;
      hull.material.color.setHex(playerColours[colour] ?? 0xffffff);
      app.sound('powerup', { volume: 0.5 });
    }
  }

  for (let i = bolts.length - 1; i >= 0; i--) {
    const bolt = bolts[i];
    if (!bolt) continue;
    bolt.mesh.position.addScaledVector(bolt.velocity, dt);
    bolt.life -= dt;
    const struck = targets.find((target) => target.position.distanceTo(bolt.mesh.position) < 0.7);
    if (struck) hit(struck);
    if (struck || bolt.life <= 0 || Math.abs(bolt.mesh.position.x) > ARENA || Math.abs(bolt.mesh.position.z) > ARENA) {
      app.scene.remove(bolt.mesh);
      bolts.splice(i, 1);
    }
  }
  for (const target of targets) target.rotation.y += dt * 2;

  score.set(points);
  const held = controls.config.buttons?.filter((button) => controls.button(button.id).pressed).map((button) => button.label) ?? [];
  padReadout.set(`${ARROWS[`${dir.x},${dir.y}`] ?? ''} ${held.join('')}`.trim());
});

app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, controls, body, player, targets } });
