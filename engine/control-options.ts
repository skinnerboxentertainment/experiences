import { defineOptions, type Options } from '../kit/index.js';

/** The settings every experience offers behind its gear button. */
export const CONTROL_OPTIONS = defineOptions({
  sound: { type: 'toggle', label: 'Sound', default: true },
  volume: { type: 'range', label: 'Effects volume', default: 0.8, min: 0, max: 1, step: 0.1 },
  music: { type: 'range', label: 'Music volume', default: 0.6, min: 0, max: 1, step: 0.1 },
  soundDelay: {
    type: 'range',
    label: 'Sound delay (s)',
    default: 0,
    min: 0,
    max: 0.3,
    step: 0.02,
  },
  vibration: { type: 'toggle', label: 'Vibration', default: true },
  motion: {
    type: 'choice',
    label: 'Motion',
    default: 'auto',
    choices: [
      { value: 'auto', label: 'Follow device' },
      { value: 'full', label: 'Full' },
      { value: 'reduced', label: 'Reduced' },
    ],
  },
  lookSensitivity: {
    type: 'range',
    label: 'Look sensitivity',
    default: 1,
    min: 0.25,
    max: 3,
    step: 0.25,
  },
  invertY: { type: 'toggle', label: 'Invert look up/down', default: false },
  leftHanded: { type: 'toggle', label: 'Left-handed layout', default: false },
  deadZone: {
    type: 'range',
    label: 'Stick dead zone',
    default: 0.15,
    min: 0,
    max: 0.4,
    step: 0.05,
  },
  touchControls: {
    type: 'choice',
    label: 'On-screen controls',
    default: 'auto',
    choices: [
      { value: 'auto', label: 'Automatic' },
      { value: 'always', label: 'Always' },
      { value: 'never', label: 'Never' },
    ],
  },
});

export type ControlOptions = Options<typeof CONTROL_OPTIONS>;

/**
 * Whether to tone motion down: as the player chose, or with `auto`, as the device's
 * reduce-motion setting asks.
 */
export function motionReduced(setting: string, deviceAsks: boolean): boolean {
  return setting === 'reduced' || (setting === 'auto' && deviceAsks);
}
