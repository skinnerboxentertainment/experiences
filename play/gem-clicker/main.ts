import * as THREE from 'three';
import {
  Detents,
  arcballDrag,
  createExperience,
  ease,
  formatNumber,
  viewToWorld,
  type BurstOptions,
  type PopupOptions,
} from '../../engine/index.js';
import { createApproachRing, createBeams, createForceField, createNebula, createShockwave, createVignette, createWarp, gemShader, type Look } from './look.js';
import { createForceView } from './forces.js';
import { TUNING } from './tuning.js';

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
/** A minor pentatonic, in semitones above A: every note the game plays comes from it. */
const SCALE = [0, 3, 5, 7, 10];
/**
 * The note `steps` places up the scale from `note` (semitones from A4), so melodies built
 * from any corner stay in key. A note between scale tones starts from the one below.
 */
function scaleUp(note: number, steps: number): number {
  const octave = Math.floor(note / 12);
  const within = note - octave * 12;
  let degree = 0;
  for (let i = 0; i < SCALE.length; i++) if ((SCALE[i] ?? 0) <= within) degree = i;
  const target = degree + steps;
  const wrap = Math.floor(target / SCALE.length);
  return (octave + wrap) * 12 + (SCALE[target - wrap * SCALE.length] ?? 0);
}
/** Places up the scale for each Perfect in a run: climbing in thirds to two octaves up. */
const LADDER = [0, 2, 4, 5, 7, 9, 10];
const semitones = (n: number): number => 2 ** (n / 12);
/** A4: corner notes and chimes are counted in semitones from here. */
const A4 = 440;
/**
 * How an Encore chain lifts the music (Tuning, Flow). `key` moves the whole piece up a
 * tone, then to the fourth and fifth; `octave` keeps the key and adds higher voices to
 * each strike; `relative` keeps the same notes but turns the harmony to C major, the
 * relative major, so it brightens without any note leaving the scale.
 */
type Lift = 'key' | 'octave' | 'relative' | 'off';
function lift(): Lift {
  return encore > 0 ? tune.get('encoreLift') : 'off';
}
/** Semitones each Encore in a chain moves the key, when Encores change key. */
const ENCORE_LIFT = [0, 2, 5, 7];
/** Semitones the whole piece is lifted by right now. */
function key(): number {
  return lift() === 'key' ? (ENCORE_LIFT[Math.min(encore, ENCORE_LIFT.length - 1)] ?? 0) : 0;
}
/** Semitones the hum's home note sits above A: C, a minor third up, once turned to the major. */
function humRoot(): number {
  return key() + (lift() === 'relative' ? 3 : 0);
}
/**
 * The chords the game answers with, in A minor; turned to the major they are built on C
 * from the same five notes (C, E, G with A and D), so nothing sounds out of key.
 */
const CHORDS = {
  lock: { minor: [0, 7, 12, 15], major: [3, 10, 15, 19] },
  overdrive: { minor: [0, 3, 7, 12, 15, 19, 24], major: [3, 7, 10, 15, 19, 22, 27] },
} as const;
function chord(name: keyof typeof CHORDS): readonly number[] {
  return CHORDS[name][lift() === 'relative' ? 'major' : 'minor'];
}
/** A pure, ringing bowl, for chimes and rewards. */
const PURE = { inharmonicity: 0, sustain: 1 };
/** A dull, clanging strike, for taps that barely register. */
const DULL = { inharmonicity: 1, sustain: 0 };
/** The cage's hum sits on A3, high enough for phone speakers to carry; its second voice
 * beats against it until the gem locks. */
const HUM_HZ = 220;
/** Fastest beating, in beats per second, with the gem far out of true: a wobble, not a buzz. */
const HUM_MAX_BEAT = 7;
/** Alignment at which the gem snaps and locks, and below which a lock breaks. */
const LOCK_AT = 0.95;
const UNLOCK_AT = 0.9;
/** Encores past this stop raising the Overdrive multiplier (x3 plus one per Encore). */
const ENCORE_MAX = 3;
/**
 * The beat, heard: a round thump with enough pitch for a phone speaker, and a short high
 * tick that marks the exact moment. The first beat of each bar is accented.
 */
const PULSE = [0.5, 0, 180, 0.002, 0.03, 0.1, 0, 1, -6];
const TICK = [0.18, 0, 2000, 0, 0.004, 0.02, 0, 1];

const COLD = new THREE.Color(0x0d0f1a);
const app = createExperience({ storageKey: 'gem-clicker', background: COLD.getHex() });
// Feel, flow and juice settings (see tuning.ts), live-adjustable from the gear.
const tune = app.tuning(TUNING);
// Bright enough to read the cold grey gem; dimmed as it heats (see the frame loop), when
// its own glow should carry it instead.
const sky = new THREE.HemisphereLight(0xbfd4ff, 0x1a1030, 1.4);
app.scene.add(sky);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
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
// Where play starts: well out of true (about 40% aligned), so it starts cold, grey and
// quiet; or, with Start out of true switched off, only a little out (about 78%).
const START_COLD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 1, 0.3).normalize(), 1.85);
const START_WARM = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), 0.7);
const startPose = (): THREE.Quaternion => (tune.get('coldStart') ? START_COLD : START_WARM);
crystal.quaternion.copy(startPose());
app.scene.add(crystal);
const gemHalo = halo(0xfff2d0);
app.scene.add(gemHalo);

// The containment: a fixed cage with a socket at each corner in its alignment's colour.
// The gem is aligned when every corner points at the socket of its own colour. Its edges
// are glowing beams that carry pulses of energy once the gem locks, and its faces are a
// faint force field that ripples where the player taps.
//
// The cage, its sockets and field all ride on `shield`, which stays put unless the
// experimental turnable shield is on: then a drag turns it, carrying the sockets toward
// the gem. Alignment is always the gem measured against the shield.
const CAGE = 2.1;
const shield = new THREE.Group();
app.scene.add(shield);
const edgeEnds = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(CAGE)).getAttribute('position');
const cageEdges = Array.from({ length: edgeEnds.count / 2 }, (_, i) => [
  new THREE.Vector3().fromBufferAttribute(edgeEnds, i * 2),
  new THREE.Vector3().fromBufferAttribute(edgeEnds, i * 2 + 1),
] as const);
const cageBeams = createBeams(cageEdges.map(() => 0x8090b0), 0.05, look);
const edgeFrom = new THREE.Vector3();
const edgeTo = new THREE.Vector3();
/** Beams are drawn in world space, so the cage's are re-aimed as the shield turns. */
function placeCage(): void {
  cageEdges.forEach(([from, to], i) => {
    cageBeams.setEnds(i, edgeFrom.copy(from).applyQuaternion(shield.quaternion), edgeTo.copy(to).applyQuaternion(shield.quaternion));
  });
}
placeCage();
app.scene.add(cageBeams.mesh);
const field = createForceField(CAGE, look);
shield.add(field.mesh);
const sockets = ALIGNMENTS.map((alignment) => {
  const socket = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 16, 12),
    new THREE.MeshBasicMaterial({ color: alignment.color }),
  );
  socket.position.copy(alignment.corner).multiplyScalar(CAGE);
  shield.add(socket);
  return socket;
});
const socketHalos = ALIGNMENTS.map((alignment, index) => {
  const sprite = halo(alignment.color);
  sprite.position.copy(sockets[index]?.position ?? alignment.corner);
  shield.add(sprite);
  return sprite;
});
/**
 * The shield's segments: the cage's eight faces as separate panels with gaps between,
 * shown only while the turnable shield is on, glowing while it is being turned.
 */
