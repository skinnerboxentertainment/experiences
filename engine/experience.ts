import * as THREE from 'three';
import {
  ActionMap,
  Gamepads,
  InputSystem,
  Keyboard,
  Options,
  mountButtonView,
  mountDPadView,
  mountDebugOverlay,
  mountJoystickView,
  mountOptionsPanel,
  safeLocalStorage,
  type OptionSchema,
  toNdc,
  type OptionsPanel,
  type View,
  type ViewSize,
} from '../kit/index.js';
import { Audio, vibrate, type BellTone, type Drone, type DroneSettings, type PlayOptions, type SoundName } from './audio.js';
import { BeatClock } from './beat.js';
import type { Resonator, ResonatorSettings } from './resonator.js';
import { CollisionWorld } from './collision.js';
import { CONTROL_OPTIONS, motionReduced, type ControlOptions } from './control-options.js';
import { Controls, type ControlsConfig } from './controls.js';
import { GameFlow, type FlowConfig } from './flow.js';
import { FlowView } from './flow-view.js';
import { HintsView, controlHints, stickRingCentre } from './hints.js';
import { Hud, type HudSheet } from './hud.js';
import { tuningForkIcon } from './icons.js';
import { Particles, type BurstOptions } from './particles.js';
import { Popups, type PopupOptions } from './popups.js';
import {
  OrbitRig,
  TopDownRig,
  type OrbitRigConfig,
  type Rig,
  type TopDownRigConfig,
} from './rigs.js';
import { createSave, type Save, type SaveData } from './save.js';
import { Shake } from './shake.js';
import { injectStyles } from './styles.js';
import { TipQueue, tuningUnlocked } from './tips.js';
import { Tweens } from './tween.js';
import type { ZzfxParams } from './zzfx.js';

/** Longest step handed to game logic, so a stalled tab does not teleport things. */
const MAX_FRAME_SECONDS = 0.05;
const AUTOSAVE_SECONDS = 10;
/** Natural-log zoom per unit of mouse-wheel delta. */
const WHEEL_ZOOM = 0.001;
/** First-run hints stay at least this long, and at most the longer time without input. */
const HINT_MIN_SECONDS = 1.5;
const HINT_MAX_SECONDS = 7;
/** Milliseconds after a screen change before a held button can press the new screen's button. */
const CONFIRM_GUARD_MS = 600;

export interface ExperienceConfig {
  /** Prefix for everything this experience stores in the browser. Use the folder's slug. */
  readonly storageKey: string;
  /** Scene background colour. Default 0x101418. */
  readonly background?: number;
  /** Vertical field of view in degrees. Default 55. */
  readonly fov?: number;
  /** Element to build the experience in. Default `document.body`. */
  readonly mount?: HTMLElement;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * A running three.js experience with its page, input, options, HUD, sound and frame
 * loop already assembled. Add objects to `scene`, choose a control scheme and a camera
 * rig, register per-frame logic with `onUpdate`, then call `start`.
 */
export class Experience {
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly input: InputSystem;
  readonly keyboard = new Keyboard();
  readonly gamepads: Gamepads;
  /** The player's settings, saved in the browser. */
  readonly options: ControlOptions;
  readonly hud: Hud;
  readonly optionsPanel: OptionsPanel;
  readonly audio: Audio;
  /** The music's tempo and beat count, on `musicTime()`. Change it with `beat.setBpm(bpm, app.musicTime())`. */
  readonly beat = new BeatClock();
  private motionQuery: MediaQueryList | null | undefined;
  private musicSource: 'page' | 'audio' = 'page';
  private lastAudioTime = 0;
  /** Animations that run with game time and pause with the game. */
  readonly tweens = new Tweens();
  readonly shake = new Shake();
  private readonly controlsLayer: HTMLElement;
  private readonly systemActions: ActionMap<'menu' | 'confirm'>;
  private readonly debugOverlay: View | null;
  private readonly storageKey: string;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pickPoint = new THREE.Vector2();
  private readonly size = new THREE.Vector2();
  private readonly updaters = new Set<(dt: number, now: number) => void>();
  private readonly rigs: Rig[] = [];
  private readonly saves: Save<SaveData>[] = [];
  private readonly controlViews: View[] = [];
  private scheme: Controls | null = null;
  private particleSystem: Particles | null = null;
  private popupLayer: Popups | null = null;
  private gameFlow: GameFlow | null = null;
  private flowChangedAt = 0;
  private readonly hints: HintsView;
  private hintsState: 'pending' | 'showing' | 'done' = 'pending';
  private readonly tips: TipQueue;
  private hintSeconds = 0;
  private hintActed = false;
  private readySent = false;
  private previous = 0;
  private sinceSave = 0;

