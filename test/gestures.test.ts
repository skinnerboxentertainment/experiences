import { describe, expect, it } from 'vitest';
import { GestureSurface, Router, swipeDirection, type GestureOptions } from '../kit/index.js';
import { frame, raw } from './helpers.js';

function setup(overrides: GestureOptions = {}): { router: Router; log: string[] } {
  const log: string[] = [];
  const router = new Router();
  router.add(
    new GestureSurface({
      onTap: (e) => log.push(`tap ${e.x},${e.y} x${e.count}`),
      onLongPress: (e) => log.push(`long ${e.x},${e.y}`),
      onDragStart: (e) => log.push(`start ${e.x},${e.y}`),
      onDrag: (e) => log.push(`drag ${e.dx},${e.dy}`),
      onDragEnd: (e) => log.push(`end ${e.cancelled ? 'cancelled' : 'released'}`),
      onPinch: (e) =>
        log.push(`pinch s${e.scale.toFixed(2)} r${e.rotation.toFixed(2)} d${e.dx},${e.dy}`),
      ...overrides,
    }),
  );
  return { router, log };
}

describe('GestureSurface', () => {
  it('fires a tap for a short press that stays put', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('up', 1, 103, 100, 100)));
    expect(log).toEqual(['tap 103,100 x1']);
  });

  it('reports when the finger landed, not when it lifted', () => {
    const times: number[] = [];
    const { router } = setup({ onTap: (e) => times.push(e.downTime) });
    router.step(frame(0, raw('down', 1, 100, 100, 40)));
    router.step(frame(200, raw('up', 1, 100, 100, 190)));
    expect(times).toEqual([40]);
  });

  it('does not fire a tap when the press outlasts tapMaxMs', () => {
    const { router, log } = setup({ longPressMs: 10_000 });
    router.step(frame(0, raw('down', 1, 100, 100, 0)));
    router.step(frame(300, raw('up', 1, 100, 100, 300)));
    expect(log).toEqual([]);
  });

  it('counts consecutive nearby taps', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('up', 1, 100, 100, 80)));
    router.step(frame(200, raw('down', 2, 110, 100, 200), raw('up', 2, 110, 100, 260)));
    expect(log).toEqual(['tap 100,100 x1', 'tap 110,100 x2']);
  });

  it('restarts the count when the next tap is late or far away', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('up', 1, 100, 100, 80)));
    router.step(frame(600, raw('down', 2, 100, 100, 600), raw('up', 2, 100, 100, 660)));
    router.step(frame(700, raw('down', 3, 400, 100, 700), raw('up', 3, 400, 100, 760)));
    expect(log).toEqual(['tap 100,100 x1', 'tap 100,100 x1', 'tap 400,100 x1']);
  });

  it('fires one long-press and then neither taps nor drags', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0)));
    router.step(frame(499));
    expect(log).toEqual([]);
    router.step(frame(500));
    router.step(frame(516));
    router.step(frame(600, raw('move', 1, 200, 100, 600), raw('up', 1, 200, 100, 610)));
    expect(log).toEqual(['long 100,100']);
  });

  it('with dragAfterLongPress, lets a press that has fired a long-press still drag', () => {
    const { router, log } = setup({ dragAfterLongPress: true });
    router.step(frame(0, raw('down', 1, 100, 100, 0)));
    router.step(frame(500));
    router.step(frame(600, raw('move', 1, 105, 100, 600)));
    router.step(frame(616, raw('move', 1, 130, 100, 616), raw('up', 1, 130, 100, 632)));
    expect(log).toEqual(['long 100,100', 'start 100,100', 'drag 30,0', 'end released']);
  });

  it('with dragAfterLongPress, fires no tap when a held press lifts without moving', () => {
    const { router, log } = setup({ dragAfterLongPress: true });
    router.step(frame(0, raw('down', 1, 100, 100, 0)));
    router.step(frame(500));
    router.step(frame(700, raw('up', 1, 100, 100, 700)));
    router.step(frame(800, raw('down', 2, 100, 100, 800), raw('up', 2, 100, 100, 850)));
    expect(log).toEqual(['long 100,100', 'tap 100,100 x1']);
  });

  it('turns movement past the slop into a drag that loses none of the travel', () => {
    const { router, log } = setup();
    router.step(
      frame(
        0,
        raw('down', 1, 100, 100, 0),
        raw('move', 1, 105, 100, 16),
        raw('move', 1, 120, 100, 32),
        raw('move', 1, 130, 105, 48),
        raw('up', 1, 130, 105, 64),
      ),
    );
    expect(log).toEqual(['start 100,100', 'drag 20,0', 'drag 10,5', 'end released']);
  });

  it('ends a drag as cancelled on a system cancel', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('move', 1, 150, 100, 16)));
    router.step(frame(32, raw('cancel', 1, 150, 100, 32)));
    expect(log).toEqual(['start 100,100', 'drag 50,0', 'end cancelled']);
  });

  it('does not tap when a press is cancelled', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('cancel', 1, 100, 100, 50)));
    expect(log).toEqual([]);
  });

  it('reports pinch scale, pan and rotation between two fingers', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('down', 2, 200, 100, 5)));
    router.step(frame(16, raw('move', 2, 300, 100, 16)));
    // Swing finger 2 a quarter turn clockwise around finger 1, keeping the same distance.
    router.step(frame(32, raw('move', 2, 100, 300, 32)));
    expect(log).toEqual(['pinch s2.00 r0.00 d50,0', 'pinch s1.00 r1.57 d-100,100']);
  });

  it('interrupts a drag when a second finger lands', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('move', 1, 150, 100, 16)));
    router.step(frame(32, raw('down', 2, 300, 100, 32), raw('move', 2, 400, 100, 48)));
    expect(log).toEqual([
      'start 100,100',
      'drag 50,0',
      'end cancelled',
      'pinch s1.67 r0.00 d50,0',
    ]);
  });

  it('ignores the finger left over after a pinch, then recognizes fresh gestures', () => {
    const { router, log } = setup();
    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('down', 2, 200, 100, 5)));
    router.step(frame(16, raw('up', 1, 100, 100, 16)));
    router.step(frame(32, raw('move', 2, 400, 300, 32), raw('up', 2, 400, 300, 48)));
    expect(log).toEqual([]);

    router.step(frame(1000, raw('down', 3, 50, 50, 1000), raw('up', 3, 50, 50, 1050)));
    expect(log).toEqual(['tap 50,50 x1']);
  });

  it('stops pinching when a pinch finger lifts, even if a third finger is still down', () => {
    const { router, log } = setup();
    router.step(
      frame(0, raw('down', 1, 100, 100, 0), raw('down', 2, 200, 100, 5), raw('down', 3, 600, 400, 8)),
    );
    router.step(frame(16, raw('up', 1, 100, 100, 16)));
    router.step(frame(32, raw('move', 2, 250, 100, 32), raw('move', 3, 650, 400, 34)));
    expect(log).toEqual([]);
  });

  it('leaves pointers outside its hit test for lower-priority consumers', () => {
    const log: string[] = [];
    const router = new Router();
    router.add(
      new GestureSurface({
        name: 'left',
        hitTest: (pointer, view) => pointer.x < view.width / 2,
        onTap: () => log.push('left'),
      }),
      1,
    );
    router.add(new GestureSurface({ name: 'rest', onTap: () => log.push('rest') }), 0);

    router.step(frame(0, raw('down', 1, 100, 100, 0), raw('up', 1, 100, 100, 50)));
    router.step(frame(1000, raw('down', 2, 700, 100, 1000), raw('up', 2, 700, 100, 1050)));

    expect(log).toEqual(['left', 'rest']);
  });
});

describe('swipeDirection', () => {
  it('returns null below the minimum speed', () => {
    expect(swipeDirection(300, 300)).toBeNull();
  });

  it('picks the dominant axis', () => {
    expect(swipeDirection(900, 100)).toBe('right');
    expect(swipeDirection(-900, 100)).toBe('left');
    expect(swipeDirection(100, 900)).toBe('down');
    expect(swipeDirection(100, -900)).toBe('up');
  });
});
