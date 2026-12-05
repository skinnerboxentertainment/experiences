import * as THREE from 'three';

/**
 * The force view: a debugging overlay that draws what each tap does to the gem, so feel
 * can be tuned by sight rather than guesswork. Every part is switched from the Debug
 * group in Tuning, and none of it is drawn when they are all off.
 *
 * Arrows show how far the tapped spot of surface will travel because of the tap: its
 * speed from the turn the tap adds, divided by the spin-down rate (the distance an
 * exponentially slowing turn carries it). The useful push and the off-beat jolt are
 * drawn separately, so mashing can be seen as well as felt.
 */

/** What one tap did, in world space. */
export interface TapForces {
  /** The tapped point on the gem's surface. */
  readonly point: THREE.Vector3;
  /** The turn (axis times radians per second) the tap meant to add. */
  readonly push: THREE.Vector3;
  /** The random turn added on top by an off-beat tap; zero for a clean tap. */
  readonly jolt: THREE.Vector3;
  /** The tip of the corner the game chose to turn. */
  readonly corner: THREE.Vector3;
  readonly cornerColor: number;
  /** The colour of the tap's tier: Perfect, Good or Dull. */
  readonly tierColor: number;
  /** How fast the gem's spin dies away, per second. */
  readonly spinDown: number;
}

export interface ForceSwitches {
  readonly arrows: boolean;
  readonly spinAxis: boolean;
  readonly dots: boolean;
  /** Multiplies arrow lengths. */
  readonly scale: number;
}

/** Seconds a tap's arrows stay on screen. */
const ARROW_LIFE = 1.4;
/** Taps whose arrows can be on screen at once; older ones are reused. */
const ARROW_SLOTS = 6;
/** Taps remembered as dots on the surface. */
const DOT_COUNT = 24;
/** Longest arrow drawn, so a huge jolt does not fill the screen. */
const MAX_LENGTH = 4;
const JOLT_COLOR = 0xff3b30;

interface Slot {
  readonly push: Arrow;
  readonly jolt: Arrow;
  readonly choice: Arrow;
  age: number;
}

export interface ForceView {
  /** Draws a tap's forces. */
  tap(forces: TapForces, switches: ForceSwitches): void;
  /** Ages the overlay; `spin` is the gem's current turn, axis times radians per second. */
  update(dt: number, spin: THREE.Vector3, switches: ForceSwitches): void;
}

/**
 * A solid arrow, a tube and a cone, thick enough to read on a phone (WebGL draws lines one
 * pixel wide). Built pointing up the y axis, one unit long, then aimed and stretched.
 */
class Arrow extends THREE.Group {
  private readonly material: THREE.MeshBasicMaterial;
  private readonly shaft: THREE.Mesh;
  private readonly head: THREE.Mesh;

  constructor(
    shaftGeometry: THREE.BufferGeometry,
    headGeometry: THREE.BufferGeometry,
    private readonly thickness: number,
  ) {
    super();
    // Drawn over everything, so arrows inside or behind the gem still show.
    this.material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
    this.shaft = new THREE.Mesh(shaftGeometry, this.material);
    this.head = new THREE.Mesh(headGeometry, this.material);
    this.add(this.shaft, this.head);
    this.renderOrder = 10;
    this.shaft.renderOrder = this.head.renderOrder = 10;
    this.visible = false;
  }

  /** Points from `origin` along `vector`; hidden if the vector is negligible. */
  aim(origin: THREE.Vector3, vector: THREE.Vector3, color: number, headSize = 1): void {
    const length = Math.min(MAX_LENGTH, vector.length());
    this.visible = length > 0.02;
    if (!this.visible) return;
    this.position.copy(origin);
    this.quaternion.setFromUnitVectors(UP, scratch.copy(vector).divideScalar(vector.length()));
    const head = Math.min(length * 0.45, this.thickness * 5 * headSize);
    this.shaft.scale.set(this.thickness, length - head, this.thickness);
    this.head.scale.set(head * 0.6, head, head * 0.6);
    this.head.position.y = length - head;
    this.material.color.set(color);
  }