  constructor(config: ExperienceConfig) {
    injectStyles();
    this.storageKey = config.storageKey;

    this.stage = document.createElement('div');
    this.stage.className = 'xp-stage';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'xp-canvas';
    this.controlsLayer = document.createElement('div');
    this.controlsLayer.className = 'xp-layer';
    this.stage.append(this.canvas, this.controlsLayer);
    (config.mount ?? document.body).append(this.stage);
    this.hud = new Hud(this.stage);

    // `?smoke` keeps the last frame readable so the automated render check can inspect it.
    const smoke = new URLSearchParams(location.search).has('smoke');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      preserveDrawingBuffer: smoke,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(config.background ?? 0x101418);
    this.camera = new THREE.PerspectiveCamera(config.fov ?? 55, 1, 0.1, 500);

    this.input = new InputSystem(this.canvas);
    const options: ControlOptions = new Options(CONTROL_OPTIONS, {
      storageKey: `${config.storageKey}.controls`,
    });
    this.options = options;
    this.audio = new Audio({
      enabled: () => options.get('sound'),
      volume: () => options.get('volume'),
      music: () => options.get('music'),
      delay: () => options.get('soundDelay'),
    });
    options.subscribe(() => {
      this.audio.applyLevel();
    });
    this.gamepads = new Gamepads({ deadZone: () => options.get('deadZone') });
    this.gamepads.onConnect = (pad) => {
      const name = { xbox: 'Xbox controller', standard: 'Controller', unsupported: 'Unsupported controller' };
      this.hud.toast(`${name[pad.kind]} connected`);
    };
    this.gamepads.onDisconnect = () => {
      this.hud.toast('Controller disconnected');
    };
    this.systemActions = new ActionMap<'menu' | 'confirm'>()
      .bindButton('menu', this.keyboard.key('Escape'), this.gamepads.button('menu'))
      .bindButton(
        'confirm',
        this.keyboard.key('Enter'),
        this.keyboard.key('Space'),
        this.gamepads.button('a'),
      );

    const gear = document.createElement('button');
    gear.type = 'button';
    gear.className = 'xp-gear';
    gear.textContent = '⚙';
    gear.setAttribute('aria-label', 'Options');
    this.stage.append(gear);
    this.optionsPanel = mountOptionsPanel(this.stage, options, 'Options');
    gear.addEventListener('click', () => {
      this.toggleOptions();
    });

    this.hints = new HintsView(this.stage);
    this.tips = new TipQueue({
      has: (key) => readFlag(`${config.storageKey}.tip.${key}`),
      add: (key) => {
        writeFlag(`${config.storageKey}.tip.${key}`);
      },
    });
    if (readFlag(`${config.storageKey}.hints`)) this.hintsState = 'done';

    const debug = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
    this.debugOverlay = debug ? mountDebugOverlay(this.stage, this.input.router) : null;

    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('visibilitychange', this.onVisibility);
    // Browsers only allow audio to start inside a user gesture.
    for (const type of ['pointerdown', 'touchend', 'keydown'] as const) {
      window.addEventListener(type, this.onGesture, { capture: true });
    }
  }

  /** Size of the drawing area in CSS pixels. */
  get view(): ViewSize {
    return { width: this.canvas.clientWidth, height: this.canvas.clientHeight };
  }

  /** Particle bursts, created on first use. */
  get particles(): Particles {
    this.particleSystem ??= new Particles(this.scene);
    return this.particleSystem;
  }

  /** Sets up the control scheme. Call once. */
  controls(config: ControlsConfig = {}): Controls {
    if (this.scheme) throw new Error('controls() was already called for this experience');
    const scheme = new Controls(
      {
        router: this.input.router,
        keyboard: this.keyboard,
        gamepads: this.gamepads,
        options: this.options,
      },
      config,
    );
    for (const stick of [scheme.moveStick, scheme.aimStick]) {
      if (stick) this.controlViews.push(mountJoystickView(this.controlsLayer, stick));
    }
    if (scheme.dpad) this.controlViews.push(mountDPadView(this.controlsLayer, scheme.dpad));
    for (const { config: button, button: touch } of scheme.touchButtons) {
      this.controlViews.push(mountButtonView(this.controlsLayer, touch, button.label));
    }
    this.scheme = scheme;
    return scheme;
  }

