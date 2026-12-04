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
// Each corner has a note (semitones from A4) in A minor pentatonic, so any two agree.
const ALIGNMENTS = [
  { name: 'Order', color: 0x4da6ff, note: 0, corner: new THREE.Vector3(1, 0, 0) },
  { name: 'Chaos', color: 0xff4d4d, note: -5, corner: new THREE.Vector3(-1, 0, 0) },
  { name: 'Light', color: 0xffe066, note: 3, corner: new THREE.Vector3(0, 1, 0) },
  { name: 'Shadow', color: 0x9b5cff, note: -2, corner: new THREE.Vector3(0, -1, 0) },
  { name: 'Life', color: 0x5cff8a, note: 5, corner: new THREE.Vector3(0, 0, 1) },
  { name: 'Death', color: 0x9aa3b5, note: -7, corner: new THREE.Vector3(0, 0, -1) },
] as const;
type Alignment = (typeof ALIGNMENTS)[number];

// Sounds are built once here: the engine caches each by its array.
const BELL = [0.7, 0, 440, 0.002, 0.02, 0.6, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.55, 0.08];
const GLASS = [0.18, 0, 1214, 0.002, 0, 0.25, 0]; // 2.76 x the bell: an inharmonic, glassy partial
const SPARKLE = [0.35, 0, 2000, 0, 0, 0.12, 0];
/** Rising steps for a streak of quick, well-aligned taps: root, third, fifth, octave... */
const LADDER = [0, 3, 7, 12, 15, 19, 24];
const semitones = (n: number): number => 2 ** (n / 12);

/**
 * Feel settings, changed from the Tuning sheet while playing so they can be tried in
 * hand. Each steps through its choices; `save` holds the index of the choice.
 */
const TUNING = [
  { field: 'tapStyle', title: 'Tap', detail: 'Twist turns the tapped corner toward its socket; poke pushes the gem away', choices: [['Twist', 1], ['Poke', 0]] },
  { field: 'push', title: 'Push strength', detail: 'How far one tap turns the gem', choices: [['Soft', 0.5], ['Medium', 1], ['Hard', 2]] },
  { field: 'jolt', title: 'Jolt', detail: 'The random shift every tap forces on the gem, growing as taps come faster', choices: [['Off', 0], ['Light', 0.2], ['Medium', 0.3], ['Hard', 0.45]] },
  { field: 'damping', title: 'Spin-down', detail: 'How fast the gem stops turning after a tap', choices: [['Slippery', 0.4], ['Normal', 1.2], ['Sticky', 3.5]] },
  { field: 'drift', title: 'Drift', detail: 'The gem wandering on its own, once it has first locked', choices: [['Off', 0], ['Gentle', 0.12], ['Strong', 0.35]] },
  { field: 'falloff', title: 'Falloff', detail: 'How hard misalignment cuts the payout', choices: [['Gentle', 1], ['Sharp', 2], ['Brutal', 4]] },
] as const;
type TuningField = (typeof TUNING)[number]['field'];

/** Alignment at which the gem snaps and locks, and below which a lock breaks. */
const LOCK_AT = 0.95;
const UNLOCK_AT = 0.9;

const app = createExperience({ storageKey: 'gem-clicker', background: 0x0d0f1a });
app.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a1030, 2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(3, 5, 2);
app.scene.add(sun);

/** The alignment whose corner is nearest a direction in the gem's own space. */
function nearestAlignment(local: THREE.Vector3): Alignment {
  let best: Alignment = ALIGNMENTS[0];
  for (const alignment of ALIGNMENTS) {
    if (local.dot(alignment.corner) > local.dot(best.corner)) best = alignment;
  }
  return best;
}

// Colour each corner of the gem; faces blend between the three corners they touch.
const GEM = 1.2;
const geometry = new THREE.OctahedronGeometry(GEM);
const position = geometry.getAttribute('position');
const colors: number[] = [];
const scratch = new THREE.Vector3();
const tint = new THREE.Color();
for (let i = 0; i < position.count; i++) {
  tint.set(nearestAlignment(scratch.fromBufferAttribute(position, i)).color);
  colors.push(tint.r, tint.g, tint.b);
}
geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
const material = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x000000, flatShading: true });
const crystal = new THREE.Mesh(geometry, material);
// Start a little out of line, so the first tap has something clear to fix.
crystal.quaternion.setFromAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), 0.7);
app.scene.add(crystal);

