import type { Vec2, ViewSize } from './types.js';

/**
 * Radial dead zone: returns zero inside `deadZone`, then rescales so the output grows
 * from 0 at the dead-zone edge to length 1 at full deflection. `deadZone` must be below 1.
 */
export function applyDeadZone(x: number, y: number, deadZone: number): Vec2 {
  const length = Math.hypot(x, y);
  if (length === 0 || length <= deadZone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (length - deadZone) / (1 - deadZone));
  return { x: (x / length) * scaled, y: (y / length) * scaled };
}

/** Surface-local CSS pixels to normalized device coordinates (x right, y up, both -1..1). */
export function toNdc(x: number, y: number, view: ViewSize): Vec2 {
  return { x: (x / view.width) * 2 - 1, y: 1 - (y / view.height) * 2 };
}
