import * as THREE from 'three';

export interface BurstOptions {
  /** Number of particles. Default 16. */
  readonly count?: number;
  /** Default 0xffffff. */
  readonly color?: THREE.ColorRepresentation;
  /** Launch speed, units per second. Default 4. */
  readonly speed?: number;
  /** Lifetime in seconds. Default 0.6. */
  readonly life?: number;
  /** Starting size. Default 0.15. */
  readonly size?: number;
  /** Downward acceleration; negative floats upward. Default 9. */
  readonly gravity?: number;
  /** 0 sprays only upward, like a fountain; 1 sprays in every direction. Default 1. */
  readonly spread?: number;
}

const _matrix = new THREE.Matrix4();
const _color = new THREE.Color();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _rotation = new THREE.Quaternion();

/**
 * Short-lived bursts of small cubes for hits, pickups and explosions, all drawn in one
 * batch. When full, a new burst reuses the oldest particles.
 */
export class Particles {
  readonly mesh: THREE.InstancedMesh;
  readonly max: number;
  private readonly position: Float32Array;
  private readonly velocity: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly gravity: Float32Array;
  private next = 0;
  private alive = 0;

  constructor(scene: THREE.Object3D, max = 512) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      max,
    );
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.position = new Float32Array(max * 3);
    this.velocity = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.gravity = new Float32Array(max);
    _matrix.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, _matrix);
      this.mesh.setColorAt(i, _color.set(0xffffff));
    }
    scene.add(this.mesh);
  }

  /** Particles currently alive. */
  get count(): number {
    return this.alive;
  }

  /** Sprays particles out from a point. */
  burst(at: THREE.Vector3, options: BurstOptions = {}, random: () => number = Math.random): void {
    const count = Math.min(options.count ?? 16, this.max);
    const speed = options.speed ?? 4;
    const spread = options.spread ?? 1;
    _color.set(options.color ?? 0xffffff);
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      if (this.life[i] === 0) this.alive += 1;
      // Random direction on a sphere, squashed toward straight up by `spread`.
      const y = 1 - random() * (1 + spread);
      const radius = Math.sqrt(Math.max(0, 1 - y * y));
      const angle = random() * Math.PI * 2;
      const launch = speed * (0.5 + random() * 0.5);
      this.position.set([at.x, at.y, at.z], i * 3);
      this.velocity.set(
        [Math.cos(angle) * radius * launch, y * launch, Math.sin(angle) * radius * launch],
        i * 3,
      );
      const life = (options.life ?? 0.6) * (0.7 + random() * 0.3);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.size[i] = options.size ?? 0.15;
      this.gravity[i] = options.gravity ?? 9;
      this.mesh.setColorAt(i, _color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    for (let i = 0; i < this.max; i++) {
      const life = this.life[i] ?? 0;
      if (life <= 0) continue;
      const remaining = life - dt;
      const p = i * 3;
      if (remaining <= 0) {
        this.life[i] = 0;
        this.alive -= 1;
        _matrix.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, _matrix);
        continue;
      }
      this.life[i] = remaining;
      this.velocity[p + 1] = (this.velocity[p + 1] ?? 0) - (this.gravity[i] ?? 0) * dt;
      for (let axis = 0; axis < 3; axis++) {
        this.position[p + axis] = (this.position[p + axis] ?? 0) + (this.velocity[p + axis] ?? 0) * dt;
      }
      const scale = (this.size[i] ?? 0) * (remaining / (this.maxLife[i] ?? 1));
      _position.set(this.position[p] ?? 0, this.position[p + 1] ?? 0, this.position[p + 2] ?? 0);
      _scale.setScalar(scale);
      _matrix.compose(_position, _rotation, _scale);
      this.mesh.setMatrixAt(i, _matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Removes every live particle. */
  clear(): void {
    _matrix.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) {
      this.life[i] = 0;
      this.mesh.setMatrixAt(i, _matrix);
    }
    this.alive = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
