import * as THREE from 'three';
import { createExperience, ease, formatNumber } from '../../engine/index.js';
import { createBeams, createForceField, createNebula, createShockwave, createWarp, gemShader, type Look } from './look.js';

/** Shards a perfectly aligned tap pays before upgrades, and what each pick and drone adds. */
const PAY = 10;

const UPGRADES = [
  { field: 'picks', title: 'Sharper pick', detail: `+${PAY} shards per tap`, baseCost: 100, growth: 1.5 },
  { field: 'drones', title: 'Mining drone', detail: `+${PAY} shards per second`, baseCost: 250, growth: 1.6 },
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
const SPARKLE = [0.35, 0, 2000, 0, 0, 0.12, 0];
/** Rising steps for a streak of quick, well-aligned taps: root, third, fifth, octave... */
const LADDER = [0, 3, 7, 12, 15, 19, 24];
const semitones = (n: number): number => 2 ** (n / 12);
/** A4: corner notes and chimes are counted in semitones from here. */
const A4 = 440;
/** A pure, ringing bowl, for chimes and rewards. */
const PURE = { inharmonicity: 0, sustain: 1 };
/** A dull, clanging strike, for taps that barely register. */
const DULL = { inharmonicity: 1, sustain: 0 };
/** The cage's hum sits on A2; its second voice beats against it until the gem locks. */
const HUM_HZ = 110;
/** Fastest beating, in beats per second, with the gem far out of true. */
const HUM_MAX_BEAT = 12;
/** The beat everything pulses to: slow while cold, a step faster each resonance quarter. */
const BPM = { base: 90, perQuarter: 8, overdrive: 120 };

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
  { field: 'fill', title: 'Resonance', detail: 'Seconds of holding a lock to fill the meter', choices: [['Fast', 6], ['Normal', 12], ['Slow', 20]] },
  { field: 'overdrive', title: 'Overdrive', detail: 'Seconds Overdrive lasts', choices: [['Short', 5], ['Normal', 8], ['Long', 12]] },
] as const;
type TuningField = (typeof TUNING)[number]['field'];

/** Alignment at which the gem snaps and locks, and below which a lock breaks. */
const LOCK_AT = 0.95;
const UNLOCK_AT = 0.9;
/** How near the beat, in seconds either side, a tap must land to count as Perfect. */
const PERFECT_WINDOW = 0.09;
/** Above this tapping heat a tap is mashing, and cannot be Perfect however it lands. */
const CALM_HEAT = 2.3;
/** Seconds to catch the gem after Overdrive flings it, for an Encore. */
const ENCORE_WINDOW = 7;
/** Encores past this stop raising the Overdrive multiplier (x3 plus one per Encore). */
const ENCORE_MAX = 3;
/** Seconds between uses of Realign, so it rescues a lost gem without replacing the skill. */
const REALIGN_COOLDOWN = 60;
/** A soft, low thump on every beat, so the rhythm can be heard as well as seen. */
const PULSE = [0.4, 0, 70, 0.002, 0.03, 0.12, 0, 1, -3];

const COLD = new THREE.Color(0x0d0f1a);
const app = createExperience({ storageKey: 'gem-clicker', background: COLD.getHex() });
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

/** A soft round glow, generated rather than downloaded, for halos and stars. */
function glowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(0, 1 - distance) ** 2);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const glow = glowTexture();
function halo(color: number): THREE.Sprite {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
}

// Everything that responds to how well the player is doing reads these. `intensity` runs
// from 0 (cold: misaligned) through locked and resonating to 1 (Overdrive).
const look: Look = {
  uIntensity: { value: 0 },
  uOverdrive: { value: 0 },
  uPulse: { value: 0 },
  uTime: { value: 0 },
};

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
// The gem's look follows intensity: see look.ts.
gemShader(material, look);
const crystal = new THREE.Mesh(geometry, material);
// Start a little out of line, so the first tap has something clear to fix.
// Turned well out of true (about 40% aligned), so play starts cold, grey and quiet.
const START = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 1, 0.3).normalize(), 1.85);
crystal.quaternion.copy(START);
app.scene.add(crystal);
const gemHalo = halo(0xfff2d0);
app.scene.add(gemHalo);

