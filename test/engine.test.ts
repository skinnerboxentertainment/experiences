import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  MAX_BUTTONS,
  OrbitRig,
  TopDownRig,
  buttonLayout,
  createSave,
  formatNumber,
} from '../engine/index.js';
import type { StorageLike } from '../kit/index.js';
import { VIEW } from './helpers.js';

describe('formatNumber', () => {
  it('shows small whole numbers as they are and small fractions to one place', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(950)).toBe('950');
    expect(formatNumber(12.34)).toBe('12.3');
    expect(formatNumber(-7)).toBe('-7');
  });

  it('uses three significant digits with a suffix from one thousand', () => {
    expect(formatNumber(1000)).toBe('1.00K');
    expect(formatNumber(1234)).toBe('1.23K');
    expect(formatNumber(12_345)).toBe('12.3K');
    expect(formatNumber(123_456)).toBe('123K');
    expect(formatNumber(4_560_000)).toBe('4.56M');
    expect(formatNumber(7.8e9)).toBe('7.80B');
    expect(formatNumber(2.5e12)).toBe('2.50T');
  });

  it('rounds toward zero so it never overstates', () => {
    expect(formatNumber(1999)).toBe('1.99K');
    expect(formatNumber(999_999)).toBe('999K');
  });

  it('switches to exponent form past trillions', () => {
    expect(formatNumber(1e15)).toBe('1.00e15');
    expect(formatNumber(3.456e20)).toBe('3.46e20');
  });

  it('passes through values that are not finite', () => {
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe('Infinity');
    expect(formatNumber(Number.NaN)).toBe('NaN');
  });
});

describe('buttonLayout', () => {
  it('places buttons inside the view on the requested side, primary lowest and outermost', () => {
    const right = buttonLayout(MAX_BUTTONS, VIEW, 'right');
    expect(right).toHaveLength(MAX_BUTTONS);
    for (const area of right) {
      expect(area.x - area.radius).toBeGreaterThan(VIEW.width / 2);
      expect(area.x + area.radius).toBeLessThanOrEqual(VIEW.width);
      expect(area.y + area.radius).toBeLessThanOrEqual(VIEW.height);
    }
    expect(right[0]).toEqual({ x: 710, y: 490, radius: 52 });
  });

  it('mirrors for the left side', () => {
    const right = buttonLayout(3, VIEW, 'right');
    const left = buttonLayout(3, VIEW, 'left');
    expect(left.map((area) => area.x)).toEqual(right.map((area) => VIEW.width - area.x));
    expect(left.map((area) => area.y)).toEqual(right.map((area) => area.y));
  });

  it('never overlaps two hit areas', () => {
    const areas = buttonLayout(MAX_BUTTONS, VIEW, 'right');
    for (const [i, a] of areas.entries()) {
      for (const b of areas.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.radius + b.radius);
      }
    }
  });

  it('refuses more buttons than it has slots', () => {
    expect(() => buttonLayout(MAX_BUTTONS + 1, VIEW, 'right')).toThrow(RangeError);
  });
});

