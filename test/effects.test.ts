import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Particles, Shake, Tweens, ease } from '../engine/index.js';

describe('ease', () => {
  it('starts at 0 and ends at 1 for every curve', () => {
    for (const [name, curve] of Object.entries(ease)) {
      expect(curve(0), name).toBeCloseTo(0);
      expect(curve(1), name).toBeCloseTo(1);
    }
  });

  it('overshoots for backOut and stays inside 0..1 for quadInOut', () => {
    expect(Math.max(...[0.6, 0.7, 0.8, 0.9].map(ease.backOut))).toBeGreaterThan(1);
    for (let t = 0; t <= 1; t += 0.1) {
      expect(ease.quadInOut(t)).toBeGreaterThanOrEqual(0);
      expect(ease.quadInOut(t)).toBeLessThanOrEqual(1);
    }
  });
});

describe('Tweens', () => {
  it('moves properties from their values at start to the targets over the duration', () => {
    const tweens = new Tweens();
    const target = { x: 0, y: 10 };
    tweens.to(target, { x: 10, y: 0 }, { duration: 1, ease: ease.linear });
    tweens.update(0.25);
    expect(target).toEqual({ x: 2.5, y: 7.5 });
    tweens.update(1);
    expect(target).toEqual({ x: 10, y: 0 });
    expect(tweens.count).toBe(0);
  });

  it('works on three.js vectors', () => {
    const tweens = new Tweens();
    const position = new THREE.Vector3();
    tweens.to(position, { y: 2 }, { duration: 0.5, ease: ease.linear });
    tweens.update(0.5);
    expect(position.y).toBe(2);
  });

  it('waits out a delay and reads start values only when it begins', () => {
    const tweens = new Tweens();
    const target = { x: 0 };
    tweens.to(target, { x: 10 }, { duration: 1, delay: 0.5, ease: ease.linear });
    tweens.update(0.4);
    expect(target.x).toBe(0);
    target.x = 5;
    // 0.1 s of delay remains, then half the duration runs from the new start value.
    tweens.update(0.6);
    expect(target.x).toBeCloseTo(7.5);
  });

  it('calls onUpdate each step and onComplete once at the end', () => {
    const tweens = new Tweens();
    let updates = 0;
    let completes = 0;
    const tween = tweens.to(
      { x: 0 },
      { x: 1 },
      {
        duration: 0.3,
        onUpdate: () => (updates += 1),
        onComplete: () => (completes += 1),
      },
    );
    tweens.update(0.1);
    tweens.update(0.1);
    expect(tween.finished).toBe(false);
    tweens.update(0.5);
    tweens.update(0.5);
    expect(updates).toBe(3);
    expect(completes).toBe(1);
    expect(tween.finished).toBe(true);
  });

  it('repeats, and plays alternate repeats backwards with yoyo', () => {
    const tweens = new Tweens();
    const target = { x: 0 };
    tweens.to(target, { x: 1 }, { duration: 1, repeat: 1, yoyo: true, ease: ease.linear });
    tweens.update(1.5);
    expect(target.x).toBeCloseTo(0.5);
    tweens.update(0.5);
    expect(target.x).toBeCloseTo(0);
    expect(tweens.count).toBe(0);
  });

  it('loops forever with an infinite repeat', () => {
    const tweens = new Tweens();
    const target = { x: 0 };
    tweens.to(target, { x: 1 }, { duration: 1, repeat: Infinity, ease: ease.linear });
    tweens.update(10.25);
    expect(target.x).toBeCloseTo(0.25);
    expect(tweens.count).toBe(1);
  });

  it('stops on cancel without completing, per tween, per target or all', () => {
    const tweens = new Tweens();
    const a = { x: 0 };
    const b = { x: 0 };
    let completed = false;
    const tween = tweens.to(a, { x: 1 }, { duration: 1, onComplete: () => (completed = true) });
    tweens.to(b, { x: 1 }, { duration: 1 });
    tweens.to(b, { x: 2 }, { duration: 1 });
    tween.cancel();
    tweens.update(2);
    expect(a.x).toBe(0);
    expect(completed).toBe(false);

    tweens.to(a, { x: 1 }, { duration: 1 });
    tweens.to(b, { x: 1 }, { duration: 1 });
    tweens.cancel(b);
    expect(tweens.count).toBe(1);
    tweens.cancel();
    expect(tweens.count).toBe(0);
  });

  it('runs a delayed callback after game time passes', () => {
    const tweens = new Tweens();
    let fired = 0;
    tweens.delay(1, () => (fired += 1));
    tweens.update(0.9);
    expect(fired).toBe(0);
    tweens.update(0.2);
    tweens.update(5);
    expect(fired).toBe(1);
  });
});

