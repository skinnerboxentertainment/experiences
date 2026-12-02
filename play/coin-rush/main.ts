import * as THREE from 'three';
import { createExperience, ease } from '../../engine/index.js';

const ROUND_SECONDS = 30;
const ARENA = 9;
const SPEED = 7;
const PENALTY_SECONDS = 3;

const app = createExperience({ storageKey: 'coin-rush', background: 0x14101e });
app.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2040, 2.4));

// Arena: floor plus four walls the player slides along.
const level = new THREE.Group();
const wall = new THREE.MeshStandardMaterial({ color: 0x3b3355 });
for (const [w, h, d, x, y, z] of [
  [ARENA * 2 + 2, 1, ARENA * 2 + 2, 0, -0.5, 0],
  [ARENA * 2 + 2, 1.5, 1, 0, 0.75, -ARENA - 0.5],
  [ARENA * 2 + 2, 1.5, 1, 0, 0.75, ARENA + 0.5],
  [1, 1.5, ARENA * 2, -ARENA - 0.5, 0.75, 0],
  [1, 1.5, ARENA * 2, ARENA + 0.5, 0.75, 0],
] as const) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wall);
  mesh.position.set(x, y, z);
  level.add(mesh);
}
app.scene.add(level);
const world = app.collision(level);

const player = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.6), new THREE.MeshStandardMaterial({ color: 0x4cc2ff }));
app.scene.add(player);
const body = world.mover({ radius: 0.4, height: 1.4 });

const coin = new THREE.Mesh(
  new THREE.CylinderGeometry(0.45, 0.45, 0.12, 24).rotateX(Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x553300 }),
);
app.scene.add(coin);

const hazards = Array.from({ length: 3 }, () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0xff4d6d }));
  app.scene.add(mesh);
  return { mesh, velocity: new THREE.Vector3(), cooldown: 0 };
});

const random = (range: number): number => (Math.random() * 2 - 1) * range;
function placeCoin(): void {
  coin.position.set(random(ARENA - 1), 0.7, random(ARENA - 1));
  coin.scale.setScalar(0.01);
  app.tweens.to(coin.scale, { x: 1, y: 1, z: 1 }, { duration: 0.35, ease: ease.backOut });
}

const controls = app.controls({ move: 'stick', look: 'none' });
app.topDownRig({ target: player.position, height: 16, tilt: 0.45, minHeight: 10, maxHeight: 24 });
const flow = app.flow({ title: 'Coin rush', hint: 'Grab coins for 30 seconds. Dodge the red blocks.' });
const timer = app.hud.stat('Time');
let timeLeft = ROUND_SECONDS;

flow.onStart(() => {
  timeLeft = ROUND_SECONDS;
  body.teleport(new THREE.Vector3(0, 0, 0));
  hazards.forEach((hazard, index) => {
    hazard.mesh.position.set(random(ARENA - 2), 0.45, index % 2 ? -6 : 6);
    hazard.velocity.set(random(1), 0, random(1)).normalize().multiplyScalar(4 + index);
    hazard.cooldown = 0;
  });
  placeCoin();
  app.sound('success');
});
flow.onEnd(() => {
  app.sound(flow.isNewBest ? 'success' : 'explode');
  app.shake.add(0.6);
});

app.onUpdate((dt) => {
  body.walk(new THREE.Vector3(controls.move.x, 0, -controls.move.y).multiplyScalar(SPEED));
  body.update(dt);
  player.position.set(body.position.x, body.position.y + 0.7, body.position.z);
  coin.rotation.y += dt * 3;

  if (player.position.distanceTo(coin.position) < 1) {
    flow.addScore(1);
    app.sound('coin');
    app.burst(coin.position, { color: 0xffd23f, count: 24 });
    app.popup('+1', coin.position, { color: '#ffd23f' });
    app.vibrate(15);
    placeCoin();
  }

  for (const hazard of hazards) {
    const { mesh, velocity } = hazard;
    hazard.cooldown -= dt;
    mesh.position.addScaledVector(velocity, dt);
    mesh.rotation.y += dt * 2;
    if (Math.abs(mesh.position.x) > ARENA - 0.5) velocity.x = -Math.sign(mesh.position.x) * Math.abs(velocity.x);
    if (Math.abs(mesh.position.z) > ARENA - 0.5) velocity.z = -Math.sign(mesh.position.z) * Math.abs(velocity.z);
    if (hazard.cooldown <= 0 && mesh.position.distanceTo(player.position) < 1) {
      hazard.cooldown = 1;
      timeLeft -= PENALTY_SECONDS;
      app.sound('hit');
      app.shake.add(0.5);
      app.vibrate([30, 40, 30]);
      app.popup(`-${PENALTY_SECONDS}s`, player.position, { color: '#ff4d6d' });
      // Bounce away from the player so the block cannot stick and hit again.
      const away = mesh.position.clone().sub(player.position).setY(0);
      if (away.lengthSq() === 0) away.set(1, 0, 0);
      velocity.copy(away.normalize().multiplyScalar(velocity.length()));
    }
  }

  timeLeft -= dt;
  timer.set(Math.max(0, Math.ceil(timeLeft)));
  if (timeLeft <= 0) flow.end();
});

app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, flow, body, coin, hazards } });