describe('OrbitRig', () => {
  function rig(target = new THREE.Vector3(1, 2, 3)) {
    const camera = new THREE.PerspectiveCamera();
    return { camera, target, rig: new OrbitRig(camera, { target, distance: 10 }) };
  }

  it('holds the camera at its distance from the target, looking at it', () => {
    const { camera, target, rig: orbit } = rig();
    orbit.update();
    expect(camera.position.distanceTo(target)).toBeCloseTo(10);
    const facing = camera.getWorldDirection(new THREE.Vector3());
    const toTarget = target.clone().sub(camera.position).normalize();
    expect(facing.distanceTo(toTarget)).toBeCloseTo(0);
  });

  it('follows the target object it was given', () => {
    const { camera, target, rig: orbit } = rig();
    orbit.update();
    const before = camera.position.clone();
    target.x += 5;
    orbit.update();
    expect(camera.position.x - before.x).toBeCloseTo(5);
  });

  it('turns by a look amount and keeps pitch inside its limits', () => {
    const { rig: orbit } = rig();
    orbit.turn({ x: 0.25, y: 0.1 });
    expect(orbit.yaw).toBeCloseTo(0.35);
    expect(orbit.pitch).toBeCloseTo(0.6);
    orbit.turn({ x: 0, y: 10 });
    expect(orbit.pitch).toBe(1.4);
    orbit.turn({ x: 0, y: -10 });
    expect(orbit.pitch).toBe(0.1);
  });

  it('zooms by a factor, inside its limits, and ignores factors that are not positive', () => {
    const { rig: orbit } = rig();
    orbit.zoomBy(2);
    expect(orbit.distance).toBe(5);
    orbit.zoomBy(100);
    expect(orbit.distance).toBe(3);
    orbit.zoomBy(0);
    orbit.zoomBy(-1);
    expect(orbit.distance).toBe(3);
    orbit.zoomBy(0.001);
    expect(orbit.distance).toBe(20);
  });

  it('applies look and zoom together through drive', () => {
    const { rig: orbit } = rig();
    orbit.drive({ look: { x: 0.1, y: 0 }, zoom: 2 });
    expect(orbit.yaw).toBeCloseTo(0.5);
    expect(orbit.distance).toBe(5);
  });

  it('maps forward movement to the ground direction away from the camera', () => {
    const { camera, target, rig: orbit } = rig();
    orbit.update();
    const forward = orbit.moveVector({ x: 0, y: 1 });
    const away = target.clone().sub(camera.position).setY(0).normalize();
    expect(forward.y).toBe(0);
    expect(forward.distanceTo(away)).toBeCloseTo(0);
    const right = orbit.moveVector({ x: 1, y: 0 });
    expect(right.dot(forward)).toBeCloseTo(0);
    expect(new THREE.Vector3().crossVectors(forward, right).y).toBeLessThan(0);
  });

  it('with free set, tumbles past the top with no pitch limit', () => {
    const camera = new THREE.PerspectiveCamera();
    const target = new THREE.Vector3();
    const orbit = new OrbitRig(camera, { target, distance: 10, pitch: 0.5, free: true });
    orbit.turn({ x: 0, y: 1.5 });
    expect(orbit.pitch).toBeCloseTo(2);
    orbit.update();
    // Over the top: the camera is on the far side, still 10 away and still looking at the target.
    expect(camera.position.distanceTo(target)).toBeCloseTo(10);
    expect(camera.getWorldDirection(new THREE.Vector3()).dot(target.clone().sub(camera.position).normalize())).toBeCloseTo(1);
    // A full turn comes back round to where it started, kept within -π to π.
    orbit.turn({ x: 0, y: Math.PI * 2 - 1.5 });
    expect(orbit.pitch).toBeCloseTo(0.5);
  });

  it('with free set, turns smoothly over the top rather than flipping', () => {
    const camera = new THREE.PerspectiveCamera();
    const orbit = new OrbitRig(camera, { target: new THREE.Vector3(), distance: 10, pitch: Math.PI / 2 - 0.01, free: true });
    orbit.update();
    const before = camera.quaternion.clone();
    orbit.turn({ x: 0, y: 0.02 });
    orbit.update();
    expect(camera.quaternion.angleTo(before)).toBeLessThan(0.05);
  });

  it('with free set, keeps a sideways drag moving with the finger when upside down', () => {
    const camera = new THREE.PerspectiveCamera();
    const orbit = new OrbitRig(camera, { target: new THREE.Vector3(), distance: 10, pitch: 2.5, yaw: 0, free: true });
    orbit.turn({ x: 0.1, y: 0 });
    expect(orbit.yaw).toBeCloseTo(0.1);
  });

  it('without free, keeps the usual view: no roll, world up stays up', () => {
    const { camera, rig: orbit } = rig();
    orbit.update();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    expect(right.y).toBeCloseTo(0);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y).toBeGreaterThan(0);
  });

  it('returns to its starting view on reset', () => {
    const { rig: orbit } = rig();
    orbit.drive({ look: { x: 1, y: 0.3 }, zoom: 2 });
    orbit.reset();
    expect([orbit.yaw, orbit.pitch, orbit.distance]).toEqual([0.6, 0.5, 10]);
  });
});

