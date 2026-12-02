import * as THREE from 'three';
import {
  ActionMap,
  GestureSurface,
  InputSystem,
  Joystick,
  Keyboard,
  TouchButton,
  gamepadButton,
  gamepadStick,
  mountButtonView,
  mountDebugOverlay,
  mountJoystickView,
  toNdc,
  type View,
} from '../../kit/index.js';

function required<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`Demo markup is missing ${selector}`);
  return element;
}

const canvas = required('#scene', HTMLCanvasElement);
const stage = required('#stage', HTMLElement);
const status = required('#status', HTMLElement);

const IDLE_COLOR = 0xffb454;
const PICKED_COLOR = 0x5dff9b;
const MOVE_SPEED = 5;
const JUMP_SPEED = 7;
const GRAVITY = 20;
const LOOK_SPEED = 0.006;
const HOME = { yaw: 0.6, pitch: 0.5, distance: 9 };

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101418);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.5));
scene.add(new THREE.GridHelper(40, 40, 0x44556a, 0x2a3442));

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

const player = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x4cc2ff }),
);
player.position.y = 0.5;
scene.add(player);

const targets: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
for (let i = 0; i < 8; i++) {
  const angle = (i / 8) * Math.PI * 2;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 24, 16),
    new THREE.MeshStandardMaterial({ color: IDLE_COLOR }),
  );
  sphere.position.set(Math.cos(angle) * 6, 0.6, Math.sin(angle) * 6);
  sphere.name = `sphere ${i + 1}`;
  scene.add(sphere);
  targets.push(sphere);
}

const orbit = { ...HOME };
const raycaster = new THREE.Raycaster();
const pickPoint = new THREE.Vector2();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pick(x: number, y: number): void {
  const ndc = toNdc(x, y, { width: canvas.clientWidth, height: canvas.clientHeight });
  pickPoint.set(ndc.x, ndc.y);
  raycaster.setFromCamera(pickPoint, camera);
  const hit = targets.find((target) => raycaster.intersectObject(target, false).length > 0);
  if (!hit) {
    status.textContent = 'Tap: nothing there';
    return;
  }
  const picked = hit.material.color.getHex() === PICKED_COLOR;
  hit.material.color.setHex(picked ? IDLE_COLOR : PICKED_COLOR);
  status.textContent = `Tap: ${hit.name}`;
}

const input = new InputSystem(canvas);

// The joystick accepts mouse too so the demo can be tried on a desktop. A shipping game
// would usually test `pointer.kind === 'touch'` in the zone.
const joystick = new Joystick({
  zone: (pointer, view) => pointer.x < view.width * 0.4 && pointer.y > view.height * 0.4,
});
const jump = new TouchButton({
  name: 'jump',
  area: (view) => ({ x: view.width - 90, y: view.height - 110, radius: 56 }),
});
const gestures = new GestureSurface({
  onDrag(event) {
    orbit.yaw -= event.dx * LOOK_SPEED;
    orbit.pitch = clamp(orbit.pitch + event.dy * LOOK_SPEED, 0.1, 1.4);
  },
  onPinch(event) {
    orbit.distance = clamp(orbit.distance / event.scale, 3, 20);
    orbit.yaw -= event.rotation;
  },
  onTap(event) {
    if (event.count === 2) {
      Object.assign(orbit, HOME);
      status.textContent = 'Double-tap: camera reset';
      return;
    }
    pick(event.x, event.y);
  },
  onLongPress() {
    status.textContent = 'Long-press';
  },
});
input.router.add(joystick, 10);
input.router.add(jump, 10);
input.router.add(gestures, 0);

const keyboard = new Keyboard();
const actions = new ActionMap<'jump', 'move'>()
  .bindAxis(
    'move',
    () => joystick.value,
    keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW'),
    gamepadStick('left'),
  )
  .bindButton('jump', () => jump.read(), keyboard.key('Space'), gamepadButton(0));

const views: View[] = [mountJoystickView(stage, joystick), mountButtonView(stage, jump, 'JUMP')];
if (new URLSearchParams(location.search).has('debug') || location.hash === '#debug') {
  views.push(mountDebugOverlay(stage, input.router));
}

function resize(): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const size = renderer.getSize(new THREE.Vector2());
  if (height === 0 || (size.x === width && size.y === height)) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

let previous = performance.now();
let fallSpeed = 0;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;

  resize();
  input.update(now);
  actions.update();

  // Move relative to where the camera is looking.
  const move = actions.axis('move');
  const sin = Math.sin(orbit.yaw);
  const cos = Math.cos(orbit.yaw);
  player.position.x += (cos * move.x - sin * move.y) * MOVE_SPEED * dt;
  player.position.z += (-sin * move.x - cos * move.y) * MOVE_SPEED * dt;

  const grounded = player.position.y <= 0.5;
  if (grounded && actions.button('jump').justPressed) fallSpeed = JUMP_SPEED;
  else if (!grounded) fallSpeed -= GRAVITY * dt;
  player.position.y = Math.max(0.5, player.position.y + fallSpeed * dt);
  if (player.position.y === 0.5 && fallSpeed < 0) fallSpeed = 0;

  const flat = Math.cos(orbit.pitch) * orbit.distance;
  camera.position.set(
    player.position.x + sin * flat,
    player.position.y + Math.sin(orbit.pitch) * orbit.distance,
    player.position.z + cos * flat,
  );
  camera.lookAt(player.position);

  const view = { width: canvas.clientWidth, height: canvas.clientHeight };
  for (const overlay of views) overlay.update(view);
  renderer.render(scene, camera);
});

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) {
  Object.assign(window, { demo: { orbit, player, camera, joystick, jump, targets, input } });
}
