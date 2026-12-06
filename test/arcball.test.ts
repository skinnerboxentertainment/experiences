import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Detents, arcballDrag, arcballPoint, rotationAngle, viewToWorld } from '../engine/arcball.js';

const area = { x: 100, y: 100, radius: 50 };
const degrees = (radians: number) => THREE.MathUtils.radToDeg(radians);

describe('arcballPoint', () => {
  it('puts the centre of the outline at the front of the ball', () => {
    const p = arcballPoint(100, 100, area);
    expect(p.toArray()).toEqual([0, -0, 1]);
  });

  it('turns screen down into view-space down', () => {
    const p = arcballPoint(100, 125, area);
    expect(p.y).toBeCloseTo(-0.5);
    expect(p.length()).toBeCloseTo(1);
  });

  it('clamps points outside the outline onto the rim', () => {
    const p = arcballPoint(300, 100, area);
    expect(p.toArray()).toEqual([1, -0, 0]);
  });

  it('survives a zero radius', () => {
    expect(arcballPoint(100, 100, { x: 100, y: 100, radius: 0 }).length()).toBeCloseTo(1);
  });
});

describe('arcballDrag', () => {
  it('tilts about the vertical axis for a drag to the right through the middle', () => {
    const q = arcballDrag(100, 100, 125, 100, area);
    const axis = new THREE.Vector3(q.x, q.y, q.z).normalize();
    expect(axis.y).toBeCloseTo(1);
    expect(degrees(rotationAngle(q))).toBeCloseTo(30);
  });

  it('rolls about the line of sight for a drag around the rim', () => {
    // From the right of the outline to the top: anticlockwise on screen.
    const q = arcballDrag(200, 100, 100, 0, area);
    const axis = new THREE.Vector3(q.x, q.y, q.z).normalize();
    expect(axis.z).toBeCloseTo(1);
    expect(degrees(rotationAngle(q))).toBeCloseTo(90);
  });

  it('does nothing for no movement', () => {
    expect(rotationAngle(arcballDrag(120, 90, 120, 90, area))).toBeCloseTo(0);
  });
});

describe('viewToWorld', () => {
  it('turns a roll about the line of sight into a turn about the direction the camera looks', () => {
    // A camera turned to look along +x (its own -z).
    const camera = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
    const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.5);
    const world = viewToWorld(roll, camera);
    const axis = new THREE.Vector3(world.x, world.y, world.z).normalize();
    expect(axis.x).toBeCloseTo(-1);
    expect(rotationAngle(world)).toBeCloseTo(0.5);
  });
});

describe('Detents', () => {
  const about = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const y = new THREE.Vector3(0, 1, 0);
  const step = THREE.MathUtils.degToRad(15);

  it('holds turns smaller than a click', () => {
    const detents = new Detents(step);
    expect(detents.add(about(y, step * 0.4))).toHaveLength(0);
    expect(detents.progress).toBeCloseTo(0.4);
  });

  it('clicks once the held turns add up to a step, keeping the remainder', () => {
    const detents = new Detents(step);
    detents.add(about(y, step * 0.6));
    const clicks = detents.add(about(y, step * 0.6));
    expect(clicks).toHaveLength(1);
    const click = clicks[0] as THREE.Quaternion;
    expect(rotationAngle(click)).toBeCloseTo(step);
    expect(new THREE.Vector3(click.x, click.y, click.z).normalize().y).toBeCloseTo(1);
    expect(detents.progress).toBeCloseTo(0.2);
  });

  it('gives several clicks for a big turn, in the direction turned', () => {
    const detents = new Detents(step);
    const clicks = detents.add(about(y, -step * 3.5));
    expect(clicks).toHaveLength(3);
    for (const click of clicks) expect(new THREE.Vector3(click.x, click.y, click.z).normalize().y).toBeCloseTo(-1);
    expect(detents.progress).toBeCloseTo(0.5);
  });

  it('cancels a turn undone before it clicks', () => {
    const detents = new Detents(step);
    detents.add(about(y, step * 0.8));
    expect(detents.add(about(y, -step * 0.8))).toHaveLength(0);
    expect(detents.progress).toBeCloseTo(0);
  });

  it('forgets the held part on release', () => {
    const detents = new Detents(step);
    detents.add(about(y, step * 0.9));
    detents.release();
    expect(detents.add(about(y, step * 0.2))).toHaveLength(0);
  });

  it('passes turns straight through with no step', () => {
    const detents = new Detents(0);
    const turn = about(y, 0.01);
    const clicks = detents.add(turn);
    expect(clicks).toHaveLength(1);
    expect(rotationAngle(clicks[0] as THREE.Quaternion)).toBeCloseTo(0.01);
  });
});
