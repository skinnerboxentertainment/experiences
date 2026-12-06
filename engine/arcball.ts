import * as THREE from 'three';

/**
 * Turning an object by dragging on the screen, as if rolling a ball under the finger
 * (Shoemake's arcball). Inside the ball's outline a drag tilts it toward the drag; around
 * the outline, or outside it, a drag rolls it about the line of sight. Pure: give it
 * screen points, it gives back rotations.
 */

/** Where the ball sits on screen, in CSS pixels. */
export interface ArcballArea {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * The point on the unit ball under screen point (`x`, `y`), in view space: x right, y up,
 * z toward the viewer. Outside the outline it lies on the rim (z = 0), which is what
 * makes a drag there roll.
 */
export function arcballPoint(x: number, y: number, area: ArcballArea, out = new THREE.Vector3()): THREE.Vector3 {
  const radius = Math.max(1, area.radius);
  out.set((x - area.x) / radius, -(y - area.y) / radius, 0);
  const lengthSq = out.x * out.x + out.y * out.y;
  if (lengthSq >= 1) return out.multiplyScalar(1 / Math.sqrt(lengthSq));
  out.z = Math.sqrt(1 - lengthSq);
  return out;
}

/**
 * The view-space rotation a drag from (`fromX`, `fromY`) to (`toX`, `toY`) gives the ball:
 * the turn carrying the ball point under the first onto the ball point under the second.
 */
export function arcballDrag(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  area: ArcballArea,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  const from = arcballPoint(fromX, fromY, area, scratchA);
  const to = arcballPoint(toX, toY, area, scratchB);
  return out.setFromUnitVectors(from, to);
}

/**
 * Turns a rotation expressed in a camera's view into the same rotation in world space,
 * so it can be applied to an object: `camera * view * camera⁻¹`.
 */
export function viewToWorld(view: THREE.Quaternion, camera: THREE.Quaternion, out = new THREE.Quaternion()): THREE.Quaternion {
  return out.copy(camera).multiply(view).multiply(scratchQ.copy(camera).invert());
}

/**
 * Turning in fixed clicks, like a heavy dial with detents. Feed it rotations as they
 * come; it holds them until they add up to a click of `step` radians, then hands out one
 * click about the axis turned, keeping the remainder. Small wobbles never move anything.
 */
export class Detents {
  private readonly held = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();

  constructor(public step: number) {}

  /**
   * Adds `turn` and returns how many clicks it completed; each is appended to `clicks`
   * (a rotation of `step` radians, applied in order with `premultiply`). With a step of 0
   * or less the whole turn passes straight through as one click.
   */
  add(turn: THREE.Quaternion, clicks: THREE.Quaternion[] = []): THREE.Quaternion[] {
    if (this.step <= 0) {
      clicks.push(turn.clone());
      return clicks;
    }
    this.held.premultiply(turn).normalize();
    for (let i = 0; i < 64; i++) {
      const angle = rotationAngle(this.held);
      if (angle < this.step) break;
      // The axis of what is held, by the right-hand rule.
      const s = Math.sqrt(Math.max(0, 1 - this.held.w * this.held.w));
      this.axis.set(this.held.x / s, this.held.y / s, this.held.z / s);
      if (this.held.w < 0) this.axis.negate();
      const click = new THREE.Quaternion().setFromAxisAngle(this.axis, this.step);
      clicks.push(click);
      this.held.premultiply(scratchQ.copy(click).invert()).normalize();
    }
    return clicks;
  }

  /** Forgets any part-turn being held, as when the finger lifts. */
  release(): void {
    this.held.identity();
  }

  /** How far toward the next click the held turn has got, 0 to 1. */
  get progress(): number {
    return this.step > 0 ? Math.min(1, rotationAngle(this.held) / this.step) : 0;
  }
}

/** The angle of a rotation, 0 to π. */
export function rotationAngle(q: THREE.Quaternion): number {
  return 2 * Math.acos(Math.min(1, Math.abs(q.w)));
}

const scratchA = new THREE.Vector3();
const scratchB = new THREE.Vector3();
const scratchQ = new THREE.Quaternion();