// The containment: a fixed cage with a socket at each corner in its alignment's colour.
// The gem is aligned when every corner points at the socket of its own colour.
const CAGE = 2.1;
app.scene.add(
  new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.OctahedronGeometry(CAGE)),
    new THREE.LineBasicMaterial({ color: 0x8090b0, transparent: true, opacity: 0.3 }),
  ),
);
const sockets = ALIGNMENTS.map((alignment) => {
  const socket = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 16, 12),
    new THREE.MeshBasicMaterial({ color: alignment.color }),
  );
  socket.position.copy(alignment.corner).multiplyScalar(CAGE);
  app.scene.add(socket);
  return socket;
});
/** A tether from each gem corner to its socket: bright while wrong, fading as it lines up. */
const tethers = ALIGNMENTS.map((alignment) => {
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: alignment.color, transparent: true }),
  );
  app.scene.add(line);
  return line;
});
/** Per-socket kick, 1 just after a tap on its corner, decaying to 0. */
const kicks = ALIGNMENTS.map(() => 0);

// An expanding ring for perfect taps and locks.
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.3, 0.38, 40),
  new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
);
app.scene.add(ring);
function ringOut(at: THREE.Vector3, color: number, size: number): void {
  ring.position.copy(at);
  ring.lookAt(app.camera.position);
  ring.material.color.set(color);
  ring.material.opacity = 0.9;
  ring.scale.setScalar(0.3);
  app.tweens.to(ring.scale, { x: size, y: size, z: size }, { duration: 0.35, ease: ease.cubicOut });
  app.tweens.to(ring.material, { opacity: 0 }, { duration: 0.35, ease: ease.cubicOut });
}

const controls = app.controls({
  move: 'none',
  look: 'drag',
  hint: 'Tap a corner to turn it toward the socket of its colour',
});
const rig = app.orbitRig({
  target: crystal.position,
  distance: 10,
  pitch: 0.35,
  yaw: 0.6,
  minDistance: 6,
  maxDistance: 16,
});
const save = app.save({
  shards: 0,
  picks: 0,
  drones: 0,
  locks: 0,
  tapStyle: 0,
  push: 1,
  jolt: 2,
  damping: 1,
  drift: 1,
  falloff: 1,
});

function tuning(field: TuningField): number {
  const setting = TUNING.find((entry) => entry.field === field);
  const choice = setting?.choices[save.data[field]] ?? setting?.choices[0];
  return choice?.[1] ?? 0;
}

function chime(notes: readonly number[], gap: number, volume = 1): void {
  notes.forEach((note, index) => {
    app.tweens.delay(index * gap, () => {
      app.sound(BELL, { pitch: semitones(note), volume });
    });
  });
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
        // A soft, sour pair rather than a buzzer.
        app.sound(BELL, { pitch: semitones(-6), volume: 0.3 });
        app.sound(BELL, { pitch: 1, volume: 0.3 });
        return;
      }
      save.data.shards -= price;
      save.data[upgrade.field] += 1;
      save.save();
      chime([0, 4, 7, 12], 0.06);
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
/** Torque held back during a hit-stop, applied when it ends. */
const pending = new THREE.Vector3();
let freeze = 0;
/** Recent tapping rate: +1 a tap, fading by about 1.5 a second. */
let heat = 0;
let locked = false;
let streak = 0;
let lastTap = -Infinity;
let time = 0;

/** 1 when every corner points at its own socket, 0 when the gem is turned half a revolution. */
function alignment(): number {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(crystal.quaternion.w)));
  return 1 - angle / Math.PI;
}

function payout(): number {
  return alignment() ** tuning('falloff') * (locked ? 2 : 1);
}

/** Where a corner currently points, in world space. */
function pointing(entry: Alignment, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(entry.corner).applyQuaternion(crystal.quaternion);
}

function lockIn(): void {
  locked = true;
  save.data.locks += 1;
  chime([0, 7, 12, 16], 0.05, 0.8);
  app.tweens.delay(0.2, () => {
    app.sound('success');
  });
  ALIGNMENTS.forEach((entry, index) => {
    const socket = sockets[index];
    if (socket) app.burst(socket.position, { color: entry.color, count: 14, speed: 2.5, life: 0.6 });
    kicks[index] = 1;
  });
  ringOut(crystal.position, 0xffffff, 7);
  app.popup('LOCKED x2', crystal.position, { color: '#ffffff', size: 30 });
  app.shake.add(0.2);
  app.vibrate([15, 40, 25]);
  if (save.data.locks === 1) app.hud.toast('Locked! From now on the gem drifts. Keep it steady');
  save.save();
}