// The containment: a fixed cage with a socket at each corner in its alignment's colour.
// The gem is aligned when every corner points at the socket of its own colour. Its edges
// are glowing beams that carry pulses of energy once the gem locks, and its faces are a
// faint force field that ripples where the player taps.
const CAGE = 2.1;
const edgeEnds = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(CAGE)).getAttribute('position');
const cageBeams = createBeams(Array.from({ length: edgeEnds.count / 2 }, () => 0x8090b0), 0.05, look);
for (let i = 0; i < edgeEnds.count / 2; i++) {
  cageBeams.setEnds(
    i,
    new THREE.Vector3().fromBufferAttribute(edgeEnds, i * 2),
    new THREE.Vector3().fromBufferAttribute(edgeEnds, i * 2 + 1),
  );
}
app.scene.add(cageBeams.mesh);
const field = createForceField(CAGE, look);
app.scene.add(field.mesh);
const sockets = ALIGNMENTS.map((alignment) => {
  const socket = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 16, 12),
    new THREE.MeshBasicMaterial({ color: alignment.color }),
  );
  socket.position.copy(alignment.corner).multiplyScalar(CAGE);
  app.scene.add(socket);
  return socket;
});
const socketHalos = ALIGNMENTS.map((alignment, index) => {
  const sprite = halo(alignment.color);
  sprite.position.copy(sockets[index]?.position ?? alignment.corner);
  app.scene.add(sprite);
  return sprite;
});
/** A beam from each gem corner to its socket: bright while wrong, fading as it lines up. */
const tethers = createBeams(
  ALIGNMENTS.map((alignment) => alignment.color),
  0.07,
  look,
);
tethers.flow.value = 1;
app.scene.add(tethers.mesh);
/** Per-socket kick, 1 just after a tap on its corner, decaying to 0. */
const kicks = ALIGNMENTS.map(() => 0);

// A starfield that brightens with intensity and streams past in Overdrive.
const starPositions: number[] = [];
for (let i = 0; i < 500; i++) {
  scratch.randomDirection().multiplyScalar(25 + Math.random() * 20);
  starPositions.push(scratch.x, scratch.y, scratch.z);
}
const starGeometry = new THREE.BufferGeometry();
starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
const starMaterial = new THREE.PointsMaterial({
  map: glow,
  color: 0xbfd4ff,
  size: 0.5,
  transparent: true,
  opacity: 0.15,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const stars = new THREE.Points(starGeometry, starMaterial);
app.scene.add(stars);
app.scene.add(createNebula(look));
app.scene.add(createWarp(look));

// An expanding ring for perfect taps, locks and Overdrive.
const shockwave = createShockwave();
app.scene.add(shockwave.mesh);
function ringOut(at: THREE.Vector3, color: number, size: number): void {
  shockwave.mesh.position.copy(at);
  shockwave.mesh.lookAt(app.camera.position);
  shockwave.mesh.scale.setScalar(size / 2);
  shockwave.color.value.set(color);
  shockwave.progress.value = 0;
  app.tweens.to(shockwave.progress, { value: 1 }, { duration: 0.45, ease: ease.cubicOut });
}

/** Raise with every feature shipped; the title screen shows it beside the build time. */
const VERSION = 'v0.10';
const flow = app.flow({ title: 'Resonance', hint: 'Tap the glowing corner on the beat', score: false, version: VERSION });

// The cage hums. While the gem is out of true its two voices beat like a string being
// tuned, slowing as it nears alignment and falling still at the lock.
const hum = app.drone({ freq: HUM_HZ, beatHz: HUM_MAX_BEAT, volume: 0.3, cutoff: 300 });
flow.onChange(() => {
  if (!flow.playing) hum.set({ volume: 0.08, beatHz: 0 });
});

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
  /** 10 once shards are counted at ten per tap; older saves are scaled up on load. */
  economy: 0,
  shards: 0,
  picks: 0,
  drones: 0,
  locks: 0,
  overdrives: 0,
  tapStyle: 0,
  push: 1,
  jolt: 2,
  damping: 1,
  drift: 1,
  falloff: 1,
  fill: 1,
  overdrive: 1,
});

