import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../engine/index.js';

const DT = 1 / 60;

function box(width: number, height: number, depth: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth));
  mesh.position.set(x, y, z);
  return mesh;
}

/** A 40 x 40 floor whose top is at y = 0, plus whatever else a test adds. */
function level(...extra: THREE.Object3D[]): CollisionWorld {
  return new CollisionWorld([box(40, 1, 40, 0, -0.5, 0), ...extra]);
}

function run(seconds: number, step: () => void): void {
  for (let t = 0; t < seconds; t += DT) step();
}

describe('CollisionWorld', () => {
  it('finds the nearest surface along a ray, within a distance', () => {
    const world = level();
    const down = new THREE.Vector3(0, -1, 0);
    const hit = world.raycast(new THREE.Vector3(1, 5, 1), down);
    expect(hit?.distance).toBeCloseTo(5);
    expect(hit?.point.y).toBeCloseTo(0);
    expect(world.raycast(new THREE.Vector3(1, 5, 1), down, 3)).toBeNull();
    expect(world.raycast(new THREE.Vector3(1, 5, 1), new THREE.Vector3(0, 1, 0))).toBeNull();
  });

  it('includes pieces added later', () => {
    const world = level();
    world.add(box(2, 2, 2, 5, 1, 0));
    const hit = world.raycast(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));
    expect(hit?.distance).toBeCloseTo(4);
  });
});

describe('Mover', () => {
  it('falls under gravity and comes to rest standing on the floor', () => {
    const mover = level().mover({ position: new THREE.Vector3(0, 3, 0) });
    let landings = 0;
    run(2, () => {
      mover.update(DT);
      if (mover.landed) landings += 1;
    });
    expect(mover.grounded).toBe(true);
    expect(mover.position.y).toBeCloseTo(0, 2);
    expect(mover.velocity.y).toBe(0);
    expect(landings).toBe(1);
    expect(mover.lastLandingSpeed).toBeGreaterThan(5);
  });

  it('walks at the requested speed on the ground', () => {
    const mover = level().mover();
    mover.walk(new THREE.Vector3(4, 0, 0));
    run(1, () => {
      mover.update(DT);
    });
    expect(mover.velocity.x).toBeCloseTo(4, 1);
    expect(mover.position.x).toBeGreaterThan(3);
    expect(mover.position.y).toBeCloseTo(0, 2);
  });

  it('is stopped by a wall and slides along it', () => {
    // Wall face at x = 2.
    const mover = level(box(1, 4, 40, 2.5, 2, 0)).mover();
    mover.walk(new THREE.Vector3(5, 0, 2));
    run(2, () => {
      mover.update(DT);
    });
    expect(mover.position.x).toBeLessThanOrEqual(2 - mover.radius + 0.01);
    expect(mover.position.x).toBeGreaterThan(2 - mover.radius - 0.05);
    expect(mover.position.z).toBeGreaterThan(2);
  });

  it('jumps only from the ground and lands again', () => {
    const mover = level().mover();
    run(0.2, () => {
      mover.update(DT);
    });
    expect(mover.jump()).toBe(true);
    expect(mover.jump()).toBe(false);
    let peak = 0;
    run(2, () => {
      mover.update(DT);
      peak = Math.max(peak, mover.position.y);
    });
    // v^2 / 2g = 81 / 50.
    expect(peak).toBeGreaterThan(1.4);
    expect(peak).toBeLessThan(1.8);
    expect(mover.grounded).toBe(true);
  });

  it('climbs onto a ramp and stays on it walking down', () => {
    // A 20-degree ramp rising toward +x.
    const ramp = box(10, 0.5, 4, 5, 1.6, 0);
    ramp.rotation.z = THREE.MathUtils.degToRad(20);
    const mover = level(ramp).mover({ position: new THREE.Vector3(-2, 0, 0) });
    mover.walk(new THREE.Vector3(3, 0, 0));
    run(3, () => {
      mover.update(DT);
    });
    expect(mover.position.y).toBeGreaterThan(1);
    expect(mover.grounded).toBe(true);

    mover.walk(new THREE.Vector3(-3, 0, 0));
    let airborne = 0;
    run(1.5, () => {
      mover.update(DT);
      if (!mover.grounded) airborne += 1;
    });
    expect(airborne).toBe(0);
  });

  it('teleports with velocity cleared', () => {
    const mover = level().mover();
    mover.velocity.set(3, 3, 3);
    mover.teleport(new THREE.Vector3(5, 2, 5));
    expect(mover.position.toArray()).toEqual([5, 2, 5]);
    expect(mover.velocity.length()).toBe(0);
    expect(mover.grounded).toBe(false);
  });

  it('keeps its height at least twice its radius', () => {
    const mover = level().mover({ radius: 0.5, height: 0.2 });
    expect(mover.height).toBe(1);
  });
});