function unlock(): void {
  locked = false;
  app.sound(BELL, { pitch: semitones(-12), volume: 0.35 });
  app.sound(BELL, { pitch: semitones(-11), volume: 0.35 });
}

const toCamera = new THREE.Vector3();
const lever = new THREE.Vector3();
const torque = new THREE.Vector3();
const home = new THREE.Vector3();
const jolt = new THREE.Vector3();

controls.onTap((tap) => {
  const hit = app.pick(tap, [crystal]);
  if (!hit) return;
  const corner = nearestAlignment(crystal.worldToLocal(hit.point.clone()));
  const index = ALIGNMENTS.indexOf(corner);
  const aligned = alignment();
  const tier = locked ? 'perfect' : aligned >= 0.5 ? 'good' : 'dull';

  // Pay out at the alignment the gem had when it was tapped, then turn it.
  const gain = (1 + save.data.picks) * payout();
  save.data.shards += gain;
  const shown = formatNumber(Math.round(gain * 10) / 10);

  const strength = tuning('push');
  if (tuning('tapStyle') === 1) {
    // Twist: the tapped corner turns toward its own socket, more gently as it nears it.
    pointing(corner, home);
    const error = home.angleTo(corner.corner);
    torque.crossVectors(home, corner.corner);
    if (torque.lengthSq() < 1e-6) torque.set(0, 0, 0);
    else torque.normalize().multiplyScalar(strength * (0.6 * error + 0.05) * tuning('damping'));
  } else {
    // Poke: the tapped spot moves away from the viewer, like pushing it with a finger.
    lever.copy(hit.point).sub(crystal.position);
    toCamera.copy(app.camera.position).sub(hit.point).normalize();
    torque.crossVectors(lever, toCamera).multiplyScalar(-strength * 1.1);
  }
  // Every tap also forces a random shift that grows with the tapping rate, so calm taps
  // barely disturb the gem and frantic ones shake a lock loose.
  heat += 1;
  torque.add(jolt.randomDirection().multiplyScalar(tuning('jolt') * strength * heat * 0.5));

  // Quick, well-aligned taps climb a ladder of notes; a dull tap starts it over.
  streak = tier !== 'dull' && time - lastTap < 0.8 ? streak + 1 : 0;
  lastTap = time;
  const step = LADDER[Math.min(streak, LADDER.length - 1)] ?? 0;
  // Misaligned taps sound a little sour, so alignment can be heard.
  const sour = (1 - aligned) * 0.7 * (Math.random() < 0.5 ? 1 : -1);
  const pitch = semitones(corner.note + step + sour + (Math.random() - 0.5) * 0.08);
  const volume = 0.85 + Math.random() * 0.15;
  kicks[index] = 1;
  const color = `#${corner.color.toString(16).padStart(6, '0')}`;

  if (tier === 'dull') {
    // Barely registers: two notes a semitone apart, grey text, a small wobble.
    app.sound(BELL, { pitch, volume: 0.35 });
    app.sound(BELL, { pitch: pitch * semitones(1), volume: 0.3 });
    app.popup(`+${shown}`, hit.point, { color: '#6b7080', size: 15 });
    squash(0.92, 1.08, 0.2);
    spin.add(torque);
    return;
  }

  app.sound(BELL, { pitch, volume });
  app.sound(GLASS, { pitch, volume });
  if (streak > 0 && streak % 5 === 0) {
    app.sound(SPARKLE, { pitch: semitones(step) });
    app.popup(`Streak ${streak}`, crystal.position, { color: '#ffffff', size: 20 });
  }
  material.emissive.set(corner.color);
  material.emissiveIntensity = tier === 'perfect' ? 1.1 : 0.6;
  app.tweens.to(material, { emissiveIntensity: 0 }, { duration: 0.25, ease: ease.quadOut });

  if (tier === 'good') {
    app.burst(hit.point, { color: corner.color, count: 10, speed: 2.5, size: 0.1, life: 0.5, gravity: -1 });
    app.popup(`+${shown} ${corner.name}`, hit.point, { color, size: 22 });
    app.shake.add(0.06);
    app.vibrate(10);
    squash(1.18, 0.86, 0.35);
    spin.add(torque);
    return;
  }

  // Perfect: a held beat, a ring, a punch of the camera and the biggest numbers.
  app.sound(SPARKLE, { pitch: semitones(corner.note + 12), volume: 0.5 });
  app.burst(hit.point, { color: 0xffffff, count: 10, speed: 6, size: 0.08, life: 0.4 });
  app.burst(hit.point, { color: corner.color, count: 24, speed: 3, size: 0.18, life: 0.6, gravity: -1 });
  ringOut(hit.point, corner.color, 2.4);
  app.popup(`+${shown}!`, hit.point, { color: '#ffe066', size: 32 });
  app.shake.add(0.22);
  app.vibrate([15, 30, 25]);
  squash(1.28, 0.8, 0.4);
  const distance = rig.distance;
  rig.distance = Math.max(6, distance - 0.4);
  app.tweens.to(rig, { distance }, { duration: 0.25, ease: ease.backOut });
  freeze = 0.06;
  pending.add(torque);
});

