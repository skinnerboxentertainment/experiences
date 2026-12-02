import { describe, expect, it } from 'vitest';
import { ActionMap, GestureSurface, Joystick, Router, TouchButton, type Frame } from '../kit/index.js';
import { frame, raw } from './helpers.js';

/** A small but complete game input setup that logs everything the game would observe. */
function play(frames: readonly Frame[]): string[] {
  const log: string[] = [];
  const router = new Router();
  const joystick = new Joystick({ zone: (pointer, view) => pointer.x < view.width * 0.4 });
  const jump = new TouchButton({ area: (view) => ({ x: view.width - 80, y: view.height - 80, radius: 50 }) });
  router.add(joystick, 10);
  router.add(jump, 10);
  router.add(
    new GestureSurface({
      onTap: (e) => log.push(`tap ${e.x},${e.y} x${e.count}`),
      onLongPress: () => log.push('long'),
      onDrag: (e) => log.push(`drag ${e.dx},${e.dy}`),
      onDragEnd: (e) => log.push(`end ${e.vx.toFixed(3)},${e.vy.toFixed(3)}`),
      onPinch: (e) => log.push(`pinch ${e.scale.toFixed(3)}`),
    }),
    0,
  );
  const actions = new ActionMap<'jump', 'move'>()
    .bindAxis('move', () => joystick.value)
    .bindButton('jump', () => jump.read());

  for (const f of frames) {
    router.step(f);
    actions.update();
    const move = actions.axis('move');
    const button = actions.button('jump');
    log.push(`f${f.now} move ${move.x.toFixed(3)},${move.y.toFixed(3)} jump ${button.pressed}/${button.justPressed}`);
  }
  return log;
}

const SESSION: readonly Frame[] = [
  frame(0, raw('down', 1, 100, 400, 0)),
  frame(16, raw('move', 1, 140, 380, 12), raw('down', 2, 500, 200, 14)),
  frame(32, raw('move', 2, 540, 220, 30), raw('down', 3, 720, 520, 31), raw('up', 3, 720, 520, 32)),
  frame(48, raw('down', 4, 600, 300, 40), raw('move', 4, 650, 300, 46)),
  frame(64, raw('up', 2, 540, 220, 60), raw('up', 4, 650, 300, 62), raw('cancel', 1, 140, 380, 63)),
  frame(80, raw('down', 5, 500, 100, 70), raw('up', 5, 500, 100, 78)),
];

describe('replay', () => {
  it('exercises joystick, button, drag, pinch and tap in one session', () => {
    const log = play(SESSION).join('\n');
    expect(log).toContain('drag 40,20');
    expect(log).toContain('jump true/true');
    expect(log).toContain('pinch');
    expect(log).toContain('tap 500,100 x1');
    expect(log).toMatch(/f16 move 0\.\d+,0\.\d+/);
    expect(log).toContain('f64 move 0.000,0.000');
  });

  it('produces identical output when the same frames are played again', () => {
    expect(play(SESSION)).toEqual(play(SESSION));
  });

  it('produces identical output from frames that went through JSON', () => {
    const restored = JSON.parse(JSON.stringify(SESSION)) as Frame[];
    expect(play(restored)).toEqual(play(SESSION));
  });
});