describe('Particles', () => {
  /** Deterministic stand-in for Math.random. */
  function sequence(): () => number {
    let n = 0;
    return () => ((n = (n * 9301 + 49297) % 233280) / 233280);
  }

  it('adds one batched mesh to the scene and starts empty', () => {
    const scene = new THREE.Scene();
    const particles = new Particles(scene, 64);
    expect(scene.children).toContain(particles.mesh);
    expect(particles.count).toBe(0);
  });

  it('bursts, moves outward, falls, and dies after its life', () => {
    const particles = new Particles(new THREE.Scene(), 64);
    const origin = new THREE.Vector3(1, 2, 3);
    particles.burst(origin, { count: 10, life: 0.5, speed: 4 }, sequence());
    expect(particles.count).toBe(10);
    particles.update(0.1);

    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    particles.mesh.getMatrixAt(0, matrix);
    matrix.decompose(position, new THREE.Quaternion(), scale);
    expect(position.distanceTo(origin)).toBeGreaterThan(0.1);
    expect(scale.x).toBeGreaterThan(0);
    expect(scale.x).toBeLessThan(0.15);

    particles.update(0.5);
    expect(particles.count).toBe(0);
    // A dead particle is hidden by scaling it to nothing.
    particles.mesh.getMatrixAt(0, matrix);
    expect([matrix.elements[0], matrix.elements[5], matrix.elements[10]]).toEqual([0, 0, 0]);
  });

  it('reuses the oldest particles when full, never counting past the maximum', () => {
    const particles = new Particles(new THREE.Scene(), 8);
    particles.burst(new THREE.Vector3(), { count: 6 });
    particles.burst(new THREE.Vector3(), { count: 6 });
    expect(particles.count).toBe(8);
    particles.burst(new THREE.Vector3(), { count: 100 });
    expect(particles.count).toBe(8);
  });

  it('removes everything on clear', () => {
    const particles = new Particles(new THREE.Scene(), 8);
    particles.burst(new THREE.Vector3(), { count: 5 });
    particles.clear();
    expect(particles.count).toBe(0);
  });
});

describe('Shake', () => {
  it('is still with no trauma and moves the camera when trauma is added', () => {
    const shake = new Shake();
    expect(shake.offset().length()).toBe(0);
    shake.add(1);
    const camera = new THREE.Object3D();
    shake.apply(camera, 0.016);
    expect(camera.position.length()).toBeGreaterThan(0);
  });

  it('removes exactly the offset it applied', () => {
    const shake = new Shake();
    const camera = new THREE.Object3D();
    camera.position.set(1, 2, 3);
    shake.add(0.8);
    shake.apply(camera, 0.016);
    shake.remove(camera);
    expect(camera.position.x).toBeCloseTo(1);
    expect(camera.position.y).toBeCloseTo(2);
    expect(camera.position.z).toBeCloseTo(3);
  });

  it('keeps trauma within 0..1 and decays it to zero', () => {
    const shake = new Shake();
    shake.add(5);
    expect(shake.level).toBe(1);
    const camera = new THREE.Object3D();
    for (let i = 0; i < 120; i++) {
      shake.remove(camera);
      shake.apply(camera, 1 / 60);
    }
    expect(shake.level).toBe(0);
    shake.add(-3);
    expect(shake.level).toBe(0);
  });

  it('scales with the square of trauma', () => {
    const half = new Shake();
    const full = new Shake();
    half.add(0.5);
    full.add(1);
    const ratio = half.offset().length() / full.offset().length();
    expect(ratio).toBeCloseTo(0.25);
  });
});

describe('Shake scale', () => {
  it('multiplies what add raises, and 0 turns shaking off', () => {
    const shake = new Shake();
    shake.scale = 0.5;
    shake.add(0.4);
    expect(shake.level).toBeCloseTo(0.2, 9);
    shake.scale = 0;
    shake.add(1);
    expect(shake.level).toBeCloseTo(0.2, 9);
  });
});
