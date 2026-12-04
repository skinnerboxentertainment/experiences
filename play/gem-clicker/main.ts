import * as THREE from 'three';
import { createExperience, ease, formatNumber } from '../../engine/index.js';

const UPGRADES = [
  { field: 'picks', title: 'Sharper pick', detail: '+1 shard per tap', baseCost: 10, growth: 1.5 },
  { field: 'drones', title: 'Mining drone', detail: '+1 shard per second', baseCost: 25, growth: 1.6 },
] as const;

function cost(upgrade: (typeof UPGRADES)[number], owned: number): number {
  return Math.floor(upgrade.baseCost * upgrade.growth ** owned);
}

// The gem's six corners, one alignment each. Opposite corners are opposed alignments.
const ALIGNMENTS = [
  { name: 'Order', color: 0x4da6ff, corner: new THREE.Vector3(1, 0, 0) },
  { name: 'Chaos', color: 0xff4d4d, corner: new THREE.Vector3(-1, 0, 0) },
  { name: 'Light', color: 0xffe066, corner: new THREE.Vector3(0, 1, 0) },
  { name: 'Shadow', color: 0x9b5cff, corner: new THREE.Vector3(0, -1, 0) },
  { name: 'Life', color: 0x5cff8a, corner: new THREE.Vector3(0, 0, 1) },
  { name: 'Death', color: 0x9aa3b5, corner: new THREE.Vector3(0, 0, -1) },
] as const;

/**
 * Feel settings, changed from the Tuning sheet while playing so they can be tried in
 * hand. Each steps through its choices; the middle one is the default.
 */
const TUNING = [
  { field: 'tapMode', title: 'Tap', detail: 'Poke pushes the gem away; twist turns the tapped corner home', choices: [['Poke', 0], ['Twist', 1]] },
  { field: 'push', title: 'Push strength', detail: 'How far one tap turns the gem', choices: [['Soft', 0.5], ['Medium', 1], ['Hard', 2]] },
  { field: 'damping', title: 'Spin-down', detail: 'How fast the gem stops turning after a tap', choices: [['Slippery', 0.4], ['Normal', 1.2], ['Sticky', 3.5]] },
  { field: 'drift', title: 'Drift', detail: 'The gem wandering out of alignment on its own', choices: [['Off', 0], ['Gentle', 0.12], ['Strong', 0.35]] },
  { field: 'falloff', title: 'Falloff', detail: 'How hard misalignment cuts the payout', choices: [['Gentle', 1], ['Sharp', 2], ['Brutal', 4]] },
] as const;
type TuningField = (typeof TUNING)[number]['field'];

const app = createExperience({ storageKey: 'gem-clicker', background: 0x0d0f1a });
app.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a1030, 2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(3, 5, 2);
app.scene.add(sun);

/** The alignment whose corner is nearest a direction in the gem's own space. */
function nearestAlignment(local: THREE.Vector3): (typeof ALIGNMENTS)[number] {
  let best: (typeof ALIGNMENTS)[number] = ALIGNMENTS[0];
  for (const alignment of ALIGNMENTS) {
    if (local.dot(alignment.corner) > local.dot(best.corner)) best = alignment;
  }
  return best;
}

// Colour each corner of the gem; faces blend between the three corners they touch.
const geometry = new THREE.OctahedronGeometry(1.2);
const position = geometry.getAttribute('position');
const colors: number[] = [];
const scratch = new THREE.Vector3();
const tint = new THREE.Color();
for (let i = 0; i < position.count; i++) {
  tint.set(nearestAlignment(scratch.fromBufferAttribute(position, i)).color);
  colors.push(tint.r, tint.g, tint.b);
}
geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
const crystal = new THREE.Mesh(
  geometry,
  new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x151520, flatShading: true }),
);
app.scene.add(crystal);

// The containment: a fixed cage with a socket at each corner in its alignment's colour.
// The gem is aligned when every corner points at the socket of its own colour.
const CAGE = 2.1;
app.scene.add(
  new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.OctahedronGeometry(CAGE)),
    new THREE.LineBasicMaterial({ color: 0x8090b0, transparent: true, opacity: 0.35 }),
  ),
);
const sockets = ALIGNMENTS.map((alignment) => {
  const socket = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 16, 12),
    new THREE.MeshBasicMaterial({ color: alignment.color, transparent: true }),
  );
  socket.position.copy(alignment.corner).multiplyScalar(CAGE);
  app.scene.add(socket);
  return socket;
});

const controls = app.controls({
  move: 'none',
  look: 'drag',
  hint: 'Tap the gem for shards. Every tap turns it: keep its colours on their sockets',
});
const rig = app.orbitRig({
  target: crystal.position,
  distance: 10,
  pitch: 0.35,
  yaw: 0.6,
  minDistance: 6,
  maxDistance: 16,
});
const save = app.save({ shards: 0, picks: 0, drones: 0, tapMode: 0, push: 1, damping: 1, drift: 1, falloff: 1 });

/** The chosen value of a tuning setting; `save` holds the index of the choice. */
function tuning(field: TuningField): number {
  const setting = TUNING.find((entry) => entry.field === field);
  const choice = setting?.choices[save.data[field]] ?? setting?.choices[1] ?? setting?.choices[0];
  return choice?.[1] ?? 0;
}

const shards = app.hud.stat('Shards');
const alignmentStat = app.hud.stat('Aligned');
const perTap = app.hud.stat('Per tap');