function tuning(field: TuningField): number {
  const setting = TUNING.find((entry) => entry.field === field);
  const choice = setting?.choices[save.data[field]] ?? setting?.choices[0];
  return choice?.[1] ?? 0;
}

/** Rings notes (semitones from A4) one after another on the audio clock, so they stay even. */
function chime(notes: readonly number[], gap: number, volume = 1): void {
  const start = app.audio.now;
  notes.forEach((note, index) => {
    app.bell(A4 * semitones(note), PURE, { volume: volume * 0.8, when: start + index * gap });
  });
}

/** A short, flat, damped strike: the sound of something not quite working. */
function thud(note: number, volume: number): void {
  app.bell(A4 * semitones(note - 0.5), DULL, { volume });
}

const shards = app.hud.stat('Shards');
const alignmentStat = app.hud.stat('Aligned');
const resonanceStat = app.hud.stat('Resonance');

const shop = app.hud.sheet('Upgrades');
const items = UPGRADES.map((upgrade) =>
  shop.item({
    title: upgrade.title,
    detail: upgrade.detail,
    action: '',
    onPress() {
      const price = cost(upgrade, save.data[upgrade.field]);
      if (save.data.shards < price) {
        // A soft, dull thud rather than a buzzer.
        thud(-12, 0.5);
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

// Saves from before shards were counted in tens: scale them up once.
if (save.data.economy < PAY) {
  save.data.shards *= PAY;
  save.data.economy = PAY;
  save.save();
}

/** Game time at which Realign can be used again. */
let realignAt = 0;
// Under the two upgrades, so both stay in view without scrolling on a small screen.
const realign = shop.item({
  title: 'Realign',
  detail: `Snap the gem back into alignment. Once a minute`,
  action: 'Reset',
  onPress() {
    if (time < realignAt) {
      thud(-12, 0.4);
      return;
    }
    realignAt = time + REALIGN_COOLDOWN;
    crystal.quaternion.identity();
    spin.set(0, 0, 0);
    pending.set(0, 0, 0);
    app.sound('success');
    ringOut(crystal.position, 0xffffff, 5);
    app.popup('Realigned', crystal.position, { color: '#ffffff', size: 24 });
  },
});
/** Until when (in game seconds) a second tap on Start over confirms it. */
let confirmUntil = 0;
const startOver = shop.item({
  title: 'Start over',
  detail: 'Wipe shards, upgrades and progress back to zero',
  action: 'Start over',
  onPress() {
    if (time > confirmUntil) {
      confirmUntil = time + 3;
      startOver.update({ action: 'Tap again' });
      app.sound('click');
      return;
    }
    confirmUntil = 0;
    startOver.update({ action: 'Start over' });
    Object.assign(save.data, { shards: 0, picks: 0, drones: 0, locks: 0, overdrives: 0 });
    save.save();
    crystal.quaternion.copy(START);
    spin.set(0, 0, 0);
    pending.set(0, 0, 0);
    locked = false;
    resonance = 0;
    overdrive = 0;
    quarter = 0;
    streak = 0;
    heat = 0;
    encore = 0;
    encoreUntil = 0;
    realignAt = 0;
    chime([12, 7, 3, 0], 0.07, 0.7);
    app.popup('Fresh start', crystal.position, { color: '#ffffff', size: 26 });
    shop.close();
  },
});
// The feel settings stay out of the bottom bar; the gear's options panel opens them.
const tuningSheet = app.settingsSheet('Tuning');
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

/** Angular velocity in world space, radians per second about its direction. */
const spin = new THREE.Vector3();
/** Torque held back during a hit-stop, applied when it ends. */
const pending = new THREE.Vector3();
let freeze = 0;
/** Recent tapping rate: +1 a tap, fading by about 1.5 a second. */
let heat = 0;
let locked = false;
/** Perfect taps in a row; each adds 2% to the pay of the next. */
let streak = 0;
let time = 0;
/** Encores in the current chain; each adds one to the Overdrive multiplier. */
let encore = 0;
/** Game time by which a flung gem must lock again for an Encore; 0 when not waiting. */
let encoreUntil = 0;
/** The last beat a pulse was scheduled for. */
let pulsedBeat = -1;
/** 0 to 1; fills while locked, and at 1 sets off Overdrive. */
let resonance = 0;
/** Seconds of Overdrive left; 0 when not in Overdrive. */
let overdrive = 0;
let quarter = 0;
let intensity = 0;

/** 1 when every corner points at its own socket, 0 when the gem is turned half a revolution. */
function alignment(): number {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(crystal.quaternion.w)));
  return 1 - angle / Math.PI;
}

function multiplier(): number {
  return overdrive > 0 ? 3 + encore : locked ? 2 : 1;
}

function payout(): number {
  return alignment() ** tuning('falloff') * multiplier();
}

/** Where a corner currently points, in world space. */
function pointing(entry: Alignment, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(entry.corner).applyQuaternion(crystal.quaternion);
}

function burstSockets(count: number, speed: number): void {
  ALIGNMENTS.forEach((entry, index) => {
    const socket = sockets[index];
    if (socket) app.burst(socket.position, { color: entry.color, count, speed, life: 0.6 });
    kicks[index] = 1;
  });
}

function lockIn(): void {
  locked = true;
  save.data.locks += 1;
  if (encoreUntil > 0) {
    // Caught the flung gem in time: the chain goes on, a step higher.
    encoreUntil = 0;
    encore = Math.min(ENCORE_MAX, encore + 1);
    resonance = 0.5;
    quarter = 2;
    const lift = encore * 2;
    chime([lift, lift + 7, lift + 12, lift + 16, lift + 19], 0.045, 0.9);
    burstSockets(20, 4);
    ringOut(crystal.position, 0xffe066, 8);
    app.popup(`ENCORE x${3 + encore}`, crystal.position, { color: '#ffe066', size: 34 });
    app.shake.add(0.3);
    app.vibrate([20, 30, 20, 30, 40]);
    save.save();
    return;
  }
  chime([0, 7, 12, 16], 0.05, 0.8);
  app.tweens.delay(0.2, () => {
    app.sound('success');
  });
  burstSockets(14, 2.5);
  ringOut(crystal.position, 0xffffff, 7);
  app.popup('LOCKED x2', crystal.position, { color: '#ffffff', size: 30 });
  app.shake.add(0.2);
  app.vibrate([15, 40, 25]);
  if (save.data.locks === 1) app.hud.toast('Locked! Hold it to build resonance. It drifts from now on');
  save.save();
}

function unlock(): void {
  locked = false;
  // The music sags: a low, flat, damped strike, and the hum starts to beat again.
  thud(-12, 0.6);
}

function startOverdrive(): void {
  overdrive = tuning('overdrive');
  save.data.overdrives += 1;
  save.save();
  chime([0, 4, 7, 12, 16, 19, 24], 0.05);
  app.sound('powerup');
  burstSockets(30, 5);
  app.burst(crystal.position, { color: 0xffffff, count: 60, speed: 8, life: 0.8 });
  ringOut(crystal.position, 0xffe066, 10);
  app.popup(`OVERDRIVE x${3 + encore}`, crystal.position, { color: '#ffe066', size: 38 });
  app.shake.add(0.45);
  app.vibrate([30, 40, 30, 40, 60]);
}

function endOverdrive(): void {
  overdrive = 0;
  resonance = 0;
  quarter = 0;
  chime([12, 7, 3, 0], 0.07, 0.6);
  // The gem is flung out of true. Catch it (lock it again) in time for an Encore.
  locked = false;
  spin.add(jolt.randomDirection().multiplyScalar(3));
  encoreUntil = time + ENCORE_WINDOW;
  ringOut(crystal.position, 0xffffff, 6);
  app.popup('Catch it!', crystal.position, { color: '#ffffff', size: 28 });
  app.shake.add(0.3);
}

/** The Encore window ran out: the chain is over. */
function missEncore(): void {
  encoreUntil = 0;
  encore = 0;
  thud(-12, 0.5);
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
  field.ripple(hit.point);
  const aligned = alignment();
  // Perfect is earned: a calm tap that lands on the beat, as heard.
  heat += 1;
  const offBeat = Math.abs(app.beat.nearest(app.musicTime()).offset);
  const onBeat = offBeat <= PERFECT_WINDOW && heat < CALM_HEAT;
  const tier = aligned < 0.5 ? 'dull' : onBeat ? 'perfect' : 'good';
  // A run of Perfects builds a bonus; an off-beat tap halves it, a dull one ends it.
  streak = tier === 'perfect' ? streak + 1 : tier === 'good' ? Math.floor(streak / 2) : 0;

  // Pay out at the alignment the gem had when it was tapped, then turn it.
  // Perfect pays double, an off-beat tap half: rhythm, not speed, is what earns.
  const bonus = (tier === 'perfect' ? 2 : 0.5) * (1 + 0.02 * Math.min(streak, 25));
  const gain = Math.max(1, Math.round(PAY * (1 + save.data.picks) * payout() * bonus));
  save.data.shards += gain;
  const shown = formatNumber(gain);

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
  // An off-beat tap also forces a random shift, growing with the tapping rate, so
  // mashing shakes a lock loose. Perfect taps land clean; Overdrive holds the gem still.
  if (overdrive <= 0 && tier !== 'perfect') {
    torque.add(jolt.randomDirection().multiplyScalar(tuning('jolt') * strength * (0.5 + heat) * 0.8));
  }
  // Perfect taps on a lock feed resonance.
  if (locked && overdrive <= 0 && tier === 'perfect') resonance = Math.min(1, resonance + 0.05);

  // A run of Perfects climbs the notes of the chord.
  const step = LADDER[Math.min(streak, LADDER.length - 1)] ?? 0;
  // Misaligned taps ring flat, always the same way, so "off" can be heard and learned.
  const sour = -(1 - aligned) * 0.7;
  const freq = A4 * semitones(corner.note + step + sour + (Math.random() - 0.5) * 0.08);
  const volume = 0.85 + Math.random() * 0.15;
  // The bowl itself follows play: clangy and damped when cold, pure and ringing when hot.
  const tone = { inharmonicity: 1 - intensity, sustain: 0.2 + 0.8 * intensity };
  kicks[index] = 1;
  const color = `#${corner.color.toString(16).padStart(6, '0')}`;

  if (tier === 'dull') {
    // Barely registers: a quiet, dull strike, grey text, a small wobble.
    app.bell(freq, DULL, { volume: 0.45 });
    app.popup(`+${shown}`, hit.point, { color: '#6b7080', size: 15 });
    squash(0.92, 1.08, 0.2);
    spin.add(torque);
    return;
  }

  app.bell(freq, tone, { volume });
  // The hotter the play, the more shimmer each tap carries: a pure octave above.
  if (intensity > 0.5) app.bell(freq * 2, PURE, { volume: (intensity - 0.5) * 0.9 });
  if (overdrive > 0) chime([corner.note + 7, corner.note + 12], 0.045, 0.5);
  if (streak > 0 && streak % 5 === 0) {
    app.sound(SPARKLE, { pitch: semitones(step) });
    app.popup(`Streak ${streak} +${2 * Math.min(streak, 25)}%`, crystal.position, { color: '#ffffff', size: 20 });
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
  app.burst(hit.point, { color: corner.color, count: overdrive > 0 ? 36 : 24, speed: 3, size: 0.18, life: 0.6, gravity: -1 });
  ringOut(hit.point, corner.color, 2.4);
  app.popup(`+${shown} Perfect`, hit.point, { color: '#ffe066', size: overdrive > 0 ? 38 : 32 });
  app.shake.add(overdrive > 0 ? 0.28 : 0.22);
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

/** Moves `current` toward `target`, faster on the way up than on the way down. */
function approach(current: number, target: number, up: number, down: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-(target > current ? up : down) * dt));
}

const axis = new THREE.Vector3();
const turn = new THREE.Quaternion();
const identity = new THREE.Quaternion();
const wander = new THREE.Vector3();
const tip = new THREE.Vector3();
const background = app.scene.background instanceof THREE.Color ? app.scene.background : new THREE.Color();
const WARM = new THREE.Color(0x1a1040);

app.onUpdate((dt) => {
  time += dt;
  if (confirmUntil > 0 && time > confirmUntil) {
    confirmUntil = 0;
    startOver.update({ action: 'Start over' });
  }
  heat *= Math.exp(-1.5 * dt);
  if (encoreUntil > 0 && time > encoreUntil) missEncore();

  if (freeze > 0) {
    freeze -= dt;
    if (freeze <= 0) {
      spin.add(pending);
      pending.set(0, 0, 0);
    }
  } else {
    // Drift starts once the gem has first locked; a lock holds it steadier; Overdrive stills it.
    const drift = save.data.locks > 0 && overdrive <= 0 ? tuning('drift') * (locked ? 0.5 : 1) : 0;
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
  if (locked) crystal.quaternion.slerp(identity, 1 - Math.exp(-(overdrive > 0 ? 6 : 1.2) * dt));

  // Resonance fills while locked and drains slowly when not; full sets off Overdrive.
  if (overdrive > 0) {
    overdrive -= dt;
    resonance = Math.max(0, overdrive / tuning('overdrive'));
    if (overdrive <= 0) endOverdrive();
  } else {
    // Holding a lock fills it slowly; Perfect taps (above) fill it much faster.
    resonance = locked ? Math.min(1, resonance + dt / (2 * tuning('fill'))) : Math.max(0, resonance - 0.06 * dt);
    const reached = Math.floor(resonance * 4);
    if (reached > quarter && reached < 4) {
      // Each quarter of the meter rings one note higher.
      chime([7 + reached * 5], 0);
      app.sound(SPARKLE, { pitch: semitones(reached * 2), volume: 0.4 });
      kicks.fill(0.6);
    }
    quarter = reached;
    if (resonance >= 1) startOverdrive();
  }

  // Intensity: the single measure of how well it is going, which the whole world follows.
  const warm = THREE.MathUtils.smoothstep(aligned, 0.5, 0.95);
  const target =
    overdrive > 0 ? 1 : locked ? 0.5 + 0.4 * resonance + 0.1 * Math.min(1, streak / 10) : 0.45 * warm;
  intensity = approach(intensity, target, 3, 1.2, dt);
  look.uIntensity.value = intensity;
  look.uOverdrive.value = approach(look.uOverdrive.value, overdrive > 0 ? 1 : 0, 4, 1.5, dt);
  // The beat: a little faster each resonance quarter and fastest in Overdrive. Everything
  // that pulses follows it, so the eye learns the rhythm the music keeps.
  const bpm = overdrive > 0 ? BPM.overdrive : BPM.base + BPM.perQuarter * Math.min(3, quarter);
  const now = app.musicTime();
  if (bpm !== app.beat.bpm) app.beat.setBpm(bpm, now);
  const beat = Math.exp(-6 * app.beat.phase(now));
  // Schedule each beat's thump a moment ahead on the audio clock, so it lands exactly.
  const nextBeat = Math.ceil(app.beat.beatAt(now));
  if (nextBeat !== pulsedBeat && app.beat.timeOfBeat(nextBeat) - now < 0.1) {
    pulsedBeat = nextBeat;
    app.sound(PULSE, { volume: 0.5 + 0.5 * intensity, when: app.beat.timeOfBeat(nextBeat) });
  }
  look.uPulse.value = beat * (locked ? 0.1 + 0.25 * resonance : 0.04);

  // The hum: beating with how far out of true the gem is, opening up with intensity.
  const outOfTrue = 1 - THREE.MathUtils.clamp((aligned - 0.4) / (LOCK_AT - 0.4), 0, 1);
  hum.set({
    beatHz: locked || overdrive > 0 ? 0 : HUM_MAX_BEAT * outOfTrue ** 1.5,
    cutoff: 250 + 2200 * intensity ** 2,
    volume: 0.22 + 0.2 * intensity,
  });
  look.uTime.value = time;
  const od = look.uOverdrive.value;
  cageBeams.flow.value = THREE.MathUtils.smoothstep(intensity, 0.4, 0.9);
  for (let i = 0; i < edgeEnds.count / 2; i++) cageBeams.setStrength(i, 0.22 + 0.5 * intensity + 0.3 * od);
  field.update(dt);
  gemHalo.material.opacity = intensity * 0.35 + od * 0.35;
  gemHalo.scale.setScalar(4 + 3 * intensity + od * 2 + look.uPulse.value * 4);
  starMaterial.opacity = 0.12 + 0.6 * intensity;
  starMaterial.size = 0.5 + od * 0.6;
  stars.rotation.y += dt * (0.01 + 0.6 * od);
  stars.rotation.x += dt * 0.15 * od;
  background.copy(COLD).lerp(WARM, intensity * 0.6 + od * 0.4);
  rig.yaw += dt * 0.25 * od;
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
  const pulse = beat;
  ALIGNMENTS.forEach((entry, index) => {
    const error = pointing(entry, tip).angleTo(entry.corner) / Math.PI;
    const socket = sockets[index];
    const socketHalo = socketHalos[index];
    if (!socket || !socketHalo) return;
    tethers.setEnds(index, tip.multiplyScalar(GEM), socket.position);
    const wrong = Math.min(1, error * 3);
    tethers.setStrength(index, index === worst ? 0.35 + 0.65 * pulse : 0.03 + 0.6 * wrong);

    kicks[index] = (kicks[index] ?? 0) * Math.exp(-10 * dt);
    const kick = kicks[index] ?? 0;
    const lit = (1 - wrong) ** 2;
    const nudge = index === worst ? 0.25 * pulse : 0;
    socket.scale.setScalar(0.7 + lit * 0.7 + nudge + kick * 0.6);
    socket.material.color.set(entry.color).multiplyScalar((0.3 + lit * 0.7) * (0.55 + 0.45 * intensity));
    socketHalo.material.opacity = Math.min(0.75, lit * (0.1 + 0.7 * intensity) + kick * 0.4);
    socketHalo.scale.setScalar(0.8 + lit * intensity * 1.3 + kick + od * 0.4);
  });

  const rate = payout();
  save.data.shards += PAY * save.data.drones * rate * dt;

  shards.set(Math.floor(save.data.shards));
  alignmentStat.set(locked ? 'LOCKED' : `${Math.round(aligned * 100)}%`);
  resonanceStat.set(
    overdrive > 0
      ? `x${multiplier()} ${Math.ceil(overdrive)}s`
      : encoreUntil > 0
        ? `Catch ${Math.ceil(encoreUntil - time)}s`
        : `${Math.floor(resonance * 100)}%`,
  );
  realign.update({ action: time < realignAt ? `${Math.ceil(realignAt - time)}s` : 'Reset' });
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
if (import.meta.env.DEV) Object.assign(window, {
    demo: { app, controls, rig, crystal, save, shop, spin, state: () => ({ resonance, overdrive, intensity, locked, streak, encore, encoreUntil, time }) },
  });
