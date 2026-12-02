import * as THREE from 'three';
import type { ViewSize } from '../kit/index.js';

export interface PopupOptions {
  /** CSS colour. Default white. */
  readonly color?: string;
  /** Seconds on screen. Default 0.9. */
  readonly life?: number;
  /** Font size in CSS pixels. Default 22. */
  readonly size?: number;
}

interface Popup {
  readonly element: HTMLElement;
  readonly at: THREE.Vector3;
  readonly life: number;
  age: number;
}

const MAX_POPUPS = 32;
/** How far a popup rises over its life, in CSS pixels. */
const RISE = 48;
const _projected = new THREE.Vector3();

/** Floating text anchored to points in the 3D world: damage numbers, "+10", "MISS". */
export class Popups {
  private readonly layer: HTMLElement;
  private readonly active: Popup[] = [];

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'xp-popups';
    parent.append(this.layer);
  }

  show(text: string, at: THREE.Vector3, options: PopupOptions = {}): void {
    const element = document.createElement('div');
    element.className = 'xp-popup';
    element.textContent = text;
    element.style.color = options.color ?? '#ffffff';
    element.style.fontSize = `${options.size ?? 22}px`;
    this.layer.append(element);
    this.active.push({ element, at: at.clone(), life: options.life ?? 0.9, age: 0 });
    while (this.active.length > MAX_POPUPS) this.active.shift()?.element.remove();
  }

  update(dt: number, camera: THREE.Camera, view: ViewSize): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const popup = this.active[i];
      if (!popup) continue;
      popup.age += dt;
      const progress = popup.age / popup.life;
      _projected.copy(popup.at).project(camera);
      if (progress >= 1 || _projected.z > 1) {
        popup.element.remove();
        this.active.splice(i, 1);
        continue;
      }
      const x = ((_projected.x + 1) / 2) * view.width;
      const y = ((1 - _projected.y) / 2) * view.height - RISE * (1 - (1 - progress) ** 2);
      const scale = progress < 0.15 ? 0.6 + (progress / 0.15) * 0.4 : 1;
      popup.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
      popup.element.style.opacity = String(progress < 0.6 ? 1 : 1 - (progress - 0.6) / 0.4);
    }
  }

  clear(): void {
    for (const popup of this.active) popup.element.remove();
    this.active.length = 0;
  }
}