  /**
   * Adds the title, pause and game-over screens, a score readout and a saved best
   * score. While a flow exists, `onUpdate` callbacks, tweens and particles only run
   * during play. Call once.
   */
  flow(config: FlowConfig): GameFlow {
    if (this.gameFlow) throw new Error('flow() was already called for this experience');
    const flow = new GameFlow(config, `${this.storageKey}.best`);
    const view = new FlowView(flow, this.hud);
    // Under the gear button and options panel, so options stay reachable from every screen.
    this.hud.root.after(view.root);
    flow.onChange(() => {
      this.flowChangedAt = performance.now();
    });
    this.gameFlow = flow;
    return flow;
  }

  /** A camera that circles `target`; updated automatically after game logic each frame. */
  orbitRig(config: OrbitRigConfig): OrbitRig {
    const rig = new OrbitRig(this.camera, config);
    this.rigs.push(rig);
    return rig;
  }

  /** A camera that looks down on `target`; updated automatically after game logic each frame. */
  topDownRig(config: TopDownRigConfig): TopDownRig {
    const rig = new TopDownRig(this.camera, config);
    this.rigs.push(rig);
    return rig;
  }

  /** Level geometry to collide with, built from these objects' meshes. */
  collision(...objects: THREE.Object3D[]): CollisionWorld {
    return new CollisionWorld(objects);
  }

  /**
   * Game state that survives a reload. It is stored every few seconds and whenever the
   * page is hidden; call `save()` on the result after anything that must not be lost.
   */
  save<T extends SaveData>(defaults: T): Save<T> {
    const save = createSave(`${this.storageKey}.save`, defaults);
    this.saves.push(save);
    return save;
  }

  /** Plays a sound effect by name (see `SOUNDS`) or ZzFX parameters. */
  sound(sound: SoundName | ZzfxParams, options?: PlayOptions): void {
    this.audio.play(sound, options);
  }

  /** Strikes a singing-bowl bell at `freq` hertz; see `BellTone` for its colour. */
  bell(freq: number, tone: BellTone, options?: Omit<PlayOptions, 'pitch'>): void {
    this.audio.bell(freq, tone, options);
  }

  /** Starts a held tone of two voices that beat against each other; glide it with `set`. */
  drone(settings: DroneSettings): Drone {
    return this.audio.drone(settings);
  }

  /** A struck body that keeps ringing, so strikes add up (see `Resonator`). */
  resonator(settings: ResonatorSettings): Resonator {
    return this.audio.resonator(settings);
  }

  /**
   * Seconds on the clock music keeps time to: when sound now playing reaches the
   * player's ears. Before sound is unlocked it follows the page clock, so beats still
   * advance; it switches to the audio clock once sound starts.
   */
  musicTime(): number {
    const heard = this.audio.heardTime();
    const page = performance.now() / 1000;
    const source = heard === null ? 'page' : 'audio';
    const time = heard ?? page;
    if (source !== this.musicSource) {
      // Carry the beat count across the change of clock, so the beat never jumps.
      this.beat.rebase(this.musicSource === 'page' ? page : this.lastAudioTime, time);
      this.musicSource = source;
    }
    if (heard !== null) this.lastAudioTime = heard;
    return time;
  }

  /** Vibrates on phones that support it (Android), unless the player turned it off. */
  vibrate(pattern: number | readonly number[] = 20): void {
    if (this.options.get('vibration')) vibrate(pattern);
  }

  /** Sprays particles from a point. */
  burst(at: THREE.Vector3, options?: BurstOptions): void {
    this.particles.burst(at, options);
  }

  /** Floating text at a point in the world, such as "+10". */
  popup(text: string, at: THREE.Vector3, options?: PopupOptions): void {
    this.popupLayer ??= new Popups(this.stage);
    this.popupLayer.show(text, at, options);
  }

  /** Runs `update` every frame with the step in seconds. Returns a function that stops it. */
  onUpdate(update: (dt: number, now: number) => void): () => void {
    this.updaters.add(update);
    return () => {
      this.updaters.delete(update);
    };
  }