  set opacity(value: number) {
    this.material.opacity = value;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const scratch = new THREE.Vector3();

/**
 * How far a point at `lever` from the centre travels under an added turn `turn` that
 * dies away at `spinDown` per second: its speed, the turn crossed with the lever, over
 * the decay rate.
 */
export function surfaceTravel(turn: THREE.Vector3, lever: THREE.Vector3, spinDown: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.crossVectors(turn, lever).divideScalar(Math.max(0.05, spinDown));
}

/** `dotTexture` rounds the tap marks; any soft round sprite will do. */
export function createForceView(scene: THREE.Scene, gem: THREE.Object3D, dotTexture?: THREE.Texture): ForceView {
  // Unit shapes shared by every arrow: a tube from 0 to 1 up y, and a cone on top of it.
  const shaftGeometry = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
  const headGeometry = new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0);
  const arrow = (thickness: number) => new Arrow(shaftGeometry, headGeometry, thickness);
  const slots: Slot[] = [];
  for (let i = 0; i < ARROW_SLOTS; i++) {
    const slot: Slot = { push: arrow(0.04), jolt: arrow(0.035), choice: arrow(0.015), age: ARROW_LIFE };
    scene.add(slot.push, slot.jolt, slot.choice);
    slots.push(slot);
  }
  let next = 0;

  // The spin axis: an arrow both ways through the centre, by the right-hand rule.
  const axisOut = arrow(0.03);
  const axisIn = arrow(0.03);
  scene.add(axisOut, axisIn);

  // Tap dots ride on the gem, so they show where on its surface the taps landed.
  const dotPositions = new Float32Array(DOT_COUNT * 3);
  const dotColors = new Float32Array(DOT_COUNT * 3);
  const dotAges = new Float32Array(DOT_COUNT).fill(Infinity);
  const dotGeometry = new THREE.BufferGeometry();
  const dotPositionAttribute = new THREE.BufferAttribute(dotPositions, 3);
  const dotColorAttribute = new THREE.BufferAttribute(dotColors, 3);
  dotGeometry.setAttribute('position', dotPositionAttribute);
  dotGeometry.setAttribute('color', dotColorAttribute);
  const dots = new THREE.Points(
    dotGeometry,
    new THREE.PointsMaterial({
      size: 0.3,
      map: dotTexture ?? null,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  dots.renderOrder = 10;
  dots.visible = false;
  gem.add(dots);
  let nextDot = 0;
  const dotTint: THREE.Color[] = Array.from({ length: DOT_COUNT }, () => new THREE.Color());

  const lever = new THREE.Vector3();
  const travel = new THREE.Vector3();
  const local = new THREE.Vector3();

  return {
    tap(forces, switches) {
      lever.copy(forces.point).sub(gem.getWorldPosition(local));
      if (switches.arrows) {
        const slot = slots[next];
        next = (next + 1) % ARROW_SLOTS;
        if (slot) {
          slot.age = 0;
          surfaceTravel(forces.push, lever, forces.spinDown, travel).multiplyScalar(switches.scale);
          slot.push.aim(forces.point, travel, forces.tierColor);
          surfaceTravel(forces.jolt, lever, forces.spinDown, travel).multiplyScalar(switches.scale);
          slot.jolt.aim(forces.point, travel, JOLT_COLOR);
          // A thin pointer from the touch to the corner the game took it to mean.
          slot.choice.aim(forces.point, travel.copy(forces.corner).sub(forces.point), forces.cornerColor, 0.6);
        }
      }
      // Each dot is stored in the gem's own space, nudged out so it sits on the surface.
      gem.worldToLocal(local.copy(forces.point)).multiplyScalar(1.03);
      local.toArray(dotPositions, nextDot * 3);
      dotAges[nextDot] = 0;
      dotTint[nextDot]?.set(forces.tierColor);
      nextDot = (nextDot + 1) % DOT_COUNT;
      dotPositionAttribute.needsUpdate = true;
    },

    update(dt, spin, switches) {
      for (const slot of slots) {
        slot.age += dt;
        const fade = switches.arrows ? Math.max(0, 1 - slot.age / ARROW_LIFE) : 0;
        if (fade <= 0) {
          slot.push.visible = slot.jolt.visible = slot.choice.visible = false;
          continue;
        }
        slot.push.opacity = fade;
        slot.jolt.opacity = fade;
        slot.choice.opacity = fade * 0.7;
      }

      const speed = spin.length();
      const showAxis = switches.spinAxis && speed > 0.05;
      axisOut.visible = axisIn.visible = showAxis;
      if (showAxis) {
        gem.getWorldPosition(local);
        // Long enough to poke out of the gem, growing with the spin.
        travel.copy(spin).multiplyScalar((1.5 + Math.min(1, speed * 0.4)) / speed);
        axisOut.aim(local, travel, 0x7fd8ff);
        axisIn.aim(local, travel.negate(), 0x2a6f8f, 0);
      }

      dots.visible = switches.dots;
      if (switches.dots) {
        for (let i = 0; i < DOT_COUNT; i++) {
          const age = (dotAges[i] ?? Infinity) + dt;
          dotAges[i] = age;
          // Bright when fresh, settling to a faint mark that lasts until reused.
          const glow = Number.isFinite(age) ? 0.25 + 0.75 * Math.exp(-age) : 0;
          const tint = dotTint[i];
          if (tint) dotColors.set([tint.r * glow, tint.g * glow, tint.b * glow], i * 3);
        }
        dotColorAttribute.needsUpdate = true;
      }
    },
  };
}