const shop = app.hud.sheet('Upgrades');
const items = UPGRADES.map((upgrade) =>
  shop.item({
    title: upgrade.title,
    detail: upgrade.detail,
    action: '',
    onPress() {
      const price = cost(upgrade, save.data[upgrade.field]);
      if (save.data.shards < price) {
        app.sound('error');
        return;
      }
      save.data.shards -= price;
      save.data[upgrade.field] += 1;
      save.save();
      app.sound('powerup');
      app.burst(crystal.position, { color: 0xffe066, count: 40, speed: 6 });
    },
  }),
);

const tuningSheet = app.hud.sheet('Tuning');
const tuningItems = TUNING.map((setting) =>
  tuningSheet.item({
    title: setting.title,
    detail: setting.detail,
    action: '',
    onPress() {
      save.data[setting.field] = (save.data[setting.field] + 1) % setting.choices.length;
      save.save();
      app.sound('click');
    },
  }),
);
tuningSheet.item({
  title: 'Realign',
  detail: 'Snap the gem back into perfect alignment',
  action: 'Reset',
  onPress() {
    crystal.quaternion.identity();
    spin.set(0, 0, 0);
    app.sound('success');
  },
});

/** Angular velocity in world space, radians per second about its direction. */
const spin = new THREE.Vector3();

/** 1 when every corner points at its own socket, 0 when the gem is turned half a revolution. */
function alignment(): number {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(crystal.quaternion.w)));
  return 1 - angle / Math.PI;
}

function payout(): number {
  return alignment() ** tuning('falloff');
}

const toCamera = new THREE.Vector3();
const lever = new THREE.Vector3();
const torque = new THREE.Vector3();
const home = new THREE.Vector3();

controls.onTap((tap) => {
  const hit = app.pick(tap, [crystal]);
  if (!hit) return;
  const local = crystal.worldToLocal(hit.point.clone());
  const corner = nearestAlignment(local);
  const strength = tuning('push');

  // Pay out at the alignment the gem had when it was tapped, then turn it.
  const rate = payout();
  const gain = (1 + save.data.picks) * rate;
  save.data.shards += gain;

  lever.copy(hit.point).sub(crystal.position);
  if (tuning('tapMode') === 0) {
    // Poke: the tapped spot moves away from the viewer, like pushing it with a finger.
    toCamera.copy(app.camera.position).sub(hit.point).normalize();
    torque.crossVectors(lever, toCamera).multiplyScalar(-strength * 1.1);
  } else {
    // Twist: the tapped corner turns toward its own socket.
    home.copy(corner.corner).applyQuaternion(crystal.quaternion);
    torque.crossVectors(home, corner.corner);
    if (torque.lengthSq() < 1e-6) torque.set(0, 0, 0);
    else torque.normalize().multiplyScalar(strength * 1);
  }
  spin.add(torque);

  const color = `#${corner.color.toString(16).padStart(6, '0')}`;
  if (rate < 0.25) {
    // Barely registers: a dull thud and grey text.
    app.sound('hit', { pitch: 0.6, volume: 0.5 });
    app.popup(`+${formatNumber(Math.round(gain * 10) / 10)}`, hit.point, { color: '#6b7080', size: 16 });
  } else {
    app.sound('blip', { pitch: 0.7 + rate * 0.6 });
    app.burst(hit.point, { color: corner.color, count: Math.round(4 + rate * 12), speed: 3, life: 0.4 });
    app.popup(`+${formatNumber(Math.round(gain * 10) / 10)} ${corner.name}`, hit.point, { color });
    app.vibrate(10);
  }
  crystal.scale.setScalar(1 + 0.15 * rate);
  app.tweens.to(crystal.scale, { x: 1, y: 1, z: 1 }, { duration: 0.3, ease: ease.backOut });
});

const axis = new THREE.Vector3();
const step = new THREE.Quaternion();
const wander = new THREE.Vector3();
const dim = new THREE.Color();

app.onUpdate((dt) => {
  // Drift: a slow random wander, so the gem never stays aligned on its own.
  const drift = tuning('drift');
  if (drift > 0) {
    wander.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(drift * 6 * dt);
    spin.add(wander);
  }
  spin.multiplyScalar(Math.exp(-tuning('damping') * dt));
  const speed = spin.length();
  if (speed > 1e-5) {
    axis.copy(spin).divideScalar(speed);
    step.setFromAxisAngle(axis, speed * dt);
    crystal.quaternion.premultiply(step).normalize();
  }
  rig.drive(controls);

  // Each socket glows as its own corner comes to point at it.
  ALIGNMENTS.forEach((entry, index) => {
    const match = Math.max(0, scratch.copy(entry.corner).applyQuaternion(crystal.quaternion).dot(entry.corner));
    const socket = sockets[index];
    if (!socket) return;
    const glow = match ** 4;
    socket.scale.setScalar(0.7 + glow * 0.9);
    socket.material.color.copy(dim.set(entry.color).multiplyScalar(0.25 + glow * 0.75));
  });

  const rate = payout();
  save.data.shards += save.data.drones * rate * dt;

  shards.set(Math.floor(save.data.shards));
  alignmentStat.set(`${Math.round(alignment() * 100)}%`);
  perTap.set(Math.round((1 + save.data.picks) * rate * 10) / 10);
  UPGRADES.forEach((upgrade, index) => {
    const owned = save.data[upgrade.field];
    const price = cost(upgrade, owned);
    items[index]?.update({
      title: `${upgrade.title} (${owned})`,
      action: formatNumber(price),
      enabled: save.data.shards >= price,
    });
  });
  TUNING.forEach((setting, index) => {
    const choice = setting.choices[save.data[setting.field]] ?? setting.choices[0];
    tuningItems[index]?.update({ action: choice[0] });
  });
});

app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, { demo: { app, controls, rig, crystal, save, shop, spin } });
