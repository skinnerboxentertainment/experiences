import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { Octree } from 'three/addons/math/Octree.js';

/** Collision steps per update; more steps stop fast movers passing through thin walls. */
const SUBSTEPS = 4;

export interface RayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
}

/**
 * Static level geometry that movers collide with: floors, walls, ramps and platforms.
 * Built once from meshes; call `rebuild` after moving or adding level pieces.
 */
export class CollisionWorld {
  private octree = new Octree();
  private readonly sources: THREE.Object3D[];

  constructor(sources: readonly THREE.Object3D[]) {
    this.sources = [...sources];
    this.build();
  }

  /** Adds more level pieces and rebuilds. */
  add(...objects: THREE.Object3D[]): void {
    this.sources.push(...objects);
    this.build();
  }

  rebuild(): void {
    this.build();
  }

  /** A character that walks on this world. */
  mover(config: MoverConfig = {}): Mover {
    return new Mover(this, config);
  }

  /** Nearest level surface along a ray, within `far`, or null. */
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, far = Infinity): RayHit | null {
    const ray = new THREE.Ray(origin.clone(), direction.clone().normalize());
    const hit = this.octree.rayIntersect(ray);
    if (!hit || hit.distance > far) return null;
    return { distance: hit.distance, point: hit.position.clone() };
  }

  /** Pushes a capsule out of the level. Used by `Mover`. */
  resolve(capsule: Capsule): { normal: THREE.Vector3; depth: number } | null {
    const hit = this.octree.capsuleIntersect(capsule);
    return hit ? { normal: hit.normal, depth: hit.depth } : null;
  }

  private build(): void {
    const octree = new Octree();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (const source of this.sources) {
      source.updateWorldMatrix(true, true);
      source.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const geometry = object.geometry as THREE.BufferGeometry;
        const position = geometry.getAttribute('position');
        const index = geometry.getIndex();
        const count = index ? index.count : position.count;
        for (let i = 0; i < count; i += 3) {
          const ia = index ? index.getX(i) : i;
          const ib = index ? index.getX(i + 1) : i + 1;
          const ic = index ? index.getX(i + 2) : i + 2;
          a.fromBufferAttribute(position, ia).applyMatrix4(object.matrixWorld);
          b.fromBufferAttribute(position, ib).applyMatrix4(object.matrixWorld);
          c.fromBufferAttribute(position, ic).applyMatrix4(object.matrixWorld);
          octree.addTriangle(new THREE.Triangle(a.clone(), b.clone(), c.clone()));
        }
      });
    }
    this.octree = octree.build();
  }
}

export interface MoverConfig {
  /** Feet position. Copied; read and set `mover.position` afterwards. */
  readonly position?: THREE.Vector3;
  /** Capsule radius. Default 0.35. */
  readonly radius?: number;
  /** Total height. Default 1.6; at least twice the radius. */
  readonly height?: number;
  /** Downward acceleration. Default 25. */
  readonly gravity?: number;
  /** Upward speed given by `jump`. Default 9. */
  readonly jumpSpeed?: number;
  /** How quickly horizontal speed reaches the requested speed, per second. Default 12 on the ground, 3 in the air. */
  readonly groundControl?: number;
  readonly airControl?: number;
}

/**
 * A capsule-shaped character that walks on the level: gravity, jumping, sliding along
 * walls, and standing on floors and ramps. Copy `position` onto a mesh each frame.
 */
export class Mover {
  /** Feet position. */
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  readonly radius: number;
  readonly height: number;
  gravity: number;
  jumpSpeed: number;
  /** True when standing on a surface after the last update. */
  grounded = false;
  /** Downward speed at the moment of the last landing, for landing effects. */
  lastLandingSpeed = 0;
  private readonly world: CollisionWorld;
  private readonly groundControl: number;
  private readonly airControl: number;
  private readonly capsule: Capsule;
  private readonly wish = new THREE.Vector3();
  private landedThisUpdate = false;

  constructor(world: CollisionWorld, config: MoverConfig = {}) {
    this.world = world;
    this.radius = config.radius ?? 0.35;
    this.height = Math.max(config.height ?? 1.6, this.radius * 2);
    this.gravity = config.gravity ?? 25;
    this.jumpSpeed = config.jumpSpeed ?? 9;
    this.groundControl = config.groundControl ?? 12;
    this.airControl = config.airControl ?? 3;
    this.position = (config.position ?? new THREE.Vector3()).clone();
    this.capsule = new Capsule(new THREE.Vector3(), new THREE.Vector3(), this.radius);
    this.syncCapsule();
  }

  /** True during the update in which the mover touched down. */
  get landed(): boolean {
    return this.landedThisUpdate;
  }

  /** Sets the horizontal velocity to aim for, such as `rig.moveVector(controls.move)` times a speed. */
  walk(velocity: THREE.Vector3): void {
    this.wish.set(velocity.x, 0, velocity.z);
  }

  /** Jumps if standing on something. Returns whether it jumped. */
  jump(): boolean {
    if (!this.grounded) return false;
    this.velocity.y = this.jumpSpeed;
    this.grounded = false;
    return true;
  }

  /** Moves instantly, clearing velocity. */
  teleport(position: THREE.Vector3): void {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.syncCapsule();
  }

  update(dt: number): void {
    const wasGrounded = this.grounded;
    this.landedThisUpdate = false;
    const step = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      const control = this.grounded ? this.groundControl : this.airControl;
      const blend = 1 - Math.exp(-control * step);
      this.velocity.x += (this.wish.x - this.velocity.x) * blend;
      this.velocity.z += (this.wish.z - this.velocity.z) * blend;
      // Gravity applies even when standing, so the capsule keeps touching the floor and
      // `grounded` stays steady instead of flickering between substeps.
      this.velocity.y -= this.gravity * step;
      const fallSpeed = -this.velocity.y;

      this.capsule.translate(this.velocity.clone().multiplyScalar(step));
      this.grounded = false;
      const hit = this.world.resolve(this.capsule);
      if (hit) {
        this.grounded = hit.normal.y > 0.5;
        if (this.grounded) {
          if (this.velocity.y < 0) this.velocity.y = 0;
        } else {
          this.velocity.addScaledVector(hit.normal, -hit.normal.dot(this.velocity));
        }
        if (hit.depth >= 1e-10) {
          // On floors and ramps push straight up, so standing still does not creep downhill.
          const push = this.grounded
            ? new THREE.Vector3(0, hit.depth / hit.normal.y, 0)
            : hit.normal.clone().multiplyScalar(hit.depth);
          this.capsule.translate(push);
        }
      }
      if (this.grounded && !wasGrounded && !this.landedThisUpdate) {
        this.landedThisUpdate = true;
        this.lastLandingSpeed = fallSpeed;
      }
    }
    // Keep feet glued to gentle downward slopes and steps while walking.
    if (wasGrounded && !this.grounded && this.velocity.y <= 0) {
      const probe = this.world.raycast(this.capsule.start, new THREE.Vector3(0, -1, 0), this.radius + 0.3);
      if (probe) {
        this.capsule.translate(new THREE.Vector3(0, -(probe.distance - this.radius), 0));
        this.grounded = true;
        this.velocity.y = 0;
      }
    }
    this.position.set(this.capsule.start.x, this.capsule.start.y - this.radius, this.capsule.start.z);
  }

  private syncCapsule(): void {
    this.capsule.start.set(this.position.x, this.position.y + this.radius, this.position.z);
    this.capsule.end.set(this.position.x, this.position.y + this.height - this.radius, this.position.z);
  }
}
