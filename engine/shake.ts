import * as THREE from 'three';

/**
 * Camera shake from accumulated "trauma": `add` raises it, it decays over time, and
 * the offset grows with its square so small knocks stay subtle and big ones punch.
 */
export class Shake {
  /** Largest positional offset at full trauma, in world units. Default 0.35. */
  amplitude = 0.35;
  /** Trauma lost per second. Default 1.5. */
  decay = 1.5;
  /** Multiplies every `add`: 0 turns shaking off, as reduced motion does. Default 1. */
  scale = 1;
  private trauma = 0;
  private time = 0;
  private readonly applied = new THREE.Vector3();

  get level(): number {
    return this.trauma;
  }

  /** Adds trauma, 0 to 1; 0.3 is a bump, 1 an explosion. */
  add(amount: number): void {
    this.trauma = Math.min(1, Math.max(0, this.trauma + amount * this.scale));
  }

  /** Offset for this moment; zero when calm. */
  offset(target = new THREE.Vector3()): THREE.Vector3 {
    const strength = this.trauma * this.trauma * this.amplitude;
    const t = this.time;
    return target.set(
      strength * (Math.sin(t * 37.3) * 0.6 + Math.sin(t * 61.7) * 0.4),
      strength * (Math.sin(t * 43.1 + 1.3) * 0.6 + Math.sin(t * 71.9) * 0.4),
      strength * (Math.sin(t * 53.9 + 2.1) * 0.6 + Math.sin(t * 29.3) * 0.4),
    );
  }

  /** Removes the previous frame's offset from `camera`. Call before the camera is positioned. */
  remove(camera: THREE.Object3D): void {
    camera.position.sub(this.applied);
    this.applied.set(0, 0, 0);
  }

  /** Advances time and adds this frame's offset to `camera`. Call after it is positioned. */
  apply(camera: THREE.Object3D, dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    this.offset(this.applied);
    camera.position.add(this.applied);
  }
}