const shieldPanels = (() => {
  const faces = new THREE.OctahedronGeometry(CAGE * 1.04).getAttribute('position');
  const positions: number[] = [];
  const corner = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (let face = 0; face < faces.count; face += 3) {
    centre.set(0, 0, 0);
    for (let k = 0; k < 3; k++) centre.add(corner.fromBufferAttribute(faces, face + k));
    centre.divideScalar(3);
    for (let k = 0; k < 3; k++) {
      corner.fromBufferAttribute(faces, face + k).lerp(centre, 0.12);
      positions.push(corner.x, corner.y, corner.z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.MeshBasicMaterial({
    color: 0x7f9cff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const panels = new THREE.Mesh(geometry, material);
  panels.visible = false;
  shield.add(panels);
  return { mesh: panels, material };
})();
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
const nebula = createNebula(look);
app.scene.add(nebula);
const warp = createWarp(look);
app.scene.add(warp);
const vignette = createVignette();
app.scene.add(vignette.mesh);
/** Closes on the corner to tap, meeting it on the beat (Beat cues in Tuning). */
const approachRing = createApproachRing();
approachRing.mesh.visible = false;
app.scene.add(approachRing.mesh);
/**
 * A larger, unseen shape around the gem that taps are also tested against, so a tap that
 * just misses an edge or corner still counts. Kept out of the scene: it never draws.
 */
const tapZone = new THREE.Mesh(new THREE.SphereGeometry(GEM * 1.3, 16, 12));
tapZone.updateMatrixWorld();

// An expanding ring for perfect taps, locks and Overdrive.
const shockwave = createShockwave();
shockwave.mesh.visible = false;
app.scene.add(shockwave.mesh);
function ringOut(at: THREE.Vector3, color: number, size: number): void {
  if (!tune.get('rings')) return;
  shockwave.mesh.position.copy(at);
  shockwave.mesh.lookAt(app.camera.position);
  shockwave.mesh.scale.setScalar(size / 2);
  shockwave.color.value.set(color);
  shockwave.progress.value = 0;
  shockwave.mesh.visible = true;
  app.tweens.to(shockwave.progress, { value: 1 }, { duration: 0.45, ease: ease.cubicOut, onComplete: () => (shockwave.mesh.visible = false) });
}

/** Raise with every feature shipped; the title screen shows it beside the build time. */
const VERSION = 'v0.21';
const flow = app.flow({ title: 'Resonance', hint: 'Turn the gem until every corner meets its colour. Tap on the beat', score: false, version: VERSION });

// The cage hums. While the gem is out of true its two voices beat like a string being
// tuned, slowing as it nears alignment and falling still at the lock.
const hum = app.drone({ freq: HUM_HZ, beatHz: HUM_MAX_BEAT, volume: 0.3, cutoff: 700 });
/** The state play was last in, to tell a fresh start from a resume. */
let lastFlowState = flow.state;
/** The next beat the count-in announces, and how many announcements are left. */
let countBeat = 0;
let countLeft = 0;
flow.onChange(() => {
  if (!flow.playing) hum.set({ volume: tune.get('hum') ? 0.08 : 0, beatHz: 0 });
  // A fresh start counts in: 3, 2, 1, Go, one per beat, so the tempo is caught first.
  if (flow.playing && lastFlowState === 'title' && tune.get('countIn')) {
    const now = app.musicTime();
    countBeat = Math.ceil(app.beat.beatAt(now + 0.3));
    countLeft = 4;
  }
  lastFlowState = flow.state;
});

/** Where the camera starts, and returns to on a double-tap. */
const HOME_PITCH = 0.35;
const HOME_YAW = 0.6;
/**
 * The camera distance at which the cage and its sockets fit the screen's narrower side,
 * so the gem fills a phone held either way.
 */
function fitDistance(aspect = app.camera.aspect): number {
  const vertical = THREE.MathUtils.degToRad(app.camera.fov);
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect);
  const reach = (CAGE + 0.35) * 1.12;
  return THREE.MathUtils.clamp(reach / Math.sin(Math.min(vertical, horizontal) / 2), 6, 16);
}
let fitted = 0;

const controls = app.controls({
  move: 'none',
  look: 'drag',
  hint: 'Tap a corner to turn it toward the socket of its colour',
});
const rig = app.orbitRig({
  target: crystal.position,
  // The camera learns the screen's shape on the first frame; the window knows it now.
  distance: fitDistance(window.innerWidth / Math.max(1, window.innerHeight)),
  pitch: HOME_PITCH,
  yaw: HOME_YAW,
  minDistance: 6,
  maxDistance: 16,
  // Tumble right round the gem, over the top and underneath (Free camera in Tuning).
  free: tune.get('freeCamera'),
});
const save = app.save({
  /** 10 once shards are counted at ten per tap; older saves are scaled up on load. */
  economy: 0,
  shards: 0,
  picks: 0,
  drones: 0,
  locks: 0,
  overdrives: 0,
});

/**
 * Juice: every extra response goes through here, so each can be switched off on its own
 * (see tuning.ts) and the Juice amount scales them together. Reduced motion (an engine
 * option that follows the device) also calms the camera.
 */
const juice = {
  get amount(): number {
    return tune.get('juice');
  },
  shake(trauma: number): void {
    if (tune.get('shake')) app.shake.add(trauma * this.amount);
  },
  burst(at: THREE.Vector3, options: BurstOptions): void {
    const count = Math.round((options.count ?? 16) * this.amount);
    if (tune.get('particles') && count > 0) app.burst(at, { ...options, count });
  },
  popup(text: string, at: THREE.Vector3, options: PopupOptions): void {
    if (tune.get('popups')) app.popup(text, at, options);
  },
  vibrate(pattern: number | readonly number[]): void {
    if (tune.get('haptics')) app.vibrate(pattern);
  },
  squash(wide: number, tall: number, duration: number): void {
    if (!tune.get('squash')) return;
    const k = this.amount;
    // A new squash replaces one under way rather than fighting it.
    app.tweens.cancel(crystal.scale);
    crystal.scale.set(1 + (wide - 1) * k, 1 + (tall - 1) * k, 1 + (wide - 1) * k);
    app.tweens.to(crystal.scale, { x: 1, y: 1, z: 1 }, { duration, ease: ease.elasticOut });
  },
  /** A quick push of the camera toward the gem and back. */
  punch(depth: number): void {
    if (!tune.get('cameraPunch') || app.reducedMotion) return;
    // An offset on top of the player's zoom (see the frame loop), so a pinch during a
    // punch is kept and rapid punches cannot ratchet the camera inward.
    app.tweens.cancel(punch);
    punch.depth = depth * this.amount;
    app.tweens.to(punch, { depth: 0 }, { duration: 0.25, ease: ease.backOut });
  },
  /** Seconds to hold the gem still on a big hit, or 0. */
  hitStop(seconds: number): number {
    return tune.get('hitStop') ? seconds : 0;
  },
};
/** How far a camera punch currently pulls in, and how much of it the rig carries. */
const punch = { depth: 0, applied: 0 };

/**
 * Big moments are announced in a banner across the screen, above the scene, where they
 * read clearly whatever the gem is doing. Sized from the moment's importance.
 */
function announce(text: string, color: string, size: number): void {
  app.hud.banner(text, { color, size: size + 4, milliseconds: size >= 30 ? 1600 : 1200 });
}

/** Seconds on the audio clock at which a moment on the music clock will be heard. */
function heardAt(musicSeconds: number): number {
  return musicSeconds + (app.audio.now - app.musicTime());
}

/** Rings notes (semitones from A4) one after another on the audio clock, so they stay even. */
function chime(notes: readonly number[], gap: number, volume = 1, at = app.audio.now): void {
  const start = at;
  notes.forEach((note, index) => {
    const freq = A4 * semitones(key() + note);
    app.bell(freq, PURE, { volume: volume * 0.8, when: start + index * gap });
    if (lift() === 'octave') app.bell(freq * 2, PURE, { volume: volume * 0.35, when: start + index * gap });
  });
}

/**
 * The resonating gem: each corner is a ringing body tuned to its own note, so a tap
 * strikes something already sounding and successive taps build on one another, like
 * striking the same bowl again. Out of true the ring is short and dull; as the gem
 * aligns it lengthens and opens, so alignment can be heard. (Resonating gem, in Tuning.)
 */
const bodies = ALIGNMENTS.map((entry) => app.resonator({ freq: A4 * semitones(entry.note), decay: 0.06, volume: 0 }));
const bodyState = { decay: 0, volume: -1, key: 0 };
/** How the bell is weighed against the ringing body. */
function bellLevel(): number {
  return tune.get('gemRing') === 'body' ? 0.5 : 1;
}
function ringVolume(): number {
  const mode = tune.get('gemRing');
  return mode === 'off' ? 0 : (mode === 'body' ? 0.55 : 0.25) * tune.get('ringLevel');
}
/** Strikes the ringing body of one corner (by index), or of every corner. */
function strikeBody(index: number | 'all', strength: number, when?: number): void {
  if (tune.get('gemRing') === 'off') return;
  // All six together would be six times as loud: each takes a share.
  if (index === 'all') for (const body of bodies) body.strike(strength * 0.25, when);
  else bodies[index]?.strike(strength, when);
}
/** Glides the bodies' ring, pitch and level with play; only when something changed. */
function tuneBodies(aligned: number): void {
  const decay = overdrive > 0 ? 0.3 : THREE.MathUtils.lerp(0.06, 0.25, THREE.MathUtils.smoothstep(aligned, 0.5, 0.95));
  const volume = ringVolume();
  const k = key();
  if (Math.abs(decay - bodyState.decay) < 0.005 && volume === bodyState.volume && k === bodyState.key) return;
  const retune = k !== bodyState.key;
  Object.assign(bodyState, { decay, volume, key: k });
  bodies.forEach((body, index) => {
    const note = ALIGNMENTS[index]?.note ?? 0;
    body.set(retune ? { decay, volume, freq: A4 * semitones(k + note) } : { decay, volume });
  });
}

/** A short, flat, damped strike: the sound of something not quite working. */
function thud(note: number, volume: number): void {
  app.bell(A4 * semitones(key() + note - 0.5), DULL, { volume });
}

const shards = app.hud.stat('Shards');
const alignmentStat = app.hud.stat('Aligned');
const resonanceMeter = app.hud.meter('Resonance');
/** Frame times, for checking cost on a phone (Debug in Tuning; read once at load). */
const frameStat = tune.get('frameReadout') ? app.hud.stat('Frame ms') : null;
const frameTimes: number[] = [];
let lastFrameAt = 0;
let frameShownAt = 0;
function readFrames(): void {
  if (!frameStat) return;
  const nowMs = performance.now();
  if (lastFrameAt > 0) frameTimes.push(nowMs - lastFrameAt);
  lastFrameAt = nowMs;
  if (frameTimes.length > 120) frameTimes.shift();
  if (nowMs - frameShownAt < 500 || frameTimes.length < 10) return;
  frameShownAt = nowMs;
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const at = (share: number): number => Math.round(sorted[Math.floor(share * (sorted.length - 1))] ?? 0);
  // The typical frame and the slow one in twenty: 17 means 60 a second.
  frameStat.set(`${at(0.5)} / ${at(0.95)}`);
}
/** Each tap marked early or late (Beat cues in Tuning). */
const timingStrip = app.hud.timingStrip();
// Until play starts the frame loop sets nothing, so show the units from the outset.
alignmentStat.set('0%');
resonanceMeter.set(0);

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
      chime([0, 3, 7, 12], 0.06);
      juice.burst(crystal.position, { color: 0xffe066, count: 40, speed: 6 });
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
  detail: 'Snap the gem back into alignment, now and then',
  action: 'Reset',
  onPress() {
    if (time < realignAt) {
      thud(-12, 0.4);
      return;
    }
    realignAt = time + tune.get('realignCooldown');
    // Realigning is not catching: it ends an Encore chain rather than continuing it.
    if (encoreUntil > 0) {
      encoreUntil = 0;
      encore = 0;
    }
    crystal.quaternion.copy(shield.quaternion);
    spin.set(0, 0, 0);
    pending.set(0, 0, 0);
    app.sound('success');
    ringOut(crystal.position, 0xffffff, 5);
    announce('Realigned', '#ffffff', 24);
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
    crystal.quaternion.copy(startPose());
    shield.quaternion.identity();
    shieldTarget.identity();
    placeCage();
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
    dropAt = 0;
    realignAt = 0;
    freeze = 0;
    snap = 1;
    shieldMovedSinceTap = false;
    chime([12, 7, 3, 0], 0.07, 0.7);
    announce('Fresh start', '#ffffff', 26);
    shop.close();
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
/** Perfect taps in a row; each adds 2% to the pay of the next. */
let streak = 0;
let time = 0;
/** Encores in the current chain; each adds one to the Overdrive multiplier. */
let encore = 0;
/** Game time by which a flung gem must lock again for an Encore; 0 when not waiting. */
let encoreUntil = 0;
/** Music time at which Overdrive drops, while waiting for the bar; 0 when not waiting. */
let dropAt = 0;
/** The beat Overdrive drops on: the first of a bar. */
let dropBeat = 0;
/** 0 to 1: how far into the hushed beat before the drop the world has gone quiet and dark. */
let hush = 0;
/** The last beat a pulse was scheduled for. */
let pulsedBeat = -1;
/** 0 to 1; fills while locked, and at 1 sets off Overdrive. */
let resonance = 0;
/** Seconds of Overdrive left; 0 when not in Overdrive. */
let overdrive = 0;
let quarter = 0;
let intensity = 0;
/** Progress of the snap into true at a lock, 0 to 1; 1 when not snapping. */
let snap = 1;
const snapFrom = new THREE.Quaternion();
/** Seconds the snap at a lock takes. */
const SNAP_TIME = 0.14;

/** 1 when every corner points at its own socket, 0 when the gem is turned half a revolution. */
/** How well the gem lines up with the shield: 1 exactly, 0 turned half a turn away. */
function alignment(): number {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(crystal.quaternion.dot(shield.quaternion))));
  return 1 - angle / Math.PI;
}

function multiplier(): number {
  // Overdrive's rate is earned the moment Resonance fills; only its show waits for the bar.
  return overdrive > 0 || dropAt > 0 ? 3 + encore : locked ? 2 : 1;
}

function payout(): number {
  return alignment() ** tune.get('falloff') * multiplier();
}

/** Where a corner currently points, in world space. */
function pointing(entry: Alignment, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(entry.corner).applyQuaternion(crystal.quaternion);
}

/** Where a corner's socket currently is, as a direction in world space. */
function socketDirection(entry: Alignment, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(entry.corner).applyQuaternion(shield.quaternion);
}

function burstSockets(count: number, speed: number): void {
  ALIGNMENTS.forEach((entry, index) => {
    const socket = sockets[index];
    if (socket) juice.burst(socket.getWorldPosition(new THREE.Vector3()), { color: entry.color, count, speed, life: 0.6 });
    kicks[index] = 1;
  });
}

/** Music time of the next beat at least `ahead` seconds away. */
function nextBeatTime(ahead = 0.08): number {
  const now = app.musicTime();
  let beat = Math.ceil(app.beat.beatAt(now));
  while (app.beat.timeOfBeat(beat) - now < ahead) beat += 1;
  return app.beat.timeOfBeat(beat);
}

function lockIn(): void {
  locked = true;
  save.data.locks += 1;
  // The gem snaps home: it stops dead and clicks into true with a slight overshoot.
  spin.set(0, 0, 0);
  pending.set(0, 0, 0);
  freeze = 0;
  snapFrom.copy(crystal.quaternion);
  snap = 0;
  // The whole gem rings as it clicks home.
  strikeBody('all', 0.8);
  if (encoreUntil > 0) {
    // Caught the flung gem in time: the chain goes on, a step higher.
    encoreUntil = 0;
    encore = Math.min(ENCORE_MAX, encore + 1);
    resonance = 0.5;
    quarter = 2;
    // Each Encore starts the run one place higher up the scale.
    // Played in the new key: each Encore lifts the music (or, with that off, the run).
    // Played after the lift has moved: in the new key, the new voicing or around C. With
    // no lift, the run itself climbs a step for each Encore.
    const home = lift() === 'relative' ? 3 : 0;
    chime([0, 2, 4, 5, 7].map((step) => scaleUp(home, step + (lift() === 'off' ? encore : 0))), 0.045, 0.9);
    burstSockets(20, 4);
    ringOut(crystal.position, 0xffe066, 8);
    announce(`ENCORE x${3 + encore}`, '#ffe066', 34);
    juice.shake(0.6 + 0.1 * encore);
    juice.vibrate([20, 30, 20, 30, 40]);
    save.save();
    return;
  }
  chime(chord('lock'), 0.05, 0.8);
  // The answering chord lands on the next beat, so the lock sounds part of the music.
  app.sound('success', { when: heardAt(nextBeatTime()) });
  burstSockets(14, 2.5);
  ringOut(crystal.position, 0xffffff, 7);
  announce('LOCKED x2', '#ffffff', 30);
  juice.shake(0.55);
  juice.vibrate([15, 40, 25]);
  app.tip('lock', 'Locked! Tap on the pulse to charge Resonance. It drifts from now on');
  save.save();
}

function unlock(): void {
  locked = false;
  // The music sags: a low, flat, damped strike, a buzz, and the hum starts to beat again.
  thud(-12, 0.6);
  app.sound('error', { volume: 0.5 });
  announce('Lock lost', '#ff8a80', 24);
  app.tip('lost', 'Off-beat and hurried taps shake a lock loose. Keep to the pulse');
  juice.shake(0.25);
  juice.vibrate([40, 30, 40]);
}

/**
 * Resonance is full. Rather than burst at once, Overdrive waits for the first beat of the
 * next bar, so it lands as part of the music; the beat before it goes quiet and dark (the
 * hush), and the drop hits out of the silence. Its sounds are booked on the audio clock
 * now, so they arrive exactly on the beat however late the frame that shows it.
 */
function primeOverdrive(): void {
  if (!tune.get('overdriveOnBar')) {
    startOverdrive(true);
    return;
  }
  const now = app.musicTime();
  // The hushed beat must still be ahead of the thump already booked for the next beat.
  const firstFree = Math.ceil(app.beat.beatAt(now + 0.15 + (app.audio.now - now)));
  dropBeat = Math.ceil((firstFree + 1) / 4) * 4;
  dropAt = app.beat.timeOfBeat(dropBeat);
  overdriveSounds(heardAt(dropAt));
  announce('Resonance full', '#ffe066', 24);
  kicks.fill(1);
}

function overdriveSounds(at: number): void {
  chime(chord('overdrive'), 0.05, 1, at);
  strikeBody('all', 1, at);
  app.sound('powerup', { when: at });
}

function startOverdrive(withSound: boolean): void {
  // Overdrive's faster tempo starts exactly on the drop beat, not on the frame that saw it.
  if (dropAt > 0) app.beat.setBpm(tune.get('overdriveBpm'), dropAt);
  dropAt = 0;
  overdrive = tune.get('overdrive');
  save.data.overdrives += 1;
  save.save();
  if (withSound) overdriveSounds(app.audio.now);
  burstSockets(30, 5);
  juice.burst(crystal.position, { color: 0xffffff, count: 60, speed: 8, life: 0.8 });
  ringOut(crystal.position, 0xffe066, 10);
  announce(`OVERDRIVE x${3 + encore}`, '#ffe066', 38);
  app.tip('overdrive', `Overdrive! Every tap pays x${3 + encore} while the meter drains`);
  juice.shake(0.8);
  juice.vibrate([30, 40, 30, 40, 60]);
}

function endOverdrive(): void {
  overdrive = 0;
  resonance = 0;
  quarter = 0;
  chime([12, 7, 3, 0], 0.07, 0.6);
  if (!tune.get('encore')) return;
  // The gem is flung out of true. Catch it (lock it again) in time for an Encore.
  locked = false;
  spin.add(jolt.randomDirection().multiplyScalar(tune.get('fling')));
  encoreUntil = time + tune.get('encoreWindow');
  ringOut(crystal.position, 0xffffff, 6);
  announce('Catch it!', '#ffffff', 28);
  app.tip('catch', 'Catch it! Lock the gem again before the meter empties for an Encore');
  juice.shake(0.4);
}

/** The Encore window ran out: the chain is over. */
function missEncore(): void {
  encoreUntil = 0;
  // Say what was lost: a chain of Encores, or just the chance at one.
  announce(encore > 0 ? `Chain broken x${3 + encore}` : 'Missed it', '#ff8a80', 24);
  encore = 0;
  thud(-12, 0.5);
  app.sound('error', { volume: 0.5 });
  juice.vibrate([40, 30, 40]);
}

const toCamera = new THREE.Vector3();
const lever = new THREE.Vector3();
const torque = new THREE.Vector3();
const home = new THREE.Vector3();
const jolt = new THREE.Vector3();
const push = new THREE.Vector3();
const target = new THREE.Vector3();
const socketAt = new THREE.Vector3();
const forceView = createForceView(app.scene, crystal, glow);
const forceSwitches = () => ({
  arrows: tune.get('forceArrows'),
  spinAxis: tune.get('spinAxis'),
  dots: tune.get('tapDots'),
  scale: tune.get('arrowScale'),
});
const TIER_COLORS = { perfect: 0xffe066, good: 0xffffff, dull: 0x6b7080 } as const;

/**
 * The turnable shield (Experimental in Tuning). A one-finger drag that starts on the
 * shield takes hold of it and turns it like a ball under the finger: from the middle it
 * tilts, from the ring just inside its edge it rolls. A drag that starts off the shield
 * turns the camera as usual. The shield is heavy: the drag winds up a dial that moves it
 * in fixed clicks, and it swings after each click at a pace set by its heaviness. It
 * cannot be taken hold of during Overdrive.
 */
const shieldTarget = new THREE.Quaternion();
const shieldDetents = new Detents(0);
const viewTurn = new THREE.Quaternion();
const worldTurn = new THREE.Quaternion();
const shieldCentre = new THREE.Vector3();
const shieldEdge = new THREE.Vector3();
let shieldMovedSinceTap = false;
/** How brightly the shield's segments glow, rising as it is turned. */
let shieldGlow = 0;

/** The shield's outline on screen, in CSS pixels: where an arcball drag is measured. */
function shieldArea(): { x: number; y: number; radius: number } {
  const canvas = app.renderer.domElement.getBoundingClientRect();
  shieldCentre.copy(shield.position).project(app.camera);
  shieldEdge.setFromMatrixColumn(app.camera.matrixWorld, 0).multiplyScalar(CAGE).add(shield.position).project(app.camera);
  const x = canvas.left + ((shieldCentre.x + 1) / 2) * canvas.width;
  const y = canvas.top + ((1 - shieldCentre.y) / 2) * canvas.height;
  const radius = (Math.abs(shieldEdge.x - shieldCentre.x) / 2) * canvas.width;
  return { x, y, radius };
}

controls.onGrab({
  hits(start) {
    if (!tune.get('shield') || !flow.playing || overdrive > 0) return false;
    const area = shieldArea();
    return Math.hypot(start.x - area.x, start.y - area.y) <= area.radius;
  },
  move(drag) {
    shieldDetents.step = THREE.MathUtils.degToRad(tune.get('shieldDetent'));
    // The arcball is the shield less its roll ring: a drag on the ring, or once it has
    // slid off the ball, rolls the shield about the line of sight.
    const outline = shieldArea();
    const ball = { ...outline, radius: outline.radius * (1 - tune.get('shieldRollRing')) };
    arcballDrag(drag.x - drag.dx, drag.y - drag.dy, drag.x, drag.y, ball, viewTurn);
    const clicks = shieldDetents.add(viewToWorld(viewTurn, app.camera.quaternion, worldTurn));
    for (const click of clicks) shieldTarget.premultiply(click).normalize();
    shieldGlow = 1;
    if (clicks.length > 0) {
      shieldMovedSinceTap = true;
      // Smooth turning (no click size) is silent; each detent ticks.
      if (shieldDetents.step > 0) {
        app.sound('click', { pitch: 0.8 + alignment() * 0.6, volume: 0.6 });
        juice.vibrate(6);
      }
    }
  },
  end() {
    // Letting go forgets any part-click: the next grip starts fresh.
    shieldDetents.release();
  },
});

function updateShield(dt: number): void {
  const on = tune.get('shield');
  // Switched off, the shield swings home and the sockets return to where they started.
  if (!on) shieldTarget.identity();
  const pace = THREE.MathUtils.lerp(30, 3, tune.get('shieldWeight'));
  if (shield.quaternion.angleTo(shieldTarget) > 1e-4) {
    shield.quaternion.slerp(shieldTarget, 1 - Math.exp(-pace * dt));
    placeCage();
  }
  shieldGlow = Math.max(0, shieldGlow - dt * 1.5);
  shieldPanels.mesh.visible = on;
  shieldPanels.material.opacity = 0.05 + 0.12 * shieldGlow;
}

/** Feeds the force view and the tap numbers (Debug in Tuning) with what a tap did. */
function showForces(
  point: THREE.Vector3,
  corner: Alignment,
  tier: keyof typeof TIER_COLORS,
  timing: number,
  error: number,
  rushed: boolean,
): void {
  const switches = forceSwitches();
  if (switches.arrows || switches.dots) {
    forceView.tap(
      {
        point,
        push,
        jolt,
        corner: pointing(corner, new THREE.Vector3()).multiplyScalar(GEM),
        cornerColor: corner.color,
        tierColor: TIER_COLORS[tier],
        spinDown: tune.get('spinDown'),
      },
      switches,
    );
  }
  if (tune.get('tapReadout')) {
    const ms = Math.round(timing * 1000);
    const when = Math.abs(ms) <= 5 ? 'on beat' : ms < 0 ? `${-ms} ms early` : `${ms} ms late`;
    // Why a tap was not Perfect: off the beat, too fast (over the mash limit), or too far out of line.
    const label = tier === 'perfect' ? 'Perfect' : tier === 'dull' ? 'Dull' : rushed ? 'Good (too fast)' : 'Good';
    const below = point.clone().addScaledVector(app.camera.up, -0.6);
    app.popup(`${label} · ${when} · push ${push.length().toFixed(2)} · jolt ${jolt.length().toFixed(2)} · ${Math.round(THREE.MathUtils.radToDeg(error))}° off`, below, {
      color: '#9fe3ff',
      size: 12,
      life: 1.6,
    });
  }
}

/** Turns the camera back to where it started, as a double-tap off the gem asks. */
function recentre(): void {
  app.tweens.cancel(rig);
  // The short way round, as the free camera's angles can have wound on.
  const yaw = rig.yaw + THREE.MathUtils.euclideanModulo(HOME_YAW - rig.yaw + Math.PI, Math.PI * 2) - Math.PI;
  const pitch = rig.pitch + THREE.MathUtils.euclideanModulo(HOME_PITCH - rig.pitch + Math.PI, Math.PI * 2) - Math.PI;
  app.tweens.to(rig, { yaw, pitch, distance: fitDistance() }, { duration: 0.5, ease: ease.cubicOut });
  app.sound('blip', { volume: 0.4 });
}

/** The gem under a tap: its surface, or failing that the forgiving zone around it. */
function gemUnder(tap: { x: number; y: number }): { point: THREE.Vector3 } | null {
  const hit = app.pick(tap, [crystal]);
  if (hit) return hit;
  tapZone.position.copy(crystal.position);
  tapZone.updateMatrixWorld();
  const near = app.pick(tap, [tapZone]);
  if (!near) return null;
  // Pulled in to the gem, so the corner and turn are worked out as for a direct hit.
  return { point: near.point.sub(crystal.position).setLength(GEM * 0.8).add(crystal.position) };
}

controls.onTap((tap) => {
  const hit = gemUnder(tap);
  if (!hit) {
    if (tap.count === 2) recentre();
    return;
  }
  const corner = nearestAlignment(crystal.worldToLocal(hit.point.clone()));
  const index = ALIGNMENTS.indexOf(corner);
  field.ripple(hit.point);
  shieldMovedSinceTap = false;
  const aligned = alignment();
  // Perfect is earned: a calm tap that lands on the beat, as heard.
  heat += 1;
  // Judged from when the finger landed: the tap only arrives once it lifts, a frame or
  // more later. Held no longer than a tap can last, in case the clocks disagree.
  const age = THREE.MathUtils.clamp((performance.now() - tap.downTime) / 1000, 0, 0.35);
  const timing = app.beat.nearest(app.musicTime() - age).offset;
  const offBeat = Math.abs(timing);
  if (tune.get('timingStrip')) {
    timingStrip.setRange(app.beat.period / 2, tune.get('beatWindow'));
    timingStrip.mark(timing, offBeat <= tune.get('beatWindow') ? '#ffe066' : '#ffffff');
  }
  const onBeat = offBeat <= tune.get('beatWindow') && heat < tune.get('calmHeat');
  const tier = aligned < 0.5 ? 'dull' : onBeat ? 'perfect' : 'good';
  // A run of Perfects builds a bonus; an off-beat tap halves it, a dull one ends it.
  const lostStreak = streak;
  streak = tier === 'perfect' ? streak + 1 : tier === 'good' ? Math.floor(streak / 2) : 0;
  if (lostStreak >= 5 && streak < lostStreak) {
    // A broken run is said out loud, so the player learns what ended it.
    announce(tier === 'dull' ? 'Streak lost' : `Streak ${lostStreak} → ${streak}`, '#ff8a80', 18);
  }

  // Pay out at the alignment the gem had when it was tapped, then turn it.
  // Perfect pays double, an off-beat tap half: rhythm, not speed, is what earns.
  const bonus = (tier === 'perfect' ? tune.get('perfectPay') : tune.get('offBeatPay')) * (1 + 0.02 * Math.min(streak, 25));
  const gain = Math.max(1, Math.round(PAY * (1 + save.data.picks) * payout() * bonus));
  save.data.shards += gain;
  const shown = formatNumber(gain);

  const strength = tune.get('push');
  if (tune.get('tapStyle') === 'twist') {
    // Twist: the tapped corner turns toward its own socket, more gently as it nears it.
    pointing(corner, home);
    const goal = socketDirection(corner, target);
    const error = home.angleTo(goal);
    torque.crossVectors(home, goal);
    if (torque.lengthSq() < 1e-6) {
      // Already home: nothing to do. Pointing the opposite way: any axis across the corner
      // turns it home, so take the one across the line of sight, as a poke would.
      if (error < Math.PI / 2) torque.set(0, 0, 0);
      else torque.crossVectors(home, toCamera.copy(app.camera.position).sub(crystal.position)).normalize();
    }
    if (torque.lengthSq() < 1e-6) torque.set(0, 0, 0);
    // Scaled by spin-down, so a twist carries the same distance however sticky the gem.
    else torque.normalize().multiplyScalar(strength * (0.6 * error + 0.05) * tune.get('spinDown'));
  } else {
    // Poke: the tapped spot moves away from the viewer, like pushing it with a finger.
    lever.copy(hit.point).sub(crystal.position);
    toCamera.copy(app.camera.position).sub(hit.point).normalize();
    torque.crossVectors(lever, toCamera).multiplyScalar(-strength * 1.1);
  }
  // An off-beat tap also forces a random shift, growing with the tapping rate, so
  // mashing shakes a lock loose. Perfect taps land clean; Overdrive holds the gem still.
  push.copy(torque);
  if (overdrive <= 0 && tier !== 'perfect') {
    jolt.randomDirection().multiplyScalar(tune.get('jolt') * strength * (0.5 + heat) * 0.8);
  } else jolt.set(0, 0, 0);
  torque.add(jolt);
  showForces(hit.point, corner, tier, timing, pointing(corner, home).angleTo(socketDirection(corner, target)), offBeat <= tune.get('beatWindow') && !onBeat);
  // Perfect taps on a lock feed resonance.
  if (locked && overdrive <= 0 && tier === 'perfect') resonance = Math.min(1, resonance + tune.get('perfectFill'));

  // A run of Perfects climbs the notes of the chord.
  const climbed = scaleUp(corner.note, LADDER[Math.min(streak, LADDER.length - 1)] ?? 0);
  const step = climbed - corner.note;
  // Misaligned taps ring flat, always the same way, so "off" can be heard and learned.
  const sour = -(1 - aligned) * 0.7;
  const freq = A4 * semitones(key() + climbed + sour + (Math.random() - 0.5) * 0.08);
  const volume = (0.85 + Math.random() * 0.15) * bellLevel();
  // The bowl itself follows play: clangy and damped when cold, pure and ringing when hot.
  const tone = { inharmonicity: 1 - intensity, sustain: 0.2 + 0.8 * intensity };
  kicks[index] = 1;
  const color = `#${corner.color.toString(16).padStart(6, '0')}`;

  if (tier === 'dull') app.tip('dull', 'Grey means far out of line: tap the corner whose beam pulses brightest');
  if (tier === 'good' && ++offBeatTaps >= 3) {
    app.tip('beat', 'Tap in time with the pulse for a Perfect: it turns the gem cleanly and pays double');
  }
  if (tier === 'perfect') app.dismissTip('beat');

  // The corner's body rings: firmly for a Perfect, less for an off-beat tap, a little
  // even for a dull one, so every touch sounds like touching the same object.
  strikeBody(index, tier === 'perfect' ? 1 : tier === 'good' ? 0.7 : 0.45);

  if (tier === 'dull') {
    // Barely registers: a quiet, dull strike, grey text, a small wobble.
    app.bell(freq, DULL, { volume: 0.45 * bellLevel() });
    juice.popup(`+${shown}`, hit.point, { color: '#6b7080', size: 15 });
    juice.squash(0.92, 1.08, 0.2);
    spin.add(torque);
    return;
  }

  app.bell(freq, tone, { volume });
  // Encores voicing upward: an octave above, then a twelfth too, as the chain goes on.
  if (lift() === 'octave') {
    app.bell(freq * 2, PURE, { volume: volume * 0.45 });
    if (encore >= 2) app.bell(freq * 3, PURE, { volume: volume * 0.25 });
  }
  // The hotter the play, the more shimmer each tap carries: a pure octave above.
  if (intensity > 0.5 && tune.get('shimmer')) app.bell(freq * 2, PURE, { volume: (intensity - 0.5) * 0.9 });
  if (overdrive > 0) chime([scaleUp(climbed, 3), scaleUp(climbed, 5)], 0.045, 0.5);
  if (tier === 'perfect' && streak % 5 === 0) {
    if (tune.get('shimmer')) app.sound(SPARKLE, { pitch: semitones(step) });
    announce(`Streak ${streak} +${2 * Math.min(streak, 25)}%`, '#ffffff', 20);
  }
  if (tune.get('flash')) {
    app.tweens.cancel(material);
    material.emissive.set(corner.color);
    material.emissiveIntensity = (tier === 'perfect' ? 1.1 : 0.6) * Math.min(1, juice.amount);
    app.tweens.to(material, { emissiveIntensity: 0 }, { duration: 0.25, ease: ease.quadOut });
  }

  if (tier === 'good') {
    juice.burst(hit.point, { color: corner.color, count: 10, speed: 2.5, size: 0.1, life: 0.5, gravity: -1 });
    // Why it was not Perfect, in a word: off the beat either way, or tapping too fast.
    const why = offBeat <= tune.get('beatWindow') ? 'Too fast' : timing < 0 ? 'Early' : 'Late';
    juice.popup(`+${shown} ${why}`, hit.point, { color, size: 22 });
    juice.shake(0.12);
    juice.vibrate(10);
    juice.squash(1.18, 0.86, 0.35);
    spin.add(torque);
    return;
  }

  // Perfect: a held beat, a ring, a punch of the camera and the biggest numbers.
  if (tune.get('shimmer')) app.sound(SPARKLE, { pitch: semitones(corner.note + 12), volume: 0.5 });
  juice.burst(hit.point, { color: 0xffffff, count: 10, speed: 6, size: 0.08, life: 0.4 });
  juice.burst(hit.point, { color: corner.color, count: overdrive > 0 ? 36 : 24, speed: 3, size: 0.18, life: 0.6, gravity: -1 });
  ringOut(hit.point, corner.color, 2.4);
  juice.popup(`+${shown} Perfect`, hit.point, { color: '#ffe066', size: overdrive > 0 ? 38 : 32 });
  juice.shake(overdrive > 0 ? 0.4 : 0.35);
  juice.vibrate([15, 30, 25]);
  juice.squash(1.28, 0.8, 0.4);
  juice.punch(0.4);
  freeze = juice.hitStop(0.06);
  if (freeze > 0) pending.add(torque);
  else spin.add(torque);
});

/**
 * The approach ring: over each beat it closes from wide to tight on the corner that most
 * needs a tap, meeting it on the beat. With every corner home it closes on the whole gem.
 */
function updateApproach(worst: number, now: number): void {
  const on = tune.get('approachRing') && flow.playing;
  approachRing.mesh.visible = on;
  if (!on) return;
  // 1 just after a beat, falling to 0 as the next arrives.
  const left = 1 - app.beat.phase(now);
  const entry = ALIGNMENTS[worst];
  if (entry) {
    pointing(entry, approachRing.mesh.position).multiplyScalar(GEM);
    approachRing.setRadius(0.28 + 1.2 * left);
    approachRing.color.value.set(entry.color);
  } else {
    approachRing.mesh.position.copy(crystal.position);
    approachRing.setRadius(GEM * (1.05 + 1.1 * left));
    approachRing.color.value.set(overdrive > 0 || dropAt > 0 ? 0xffe066 : 0xffffff);
  }
  approachRing.mesh.quaternion.copy(app.camera.quaternion);
  // Fades in after each beat rather than popping, and is brightest as it closes.
  approachRing.opacity.value = THREE.MathUtils.smoothstep(1 - left, 0, 0.2) * (0.35 + 0.65 * (1 - left));
}

/** Off-beat taps so far, to know when to teach the beat. */
let offBeatTaps = 0;
/** Whether the timing strip is on screen, so it is shown or hidden only on a change. */
let stripShown = false;
/** True once the player has turned the camera themselves. */
let playerTurned = false;
const viewNow = new THREE.Vector3();
const viewHome = new THREE.Vector3();

/** Tips that wait on the state of play rather than one moment (each shows once ever). */
function teach(): void {
  // Turned far from the start view: say how to get back.
  viewNow.setFromSphericalCoords(1, Math.PI / 2 - rig.pitch, rig.yaw);
  viewHome.setFromSphericalCoords(1, Math.PI / 2 - HOME_PITCH, HOME_YAW);
  // Only once the player has turned it: Overdrive's slow orbit does not count.
  if (controls.look.x !== 0 || controls.look.y !== 0) playerTurned = true;
  if (playerTurned && viewNow.angleTo(viewHome) > 1.4) app.tip('recentre', 'Lost your view? Double-tap empty space to recentre');
  const cheapest = Math.min(...UPGRADES.map((upgrade) => cost(upgrade, save.data[upgrade.field])));
  if (save.data.shards >= cheapest) app.tip('upgrade', 'You can afford an upgrade: open Upgrades below');
  if (save.data.locks === 0 && time > 90) app.tip('realign', 'Stuck? Realign, in Upgrades, snaps the gem straight now and then');
}

/** Moves `current` toward `target`, faster on the way up than on the way down. */
function approach(current: number, target: number, up: number, down: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-(target > current ? up : down) * dt));
}

const axis = new THREE.Vector3();
const turn = new THREE.Quaternion();
const wander = new THREE.Vector3();
const tip = new THREE.Vector3();
const background = app.scene.background instanceof THREE.Color ? app.scene.background : new THREE.Color();
const WARM = new THREE.Color(0x1a1040);
/** Overdrive's sky: a deep, dark gold that lets the gem blaze. */
const GOLD = new THREE.Color(0x1c1405);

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
    const drift = save.data.locks > 0 && overdrive <= 0 ? tune.get('drift') * (locked ? 0.5 : 1) : 0;
    if (drift > 0) {
      wander.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(drift * 6 * dt);
      spin.add(wander);
    }
    // Gem motion speed (Debug) slows only the gem's turning, to watch a tap play out.
    const gemDt = dt * tune.get('gemSpeed');
    spin.multiplyScalar(Math.exp(-tune.get('spinDown') * gemDt));
    const speed = spin.length();
    if (speed > 1e-5) {
      axis.copy(spin).divideScalar(speed);
      turn.setFromAxisAngle(axis, speed * gemDt);
      crystal.quaternion.premultiply(turn).normalize();
    }
  }

  // Lock in near perfect alignment: a gentle magnet holds it, but taps can shake it loose.
  const aligned = alignment();
  // Unless the shield is allowed to, only a tap completes a lock: turning the shield
  // brings the sockets close, and the player's taps finish the job.
  const lockable = !shieldMovedSinceTap || tune.get('shieldLock');
  tuneBodies(aligned);
  if (!locked && lockable && aligned >= LOCK_AT && spin.length() < 0.8) lockIn();
  else if (locked && aligned < UNLOCK_AT) unlock();
  if (locked && snap < 1) {
    snap = Math.min(1, snap + dt / SNAP_TIME);
    crystal.quaternion.slerpQuaternions(snapFrom, shield.quaternion, ease.backOut(snap));
  } else if (locked) crystal.quaternion.slerp(shield.quaternion, 1 - Math.exp(-(overdrive > 0 ? 6 : tune.get('magnet')) * dt * tune.get('gemSpeed')));
  forceView.update(dt, spin, forceSwitches());

  // Resonance fills while locked and drains slowly when not; full sets off Overdrive.
  if (overdrive > 0) {
    overdrive -= dt;
    resonance = Math.max(0, overdrive / tune.get('overdrive'));
    if (overdrive <= 0) endOverdrive();
  } else {
    // Holding a lock fills it slowly; Perfect taps (above) fill it much faster.
    resonance = locked ? Math.min(1, resonance + dt / tune.get('holdFill')) : Math.max(0, resonance - 0.06 * dt);
    const reached = Math.floor(resonance * 4);
    if (reached > quarter && reached < 4) {
      // Each quarter of the meter rings one note higher.
      chime([7 + reached * 5], 0);
      if (tune.get('shimmer')) app.sound(SPARKLE, { pitch: semitones(reached * 2), volume: 0.4 });
      kicks.fill(0.6);
    }
    quarter = reached;
    if (dropAt > 0) {
      // Committed: full, and waiting for the bar, whatever happens to the lock meanwhile.
      resonance = 1;
      if (app.musicTime() >= dropAt) startOverdrive(false);
    } else if (resonance >= 1) primeOverdrive();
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
  const bpm = overdrive > 0 ? tune.get('overdriveBpm') : tune.get('bpm') + tune.get('bpmStep') * Math.min(3, quarter);
  const now = app.musicTime();
  if (bpm !== app.beat.bpm) app.beat.setBpm(bpm, now);
  // With the visual beat pulse off, things that pulse hold steady at a middle level.
  const beat = tune.get('beatPulse') ? Math.exp(-6 * app.beat.phase(now)) : 0.4;
  // A crisp flash on each beat, stronger on the first of every four, as the thump is.
  const accent = Math.floor(app.beat.beatAt(now)) % 4 === 0 ? 1 : 0.6;
  const flash = tune.get('beatFlash') ? Math.exp(-14 * app.beat.phase(now)) * accent : 0;
  if (countLeft > 0 && now >= app.beat.timeOfBeat(countBeat)) {
    const words = ['Go!', '1', '2', '3'];
    app.hud.banner(words[countLeft - 1] ?? '', { color: countLeft === 1 ? '#ffe066' : '#ffffff', size: 56, milliseconds: Math.round(app.beat.period * 900) });
    countLeft -= 1;
    countBeat += 1;
  }
  // Schedule each beat's thump a moment ahead on the audio clock, so it is heard exactly
  // on the beat: ahead by the output delay too, which on Bluetooth can be large.
  const nextBeat = Math.ceil(app.beat.beatAt(now));
  if (nextBeat !== pulsedBeat && app.beat.timeOfBeat(nextBeat) - now < 0.1 + (app.audio.now - now)) {
    pulsedBeat = nextBeat;
    const hushed = dropAt > 0 && tune.get('hushBeat') && nextBeat === dropBeat - 1;
    if (hushed && tune.get('beatThump') && tune.get('hushGuide')) {
      // One soft tick keeps the count through the silence, for players still learning it.
      app.sound(TICK, { volume: 0.3, when: heardAt(app.beat.timeOfBeat(nextBeat)) });
    }
    if (tune.get('beatThump') && !hushed) {
      const when = heardAt(app.beat.timeOfBeat(nextBeat));
      const accent = nextBeat % 4 === 0;
      app.sound(PULSE, { volume: (0.5 + 0.5 * intensity) * (accent ? 1.2 : 0.85), when });
      app.sound(TICK, { volume: accent ? 1 : 0.6, pitch: accent ? 1.5 : 1, when });
    }
  }
  look.uPulse.value = tune.get('beatPulse') ? beat * (locked ? 0.1 + 0.25 * resonance : 0.04) : 0;

  // The hush: through the beat before the drop, the hum and lights fall away.
  const hushing = dropAt > 0 && tune.get('hushBeat') && now >= app.beat.timeOfBeat(dropBeat - 1);
  hush = hushing ? Math.min(1, hush + dt * 12) : Math.max(0, hush - dt * 6);
  const quiet = 1 - hush;

  // The hum: beating with how far out of true the gem is, opening up with intensity.
  const outOfTrue = 1 - THREE.MathUtils.clamp((aligned - 0.4) / (LOCK_AT - 0.4), 0, 1);
  hum.set({
    freq: HUM_HZ * semitones(humRoot()),
    beatHz: locked || overdrive > 0 ? 0 : HUM_MAX_BEAT * outOfTrue ** 1.5,
    cutoff: 700 + 2000 * intensity ** 2,
    volume: tune.get('hum') ? (0.22 + 0.2 * intensity) * (1 - 0.92 * hush) : 0,
  });
  look.uTime.value = time;
  const od = look.uOverdrive.value;
  cageBeams.flow.value = THREE.MathUtils.smoothstep(intensity, 0.4, 0.9);
  for (let i = 0; i < edgeEnds.count / 2; i++) cageBeams.setStrength(i, (0.22 + 0.5 * intensity + 0.3 * od + 0.4 * flash) * (1 - 0.7 * hush));
  field.update(dt);
  const glowOn = tune.get('glow');
  gemHalo.visible = glowOn;
  for (const socketHalo of socketHalos) socketHalo.visible = glowOn;
  const backdropOn = tune.get('backdrop');
  nebula.visible = backdropOn;
  stars.visible = backdropOn;
  warp.visible = backdropOn && !app.reducedMotion && od > 0.01;
  // Capped, so the glow frames the gem rather than washing over it.
  gemHalo.material.opacity = Math.min(0.4, intensity * 0.3 + od * 0.15);
  vignette.mesh.visible = od > 0.01 || intensity > 0.5 || hush > 0;
  vignette.strength.value = 0.25 * THREE.MathUtils.smoothstep(intensity, 0.5, 0.9) + 0.4 * od + 0.6 * hush;
  sky.intensity = (1.4 - 0.8 * intensity) * (1 - 0.6 * hush);
  sun.intensity = (1.6 - 0.8 * intensity) * (1 - 0.6 * hush);
  gemHalo.scale.setScalar(4 + 3 * intensity + od * 2 + look.uPulse.value * 4);
  starMaterial.opacity = (0.12 + 0.6 * intensity) * quiet;
  starMaterial.size = 0.5 + od * 0.6;
  stars.rotation.y += dt * (0.01 + 0.6 * od);
  stars.rotation.x += dt * 0.15 * od;
  background.copy(COLD).lerp(WARM, intensity * 0.6).lerp(GOLD, od).multiplyScalar(1 - 0.75 * hush);
  if (tune.get('orbit') && !app.reducedMotion) rig.yaw += dt * 0.25 * od;
  // With the turnable shield on, a drag turns the shield, so the camera only zooms.
  // A drag that took hold of the shield never reaches the camera (see controls.onGrab).
  // Keep the gem framed when the phone turns: scale the player's zoom with the fit.
  const fit = fitDistance();
  // The first frame is the first time the screen's shape is known: frame it then.
  if (fitted === 0) rig.distance = fit;
  else if (Math.abs(fit - fitted) > 1e-3) rig.distance *= fit / fitted;
  fitted = fit;
  rig.free = tune.get('freeCamera');
  // The player's zoom works on the distance without any punch; the punch rides on top.
  rig.distance += punch.applied;
  rig.drive(controls);
  const resting = rig.distance;
  rig.distance = Math.max(4.5, resting - punch.depth);
  punch.applied = resting - rig.distance;
  updateShield(dt);

  // Tethers and sockets: the worst corner pulses, to say "tap this one".
  let worst = -1;
  let worstError = 0.08;
  ALIGNMENTS.forEach((entry, index) => {
    const error = pointing(entry, tip).angleTo(socketDirection(entry, socketAt)) / Math.PI;
    if (error > worstError) {
      worst = index;
      worstError = error;
    }
  });
  const pulse = beat;
  ALIGNMENTS.forEach((entry, index) => {
    const error = pointing(entry, tip).angleTo(socketDirection(entry, socketAt)) / Math.PI;
    const socket = sockets[index];
    const socketHalo = socketHalos[index];
    if (!socket || !socketHalo) return;
    tethers.setEnds(index, tip.multiplyScalar(GEM), socket.getWorldPosition(socketAt));
    const wrong = Math.min(1, error * 3);
    tethers.setStrength(index, index === worst ? 0.35 + 0.65 * pulse : 0.03 + 0.6 * wrong);

    kicks[index] = (kicks[index] ?? 0) * Math.exp(-10 * dt);
    const kick = kicks[index] ?? 0;
    const lit = (1 - wrong) ** 2;
    const nudge = index === worst ? 0.25 * pulse : 0;
    socket.scale.setScalar(0.7 + lit * 0.7 + nudge + kick * 0.6 + 0.15 * flash);
    socket.material.color.set(entry.color).multiplyScalar((0.3 + lit * 0.7) * (0.55 + 0.45 * intensity) * (1 + 0.7 * flash));
    socketHalo.material.opacity = Math.min(0.55, lit * (0.1 + 0.7 * intensity) + kick * 0.4);
    socketHalo.scale.setScalar(0.8 + lit * intensity * 1.3 + kick + od * 0.4);
  });

  updateApproach(worst, now);

  const rate = payout();
  save.data.shards += PAY * save.data.drones * rate * dt;

  shards.set(Math.floor(save.data.shards));
  alignmentStat.set(locked ? 'LOCKED' : `${Math.round(aligned * 100)}%`);
  // The meter: Resonance charging, Overdrive draining in gold, or the catch window running out.
  if (overdrive > 0) {
    resonanceMeter.set(overdrive / tune.get('overdrive'), `x${multiplier()} ${Math.ceil(overdrive)}s`);
    resonanceMeter.setColor('#ffd24d');
  } else if (dropAt > 0) {
    const beatsLeft = Math.max(0, Math.ceil(dropBeat - app.beat.beatAt(app.musicTime())));
    resonanceMeter.set(1, beatsLeft > 0 ? `x${multiplier()} in ${beatsLeft}` : 'Drop');
    resonanceMeter.setColor('#ffe066');
  } else if (encoreUntil > 0) {
    resonanceMeter.set((encoreUntil - time) / tune.get('encoreWindow'), `Catch ${Math.ceil(encoreUntil - time)}s`);
    resonanceMeter.setColor('#ff8a80');
  } else {
    resonanceMeter.set(resonance);
    resonanceMeter.setColor(locked ? '#c9a6ff' : '#7f6aa8');
  }
  teach();
  readFrames();
  const showStrip = tune.get('timingStrip') && flow.playing;
  if (showStrip !== stripShown) {
    timingStrip.setRange(app.beat.period / 2, tune.get('beatWindow'));
    timingStrip.setVisible((stripShown = showStrip));
  }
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
});

app.start();

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) Object.assign(window, {
    demo: { app, controls, rig, crystal, shield, shieldArea, save, shop, spin, tune, state: () => ({ resonance, overdrive, intensity, locked, streak, encore, encoreUntil, time, dropAt, dropBeat, hush, key: key() }) },
  });