describe('TopDownRig', () => {
  it('sits above and behind the target by its height and tilt', () => {
    const camera = new THREE.PerspectiveCamera();
    const target = new THREE.Vector3(2, 0, -4);
    const rig = new TopDownRig(camera, { target, height: 10, tilt: 0.5 });
    rig.update(1);
    expect(camera.position.x).toBeCloseTo(2);
    expect(camera.position.y).toBeCloseTo(10);
    expect(camera.position.z).toBeCloseTo(1);
  });

  it('catches up with a moved target gradually', () => {
    const camera = new THREE.PerspectiveCamera();
    const target = new THREE.Vector3();
    const rig = new TopDownRig(camera, { target });
    rig.update(0.016);
    target.x = 10;
    rig.update(0.016);
    expect(camera.position.x).toBeGreaterThan(0);
    expect(camera.position.x).toBeLessThan(10);
    rig.update(5);
    expect(camera.position.x).toBeCloseTo(10);
  });

  it('zooms by changing height inside its limits', () => {
    const rig = new TopDownRig(new THREE.PerspectiveCamera(), { target: new THREE.Vector3(), height: 12 });
    rig.drive({ look: { x: 5, y: 5 }, zoom: 2 });
    expect(rig.height).toBe(6);
    rig.zoomBy(0.01);
    expect(rig.height).toBe(30);
  });

  it('maps movement to fixed world axes, with forward up the screen', () => {
    const rig = new TopDownRig(new THREE.PerspectiveCamera(), { target: new THREE.Vector3() });
    expect(rig.moveVector({ x: 1, y: 1 }).toArray()).toEqual([1, 0, -1]);
  });
});

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }
}

describe('createSave', () => {
  const DEFAULTS = { coins: 0, name: 'new', muted: false };

  it('starts from a copy of the defaults', () => {
    const save = createSave('k', DEFAULTS, new MemoryStorage());
    expect(save.data).toEqual(DEFAULTS);
    save.data.coins = 5;
    expect(DEFAULTS.coins).toBe(0);
  });

  it('stores on save and restores on the next load', () => {
    const storage = new MemoryStorage();
    const first = createSave('k', DEFAULTS, storage);
    first.data.coins = 42;
    first.data.muted = true;
    expect(storage.items.size).toBe(0);
    first.save();
    expect(createSave('k', DEFAULTS, storage).data).toEqual({ coins: 42, name: 'new', muted: true });
  });

  it('keeps the default for stored fields of the wrong type and drops unknown fields', () => {
    const storage = new MemoryStorage();
    storage.items.set('k', '{"coins":"lots","name":"kept","muted":1,"extra":9}');
    expect(createSave('k', DEFAULTS, storage).data).toEqual({ coins: 0, name: 'kept', muted: false });
  });

  it('keeps the default for a stored number that is not finite', () => {
    const storage = new MemoryStorage();
    storage.items.set('k', '{"coins":1e999}');
    expect(createSave('k', DEFAULTS, storage).data.coins).toBe(0);
  });

  it('starts from the defaults when the stored text is unreadable', () => {
    for (const text of ['nope', 'null', '[1,2]', '3']) {
      const storage = new MemoryStorage();
      storage.items.set('k', text);
      expect(createSave('k', DEFAULTS, storage).data).toEqual(DEFAULTS);
    }
  });

  it('resets to the defaults and stores that', () => {
    const storage = new MemoryStorage();
    const save = createSave('k', DEFAULTS, storage);
    save.data.coins = 9;
    save.save();
    save.reset();
    expect(save.data).toEqual(DEFAULTS);
    expect(JSON.parse(storage.items.get('k') ?? '')).toEqual(DEFAULTS);
  });

  it('carries on when storage refuses writes or is unavailable', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const failing = createSave('k', DEFAULTS, storage);
    failing.data.coins = 3;
    expect(() => {
      failing.save();
    }).not.toThrow();

    const none = createSave('k', DEFAULTS, null);
    none.data.coins = 3;
    none.save();
    expect(none.data.coins).toBe(3);
  });
});