  /** The nearest of `objects` (or their descendants) under a screen point such as a tap, or null. */
  pick(point: ScreenPoint, objects: readonly THREE.Object3D[]): THREE.Intersection | null {
    const ndc = toNdc(point.x, point.y, this.view);
    this.pickPoint.set(ndc.x, ndc.y);
    this.raycaster.setFromCamera(this.pickPoint, this.camera);
    return this.raycaster.intersectObjects([...objects], true)[0] ?? null;
  }

  start(): void {
    this.previous = performance.now();
    this.renderer.setAnimationLoop(this.frame);
  }

  /**
   * True when motion should be toned down: the player chose Reduced, or left Motion on
   * Follow device and the device asks for reduced motion. Screen shake is then off;
   * experiences should also calm their own camera moves, flashes and fast effects.
   */
  get reducedMotion(): boolean {
    this.motionQuery ??= typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    return motionReduced(this.options.get('motion'), this.motionQuery?.matches ?? false);
  }

  /**
   * Feel, flow and juice settings for this experience, described by a schema like the
   * options': saved per experience, listed under their `group` headings in a Tuning
   * panel that the gear's options open (marked with a tuning fork), and adjustable
   * live while playing. `?tune=key=value,...` in the address applies overrides, and
   * `?tune=reset` restores the defaults; both are saved like any change.
   */
  tuning<const S extends OptionSchema>(schema: S, title = 'Tuning'): Options<S> {
    const tuning = new Options(schema, { storageKey: `${this.storageKey}.tuning` });
    const overrides = new URLSearchParams(location.search).get('tune');
    if (overrides) tuning.applyOverrides(overrides);
    const panel = mountOptionsPanel(this.stage, tuning, title);
    // Players never need Tuning: its row appears once `?tune` has been in the address.
    const unlockKey = `${this.storageKey}.tuning.unlocked`;
    const unlock = tuningUnlocked(location.search, readFlag(unlockKey));
    if (unlock.remember) writeFlag(unlockKey);
    else clearFlag(unlockKey);
    if (!unlock.show) return tuning;
    this.optionsPanel.addLink(
      title,
      () => {
        this.optionsPanel.close();
        this.gameFlow?.resume();
        panel.open();
      },
      tuningForkIcon(),
    );
    return tuning;
  }

  /**
   * Teaches one thing, once: a tip card shows low on the screen for a few seconds, the
   * first time each `key` is asked for. Ask at the moment the lesson applies; tips asked
   * for together queue up, and wait while play is paused or control hints are showing.
   * Returns false if the player has had this tip before.
   */
  tip(key: string, text: string): boolean {
    return this.tips.show(key, text);
  }

  /** Takes down a tip early, as when the player has just done what it asked. */
  dismissTip(key?: string): void {
    this.tips.dismiss(key);
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.saveAll();
    this.canvas.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('visibilitychange', this.onVisibility);
    for (const type of ['pointerdown', 'touchend', 'keydown'] as const) {
      window.removeEventListener(type, this.onGesture, { capture: true });
    }
    this.scheme?.dispose();
    this.input.dispose();
    this.keyboard.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.stage.remove();
  }

  private readonly frame = (): void => {
    const now = performance.now();
    const dt = Math.min((now - this.previous) / 1000, MAX_FRAME_SECONDS);
    this.previous = now;
    const view = this.view;
    this.resize(view);
    this.shake.remove(this.camera);
    this.shake.scale = this.reducedMotion ? 0 : 1;

    this.input.update(now);
    this.gamepads.update(now);
    this.systemActions.update();
    if (this.systemActions.button('menu').justPressed) this.toggleOptions();
    this.scheme?.update(dt);

    const flow = this.gameFlow;
    if (
      flow &&
      !flow.playing &&
      !this.optionsPanel.isOpen &&
      now - this.flowChangedAt >= CONFIRM_GUARD_MS &&
      this.systemActions.button('confirm').justPressed
    ) {
      flow.confirm();
    }

    this.updateHints(dt, view, !flow || flow.playing);
    // Tips wait for play, and for the control hints to finish, so one card shows at a time.
    this.hud.setTip(
      this.tips.update(dt, (flow !== null && !flow.playing) || this.optionsPanel.isOpen || this.hintsState === 'showing'),
    );

    if (!flow || flow.playing) {
      this.tweens.update(dt);
      for (const update of [...this.updaters]) update(dt, now);
      this.particleSystem?.update(dt);
    }
    for (const rig of this.rigs) rig.update(dt);
    this.shake.apply(this.camera, dt);
    this.popupLayer?.update(dt, this.camera, view);

    const touchVisible = (this.scheme?.touchVisible ?? false) && (!flow || flow.playing);
    this.controlsLayer.style.display = touchVisible ? 'block' : 'none';
    for (const overlay of this.controlViews) overlay.update(view);
    this.debugOverlay?.update(view);
    this.renderer.render(this.scene, this.camera);
    if (!this.readySent) {
      // Tells the page's loading screen (added at build time) that the first frame is up.
      this.readySent = true;
      document.dispatchEvent(new Event('xp:ready'));
    }

    this.sinceSave += dt;
    if (this.sinceSave >= AUTOSAVE_SECONDS) this.saveAll();
  };