function squash(wide: number, tall: number, duration: number): void {
  crystal.scale.set(wide, tall, wide);
  app.tweens.to(crystal.scale, { x: 1, y: 1, z: 1 }, { duration, ease: ease.elasticOut });
}

const axis = new THREE.Vector3();
const turn = new THREE.Quaternion();
const identity = new THREE.Quaternion();
const wander = new THREE.Vector3();
const tip = new THREE.Vector3();

app.onUpdate((dt) => {
  time += dt;
  heat *= Math.exp(-1.5 * dt);

  if (freeze > 0) {
    freeze -= dt;
    if (freeze <= 0) {
      spin.add(pending);
      pending.set(0, 0, 0);
    }
  } else {
    // Drift starts once the gem has first locked; a lock holds it steadier.
    const drift = save.data.locks > 0 ? tuning('drift') * (locked ? 0.5 : 1) : 0;
    if (drift > 0) {
      wander.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(drift * 6 * dt);
      spin.add(wander);
    }
    spin.multiplyScalar(Math.exp(-tuning('damping') * dt));
    const speed = spin.length();
    if (speed > 1e-5) {
      axis.copy(spin).divideScalar(speed);
      turn.setFromAxisAngle(axis, speed * dt);
      crystal.quaternion.premultiply(turn).normalize();
    }
  }

  // Lock in near perfect alignment: a gentle magnet holds it, but taps can shake it loose.
  const aligned = alignment();
  if (!locked && aligned >= LOCK_AT && spin.length() < 0.8) lockIn();
  else if (locked && aligned < UNLOCK_AT) unlock();
  if (locked) {
    crystal.quaternion.slerp(identity, 1 - Math.exp(-1.2 * dt));
  }
  rig.drive(controls);

  // Tethers and sockets: the worst corner pulses, to say "tap this one".
  let worst = -1;
  let worstError = 0.08;
  ALIGNMENTS.forEach((entry, index) => {
    const error = pointing(entry, tip).angleTo(entry.corner) / Math.PI;
    if (error > worstError) {
      worst = index;
      worstError = error;
    }
  });
  const pulse = 0.5 + 0.5 * Math.sin(time * 8);
  ALIGNMENTS.forEach((entry, index) => {
    const error = pointing(entry, tip).angleTo(entry.corner) / Math.PI;
    const tether = tethers[index];
    const socket = sockets[index];
    if (!tether || !socket) return;
    const ends = tether.geometry.getAttribute('position');
    ends.setXYZ(0, tip.x * GEM, tip.y * GEM, tip.z * GEM);
    ends.setXYZ(1, socket.position.x, socket.position.y, socket.position.z);
    ends.needsUpdate = true;
    const wrong = Math.min(1, error * 3);
    tether.material.opacity = index === worst ? 0.35 + 0.65 * pulse : 0.05 + 0.6 * wrong;

    kicks[index] = (kicks[index] ?? 0) * Math.exp(-10 * dt);
    const glow = (1 - wrong) ** 2;
    const nudge = index === worst ? 0.25 * pulse : 0;
    socket.scale.setScalar(0.7 + glow * 0.7 + nudge + (kicks[index] ?? 0) * 0.6);
    socket.material.color.set(entry.color).multiplyScalar(0.3 + glow * 0.7);
  });

  const rate = payout();
  save.data.shards += save.data.drones * rate * dt;

  shards.set(Math.floor(save.data.shards));
  alignmentStat.set(locked ? 'LOCKED' : `${Math.round(aligned * 100)}%`);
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
