import { describe, expect, it } from 'vitest';
import { Router, type PointerConsumer } from '../kit/index.js';
import { frame, raw } from './helpers.js';

function probe(name: string, claims = true): { consumer: PointerConsumer; log: string[] } {
  const log: string[] = [];
  const consumer: PointerConsumer = {
    name,
    onDown(pointer) {
      log.push(`down:${pointer.id}`);
      return claims;
    },
    onMove(pointer) {
      log.push(`move:${pointer.id}`);
    },
    onUp(pointer) {
      log.push(`up:${pointer.id}`);
    },
    onCancel(pointer) {
      log.push(`cancel:${pointer.id}`);
    },
    update(now) {
      log.push(`update:${now}`);
    },
  };
  return { consumer, log };
}

describe('Router', () => {
  it('gives a pointer to the highest-priority consumer and to nobody else', () => {
    const router = new Router();
    const low = probe('low');
    const high = probe('high');
    router.add(low.consumer, 0);
    router.add(high.consumer, 10);

    router.step(frame(0, raw('down', 1, 5, 5, 0), raw('move', 1, 6, 5, 1), raw('up', 1, 6, 5, 2)));

    expect(high.log).toEqual(['down:1', 'move:1', 'up:1', 'update:0']);
    expect(low.log).toEqual(['update:0']);
  });

  it('offers the pointer to the next consumer when a higher one declines', () => {
    const router = new Router();
    const low = probe('low');
    const high = probe('high', false);
    router.add(low.consumer, 0);
    router.add(high.consumer, 10);

    router.step(frame(0, raw('down', 1, 5, 5, 0), raw('up', 1, 5, 5, 1)));

    expect(high.log).toEqual(['down:1', 'update:0']);
    expect(low.log).toEqual(['down:1', 'up:1', 'update:0']);
  });

  it('keeps registration order between equal priorities', () => {
    const router = new Router();
    const first = probe('first');
    const second = probe('second');
    router.add(first.consumer);
    router.add(second.consumer);

    router.step(frame(0, raw('down', 1, 5, 5, 0)));

    expect(first.log).toContain('down:1');
    expect(second.log).not.toContain('down:1');
  });

  it('ignores move, up and cancel for pointers it never saw go down', () => {
    const router = new Router();
    const only = probe('only');
    router.add(only.consumer);

    router.step(frame(0, raw('move', 9, 1, 1, 0), raw('up', 9, 1, 1, 1), raw('cancel', 9, 1, 1, 2)));

    expect(only.log).toEqual(['update:0']);
  });

  it('cancels the old owner when a live pointer id goes down again', () => {
    const router = new Router();
    const only = probe('only');
    router.add(only.consumer);

    router.step(frame(0, raw('down', 1, 5, 5, 0), raw('down', 1, 50, 50, 10)));

    expect(only.log).toEqual(['down:1', 'cancel:1', 'down:1', 'update:0']);
    expect(router.activePointers()).toHaveLength(1);
  });

  it('cancels a removed consumer’s pointers and stops delivering to it', () => {
    const router = new Router();
    const only = probe('only');
    const remove = router.add(only.consumer);
    router.step(frame(0, raw('down', 1, 5, 5, 0)));

    remove();
    router.step(frame(16, raw('move', 1, 9, 9, 16), raw('up', 1, 9, 9, 17)));

    expect(only.log).toEqual(['down:1', 'update:0', 'cancel:1']);
  });

  it('reports each live pointer with its owner name, or null when unclaimed', () => {
    const router = new Router();
    router.add(probe('picky', false).consumer);
    router.step(frame(0, raw('down', 1, 5, 5, 0)));
    expect(router.activePointers().map((a) => a.owner)).toEqual([null]);

    const router2 = new Router();
    router2.add(probe('greedy').consumer);
    router2.step(frame(0, raw('down', 1, 5, 5, 0)));
    expect(router2.activePointers().map((a) => a.owner)).toEqual(['greedy']);

    router2.step(frame(16, raw('up', 1, 5, 5, 16)));
    expect(router2.activePointers()).toEqual([]);
  });

  it('remembers the device kind and time of the latest pointer-down', () => {
    const router = new Router();
    expect(router.lastKind).toBeNull();
    expect(router.lastDownTime).toBe(Number.NEGATIVE_INFINITY);
    router.step(frame(0, raw('down', 1, 5, 5, 7, 'pen'), raw('move', 1, 6, 5, 9)));
    expect(router.lastKind).toBe('pen');
    expect(router.lastDownTime).toBe(7);
  });

  it('tracks per-event deltas and start position', () => {
    const router = new Router();
    const seen: number[][] = [];
    router.add({
      name: 'spy',
      onDown: () => true,
      onMove(pointer) {
        seen.push([pointer.dx, pointer.dy, pointer.startX, pointer.startY]);
      },
    });

    router.step(frame(0, raw('down', 1, 10, 20, 0), raw('move', 1, 13, 24, 5), raw('move', 1, 14, 24, 9)));

    expect(seen).toEqual([
      [3, 4, 10, 20],
      [1, 0, 10, 20],
    ]);
  });

  describe('velocity', () => {
    function release(pauseMs: number): number {
      const router = new Router();
      let vx = Number.NaN;
      router.add({
        name: 'spy',
        onDown: () => true,
        onUp(pointer) {
          vx = pointer.vx;
        },
      });
      const events = [raw('down', 1, 0, 0, 0)];
      // 1 px/ms, sampled every 16 ms.
      for (let i = 1; i <= 30; i++) events.push(raw('move', 1, i * 16, 0, i * 16));
      events.push(raw('up', 1, 480, 0, 480 + pauseMs));
      router.step(frame(0, ...events));
      return vx;
    }

    it('converges on the true speed in pixels per second', () => {
      expect(release(5)).toBeGreaterThan(950);
      expect(release(5)).toBeLessThan(1050);
    });

    it('is zero when the finger rests before lifting', () => {
      expect(release(200)).toBe(0);
    });
  });
});