  /** Shows the control hints once per experience, during play, until the player gets going. */
  private updateHints(dt: number, view: ViewSize, playing: boolean): void {
    const scheme = this.scheme;
    if (this.hintsState === 'done' || !scheme) return;
    if (!playing || this.optionsPanel.isOpen) {
      if (this.hintsState === 'showing') this.hints.hide();
      return;
    }
    this.hintsState = 'showing';
    this.hintSeconds += dt;
    if (scheme.acted) this.hintActed = true;
    if (this.hintSeconds >= HINT_MAX_SECONDS || (this.hintActed && this.hintSeconds >= HINT_MIN_SECONDS)) {
      this.hints.hide();
      this.hintsState = 'done';
      writeFlag(`${this.storageKey}.hints`);
      return;
    }
    const device = scheme.device;
    const leftHanded = this.options.get('leftHanded');
    const rings: { x: number; y: number; label: string }[] = [];
    if (device === 'touch' && scheme.touchVisible) {
      if (scheme.moveStick) {
        rings.push({ ...stickRingCentre(view, leftHanded ? 'right' : 'left'), label: 'Move' });
      }
      if (scheme.aimStick) {
        rings.push({ ...stickRingCentre(view, leftHanded ? 'left' : 'right'), label: 'Aim' });
      }
    }
    this.hints.show(controlHints(scheme.config, device, leftHanded), rings);
  }

  /**
   * A sheet opened from the options panel (the gear) rather than a tab in the bottom bar:
   * for tuning and other settings players rarely need, kept out of the way but always
   * reachable. Opening it closes the options panel and carries on the game. Both the row
   * and the sheet carry a tuning-fork icon.
   */
  settingsSheet(title: string): HudSheet {
    const sheet = this.hud.sheet(title, { tab: false, icon: tuningForkIcon() });
    this.optionsPanel.addLink(
      title,
      () => {
        this.optionsPanel.close();
        this.gameFlow?.resume();
        sheet.open();
      },
      tuningForkIcon(),
    );
    return sheet;
  }

  private toggleOptions(): void {
    this.optionsPanel.toggle();
    if (this.optionsPanel.isOpen) this.gameFlow?.pause();
  }

  private resize(view: ViewSize): void {
    this.renderer.getSize(this.size);
    if (view.height === 0 || (this.size.x === view.width && this.size.y === view.height)) return;
    this.renderer.setSize(view.width, view.height, false);
    this.camera.aspect = view.width / view.height;
    this.camera.updateProjectionMatrix();
  }

  private saveAll(): void {
    this.sinceSave = 0;
    for (const save of this.saves) save.save();
  }

  private readonly onGesture = (): void => {
    this.audio.unlock();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.scheme?.addZoom(Math.exp(-event.deltaY * WHEEL_ZOOM));
  };

  private readonly onVisibility = (): void => {
    const hidden = document.visibilityState === 'hidden';
    this.audio.setHidden(hidden);
    if (hidden) {
      this.saveAll();
      this.gameFlow?.pause();
    }
  };
}

function readFlag(key: string): boolean {
  try {
    return safeLocalStorage()?.getItem(key) === '1';
  } catch {
    return false;
  }
}

function clearFlag(key: string): void {
  try {
    safeLocalStorage()?.setItem(key, '0');
  } catch {
    // Storage refused: nothing was remembered either.
  }
}

function writeFlag(key: string): void {
  try {
    safeLocalStorage()?.setItem(key, '1');
  } catch {
    // Storage refused: the hints will show again next visit.
  }
}

export function createExperience(config: ExperienceConfig): Experience {
  return new Experience(config);
}
