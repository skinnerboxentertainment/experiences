import * as THREE from 'three';
import {
  ActionMap,
  Gamepads,
  GestureSurface,
  InputSystem,
  Joystick,
  Keyboard,
  Options,
  TouchButton,
  defineOptions,
  latestDevice,
  mountButtonView,
  mountDebugOverlay,
  mountJoystickView,
  mountOptionsPanel,
  toNdc,
  type View,
  type ViewSize,
} from '../../kit/index.js';

function required<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`Demo markup is missing ${selector}`);
  return element;
}

const canvas = required('#scene', HTMLCanvasElement);
const stage = required('#stage', HTMLElement);
const status = required('#status', HTMLElement);
const controlsLayer = required('#controls', HTMLElement);
const optionsButton = required('#options-button', HTMLButtonElement);

const IDLE_COLOR = 0xffb454;
const PICKED_COLOR = 0x5dff9b;
const MOVE_SPEED = 5;
const JUMP_SPEED = 7;
const GRAVITY = 20;
/** Radians of camera turn per CSS pixel dragged, at sensitivity 1. */
const DRAG_LOOK = 0.006;
/** Radians of camera turn per second at full stick deflection, at sensitivity 1. */
const STICK_LOOK = 2.4;
/** Camera distance change per second with a trigger fully pulled. */
const TRIGGER_ZOOM = 8;
const HOME = { yaw: 0.6, pitch: 0.5, distance: 9 };

// ---- Scene ----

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

// ---- Options ----

const options = new Options(
  defineOptions({
    lookSensitivity: {
      type: 'range',
      label: 'Look sensitivity',
      default: 1,
      min: 0.25,
      max: 3,
      step: 0.25,
    },
    invertY: { type: 'toggle', label: 'Invert look up/down', default: false },
    leftHanded: { type: 'toggle', label: 'Left-handed layout', default: false },
    deadZone: {
      type: 'range',
      label: 'Stick dead zone',
      default: 0.15,
      min: 0,
      max: 0.4,
      step: 0.05,
    },
    touchControls: {
      type: 'choice',
      label: 'On-screen controls',
      default: 'auto',
      choices: [
        { value: 'auto', label: 'Automatic' },
        { value: 'always', label: 'Always' },
        { value: 'never', label: 'Never' },
      ],
    },
  }),
  { storageKey: 'touch-demo.controls' },
);

/** Turns the camera by screen-space amounts: +x looks right, +y looks down. */
function look(x: number, y: number): void {
  const sensitivity = options.get('lookSensitivity');
  orbit.yaw -= x * sensitivity;
  const vertical = options.get('invertY') ? -y : y;
  orbit.pitch = clamp(orbit.pitch + vertical * sensitivity, 0.1, 1.4);
}

// ---- Input ----

const input = new InputSystem(canvas);

// The joystick accepts mouse too so the demo can be tried on a desktop. A shipping game
// would usually test `pointer.kind === 'touch'` in the zone.
const joystick = new Joystick({
  deadZone: options.get('deadZone'),
  zone(pointer, view) {
    const onStickSide = options.get('leftHanded')
      ? pointer.x > view.width * 0.6
      : pointer.x < view.width * 0.4;
    return onStickSide && pointer.y > view.height * 0.4;
  },
});
const jump = new TouchButton({
  name: 'jump',
  area: (view) => ({
    x: options.get('leftHanded') ? 90 : view.width - 90,
    y: view.height - 110,
    radius: 56,
  }),
});
const gestures = new GestureSurface({
  onDrag(event) {
    look(event.dx * DRAG_LOOK, event.dy * DRAG_LOOK);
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
const gamepads = new Gamepads({ deadZone: () => options.get('deadZone') });
gamepads.onConnect = (pad) => {
  const name = { xbox: 'Xbox controller', standard: 'Controller', unsupported: 'Unsupported controller' };
  status.textContent = `${name[pad.kind]} connected`;
};
gamepads.onDisconnect = () => {
  status.textContent = 'Controller disconnected';
};

const actions = new ActionMap<'jump' | 'options', 'move' | 'look'>()
  .bindAxis(
    'move',
    () => joystick.value,
    keyboard.axis('KeyA', 'KeyD', 'KeyS', 'KeyW'),
    gamepads.stick('left'),
    gamepads.dpad(),
  )
  .bindAxis('look', gamepads.stick('right'))
  .bindButton('jump', () => jump.read(), keyboard.key('Space'), gamepads.button('a'))
  .bindButton('options', keyboard.key('Escape'), gamepads.button('menu'));
const zoomIn = gamepads.trigger('right');
const zoomOut = gamepads.trigger('left');

// ---- Overlays ----

const controlViews: View[] = [
  mountJoystickView(controlsLayer, joystick),
  mountButtonView(controlsLayer, jump, 'JUMP'),
];
const debugOverlay =
  new URLSearchParams(location.search).has('debug') || location.hash === '#debug'
    ? mountDebugOverlay(stage, input.router)
    : null;
const optionsPanel = mountOptionsPanel(stage, options, 'Control options');
optionsButton.addEventListener('click', () => {
  optionsPanel.toggle();
});

function applyOptions(): void {
  joystick.deadZone = options.get('deadZone');
  const touchAllowed = options.get('touchControls') !== 'never';
  joystick.enabled = touchAllowed;
  jump.enabled = touchAllowed;
}
applyOptions();
options.subscribe(applyOptions);

/** On-screen controls show for touch and mouse players, and hide once a pad or keyboard takes over. */
function touchControlsVisible(): boolean {
  const mode = options.get('touchControls');
  if (mode !== 'auto') return mode === 'always';
  const device = latestDevice({
    pointer: input.router.lastDownTime,
    keyboard: keyboard.lastActiveAt,
    gamepad: gamepads.lastActiveAt,
  });
  return device === null || device === 'pointer';
}

// ---- Loop ----

function resize(view: ViewSize): void {
  const size = renderer.getSize(new THREE.Vector2());
  if (view.height === 0 || (size.x === view.width && size.y === view.height)) return;
  renderer.setSize(view.width, view.height, false);
  camera.aspect = view.width / view.height;
  camera.updateProjectionMatrix();
}

let previous = performance.now();
let fallSpeed = 0;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;
  const view = { width: canvas.clientWidth, height: canvas.clientHeight };

  resize(view);
  input.update(now);
  gamepads.update(now);
  actions.update();

  if (actions.button('options').justPressed) optionsPanel.toggle();

  // Move relative to where the camera is looking.
  const move = actions.axis('move');
  const sin = Math.sin(orbit.yaw);
  const cos = Math.cos(orbit.yaw);
  player.position.x += (cos * move.x - sin * move.y) * MOVE_SPEED * dt;
  player.position.z += (-sin * move.x - cos * move.y) * MOVE_SPEED * dt;

  const stickLook = actions.axis('look');
  look(stickLook.x * STICK_LOOK * dt, -stickLook.y * STICK_LOOK * dt);
  orbit.distance = clamp(orbit.distance + (zoomOut() - zoomIn()) * TRIGGER_ZOOM * dt, 3, 20);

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

  controlsLayer.style.display = touchControlsVisible() ? 'block' : 'none';
  for (const overlay of controlViews) overlay.update(view);
  debugOverlay?.update(view);
  renderer.render(scene, camera);
});

// Lets a dev-server smoke test read game state from the console.
if (import.meta.env.DEV) {
  Object.assign(window, {
    demo: { orbit, player, camera, joystick, jump, targets, input, gamepads, options, optionsPanel },
  });
}
