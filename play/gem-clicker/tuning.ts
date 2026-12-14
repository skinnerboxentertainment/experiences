import { defineOptions } from '../../engine/index.js';

/**
 * Every feel, flow and juice setting of Resonance, in one place. The game reads these
 * instead of fixed numbers; the gear's Tuning panel changes them live, and
 * `?tune=key=value,...` in the address overrides them (for example
 * `?tune=shake=off,beatWindow=0.12`, or `?tune=reset`).
 *
 * - Feel: how the gem answers a touch.
 * - Flow: the rules and pacing of a session.
 * - Juice: the extra response layered on top. Each effect can be switched off on its
 *   own, and `juice` scales them all together.
 * - Beat cues: ways to see the beat coming, for landing taps on it.
 * - Experimental: mechanics still being tried in hand, off by default.
 * - Debug: views that show what the game is doing, for tuning by sight. Off by default.
 */
export const TUNING = defineOptions({
  // Feel
  tapStyle: {
    type: 'choice',
    label: 'Tap style',
    group: 'Feel',
    default: 'twist',
    choices: [
      { value: 'twist', label: 'Twist to socket' },
      { value: 'poke', label: 'Poke away' },
    ],
  },
  push: { type: 'range', label: 'Push strength', group: 'Feel', default: 1, min: 0.25, max: 2.5, step: 0.25 },
  jolt: { type: 'range', label: 'Off-beat jolt', group: 'Feel', default: 0.3, min: 0, max: 0.6, step: 0.05 },
  spinDown: { type: 'range', label: 'Spin-down', group: 'Feel', default: 1.2, min: 0.2, max: 4, step: 0.1 },
  magnet: { type: 'range', label: 'Lock magnet', group: 'Feel', default: 1.2, min: 0.2, max: 6, step: 0.2 },
  beatWindow: { type: 'range', label: 'Beat window (s)', group: 'Feel', default: 0.09, min: 0.04, max: 0.16, step: 0.01 },
  calmHeat: { type: 'range', label: 'Mash limit', group: 'Feel', default: 2.3, min: 1.5, max: 4, step: 0.1 },
  freeCamera: { type: 'toggle', label: 'Free camera (no tilt limit)', group: 'Feel', default: true },

  // Flow
  coldStart: { type: 'toggle', label: 'Start out of true', group: 'Flow', default: true },
  drift: { type: 'range', label: 'Drift', group: 'Flow', default: 0.12, min: 0, max: 0.5, step: 0.02 },
  falloff: { type: 'range', label: 'Misalignment falloff', group: 'Flow', default: 2, min: 0.5, max: 4, step: 0.5 },
  perfectPay: { type: 'range', label: 'Perfect pay x', group: 'Flow', default: 2, min: 1, max: 4, step: 0.25 },
  offBeatPay: { type: 'range', label: 'Off-beat pay x', group: 'Flow', default: 0.5, min: 0.1, max: 1, step: 0.1 },
  holdFill: { type: 'range', label: 'Lock fill time (s)', group: 'Flow', default: 24, min: 6, max: 60, step: 2 },
  perfectFill: { type: 'range', label: 'Resonance per Perfect', group: 'Flow', default: 0.05, min: 0, max: 0.15, step: 0.01 },
  overdrive: { type: 'range', label: 'Overdrive time (s)', group: 'Flow', default: 8, min: 3, max: 15, step: 1 },
  encore: { type: 'toggle', label: 'Fling and Encore', group: 'Flow', default: true },
  encoreWindow: { type: 'range', label: 'Encore catch time (s)', group: 'Flow', default: 7, min: 3, max: 12, step: 1 },
  fling: { type: 'range', label: 'Fling strength', group: 'Flow', default: 3, min: 0, max: 6, step: 0.5 },
  overdriveOnBar: { type: 'toggle', label: 'Overdrive waits for the bar', group: 'Flow', default: true },
  hushBeat: { type: 'toggle', label: 'Hush beat before Overdrive', group: 'Flow', default: true },
  hushGuide: { type: 'toggle', label: 'Soft guide tick in the hush', group: 'Flow', default: true },
  encoreLift: {
    type: 'choice',
    label: 'How Encores lift the music',
    group: 'Flow',
    default: 'key',
    choices: [
      { value: 'key', label: 'Change key (up a tone, fourth, fifth)' },
      { value: 'octave', label: 'Add higher voices' },
      { value: 'relative', label: 'Turn to the major (C)' },
      { value: 'off', label: 'No lift' },
    ],
  },
  realignCooldown: { type: 'range', label: 'Realign cooldown (s)', group: 'Flow', default: 60, min: 0, max: 120, step: 10 },
  bpm: { type: 'range', label: 'Tempo (bpm)', group: 'Flow', default: 90, min: 60, max: 140, step: 2 },
  bpmStep: { type: 'range', label: 'Tempo rise per quarter', group: 'Flow', default: 8, min: 0, max: 16, step: 2 },
  overdriveBpm: { type: 'range', label: 'Overdrive tempo', group: 'Flow', default: 120, min: 80, max: 160, step: 2 },

  // Juice
  juice: { type: 'range', label: 'Juice amount', group: 'Juice', default: 1, min: 0, max: 1.5, step: 0.1 },
  shake: { type: 'toggle', label: 'Screen shake', group: 'Juice', default: true },
  hitStop: { type: 'toggle', label: 'Hit-stop on Perfect', group: 'Juice', default: true },
  cameraPunch: { type: 'toggle', label: 'Camera punch', group: 'Juice', default: true },
  squash: { type: 'toggle', label: 'Squash and stretch', group: 'Juice', default: true },
  particles: { type: 'toggle', label: 'Particles', group: 'Juice', default: true },
  popups: { type: 'toggle', label: 'Number popups', group: 'Juice', default: true },
  rings: { type: 'toggle', label: 'Shockwave rings', group: 'Juice', default: true },
  flash: { type: 'toggle', label: 'Facet flash', group: 'Juice', default: true },
  glow: { type: 'toggle', label: 'Halos', group: 'Juice', default: true },
  beatPulse: { type: 'toggle', label: 'Visual beat pulse', group: 'Juice', default: true },
  backdrop: { type: 'toggle', label: 'Nebula, stars and warp', group: 'Juice', default: true },
  orbit: { type: 'toggle', label: 'Overdrive camera orbit', group: 'Juice', default: true },
  hum: { type: 'toggle', label: 'Tuning hum', group: 'Juice', default: true },
  beatThump: { type: 'toggle', label: 'Beat thump', group: 'Juice', default: true },
  gemRing: {
    type: 'choice',
    label: 'Resonating gem',
    group: 'Juice',
    default: 'tail',
    choices: [
      { value: 'tail', label: 'Bell with a ringing tail' },
      { value: 'body', label: 'Ringing body, softer bell' },
      { value: 'off', label: 'Off (bell only)' },
    ],
  },
  ringLevel: { type: 'range', label: 'Resonating gem volume', group: 'Juice', default: 1, min: 0, max: 2, step: 0.1 },
  shimmer: { type: 'toggle', label: 'Shimmer and sparkle sounds', group: 'Juice', default: true },
  haptics: { type: 'toggle', label: 'Haptics', group: 'Juice', default: true },

  // Beat cues: ways to see the beat coming, each switched on its own.
  approachRing: { type: 'toggle', label: 'Approach ring (closes on the beat)', group: 'Beat cues', default: true },
  beatFlash: { type: 'toggle', label: 'Beat flash on cage and sockets', group: 'Beat cues', default: true },
  countIn: { type: 'toggle', label: 'Count-in at start', group: 'Beat cues', default: true },
  timingStrip: { type: 'toggle', label: 'Timing strip (early / late)', group: 'Beat cues', default: false },

  // Experimental
  shield: { type: 'toggle', label: 'Turnable shield (drag)', group: 'Experimental', default: false },
  shieldDetent: { type: 'range', label: 'Shield click (degrees, 0 smooth)', group: 'Experimental', default: 15, min: 0, max: 45, step: 5 },
  shieldWeight: { type: 'range', label: 'Shield heaviness', group: 'Experimental', default: 0.5, min: 0, max: 1, step: 0.1 },
  shieldRollRing: { type: 'range', label: 'Shield roll ring (share of radius)', group: 'Experimental', default: 0.2, min: 0, max: 0.5, step: 0.05 },
  shieldLock: { type: 'toggle', label: 'Shield alone can lock', group: 'Experimental', default: false },

  // Debug
  frameReadout: { type: 'toggle', label: 'Frame time readout (on reload)', group: 'Debug', default: false },
  forceArrows: { type: 'toggle', label: 'Tap force arrows', group: 'Debug', default: false },
  spinAxis: { type: 'toggle', label: 'Spin axis', group: 'Debug', default: false },
  tapDots: { type: 'toggle', label: 'Tap marks on the gem', group: 'Debug', default: false },
  tapReadout: { type: 'toggle', label: 'Tap numbers', group: 'Debug', default: false },
  arrowScale: { type: 'range', label: 'Arrow length x', group: 'Debug', default: 2, min: 0.25, max: 3, step: 0.25 },
  gemSpeed: { type: 'range', label: 'Gem motion speed', group: 'Debug', default: 1, min: 0.1, max: 1, step: 0.1 },
});
