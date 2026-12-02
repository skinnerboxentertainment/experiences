import { describe, expect, it } from 'vitest';
import { DomSource } from '../kit/index.js';
import { FakeSurface, FakeTarget } from './helpers.js';

interface Rig {
  surface: FakeSurface;
  win: FakeTarget;
  doc: FakeTarget;
  source: DomSource;
  setHidden: (hidden: boolean) => void;
}

function rig(): Rig {
  const surface = new FakeSurface();
  const win = new FakeTarget();
  const doc = new FakeTarget();
  let hidden = false;
  const source = new DomSource(surface.asElement(), {
    windowTarget: win.asEventTarget(),
    documentTarget: doc.asEventTarget(),
    isHidden: () => hidden,
    now: () => 99,
  });
  return {
    surface,
    win,
    doc,
    source,
    setHidden: (value) => {
      hidden = value;
    },
  };
}

function pointer(id: number, clientX: number, clientY: number, timeStamp: number, pointerType = 'touch'): object {
  return { pointerId: id, pointerType, clientX, clientY, pressure: 0.5, timeStamp };
}

describe('DomSource', () => {
  it('queues events in surface-local coordinates and empties the queue on drain', () => {
    const { surface, source } = rig();
    surface.emit('pointerdown', pointer(1, 110, 220, 5));

    expect(source.drain()).toEqual([
      { type: 'down', id: 1, kind: 'touch', x: 100, y: 200, pressure: 0.5, time: 5 },
    ]);
    expect(source.drain()).toEqual([]);
    expect(surface.captured).toEqual([1]);
  });

  it('maps pointer types, treating anything unknown as mouse', () => {
    const { surface, source } = rig();
    surface.emit('pointerdown', pointer(1, 0, 0, 0, 'pen'));
    surface.emit('pointerdown', pointer(2, 0, 0, 0, 'mouse'));
    surface.emit('pointerdown', pointer(3, 0, 0, 0, ''));
    expect(source.drain().map((e) => e.kind)).toEqual(['pen', 'mouse', 'mouse']);
  });

  it('drops moves and ups from pointers that are not down', () => {
    const { surface, source } = rig();
    surface.emit('pointermove', pointer(1, 50, 50, 1));
    surface.emit('pointerup', pointer(1, 50, 50, 2));
    surface.emit('pointercancel', pointer(1, 50, 50, 3));
    expect(source.drain()).toEqual([]);
  });

  it('expands coalesced samples and falls back to the event itself', () => {
    const { surface, source } = rig();
    surface.emit('pointerdown', pointer(1, 10, 20, 0));
    surface.emit('pointermove', {
      ...pointer(1, 40, 20, 3),
      getCoalescedEvents: () => [pointer(1, 20, 20, 1), pointer(1, 30, 20, 2), pointer(1, 40, 20, 3)],
    });
    surface.emit('pointermove', { ...pointer(1, 50, 20, 4), getCoalescedEvents: () => [] });
    surface.emit('pointermove', pointer(1, 60, 20, 5));

    expect(source.drain().map((e) => [e.type, e.x, e.time])).toEqual([
      ['down', 0, 0],
      ['move', 10, 1],
      ['move', 20, 2],
      ['move', 30, 3],
      ['move', 40, 4],
      ['move', 50, 5],
    ]);
  });

  it('still records the down when pointer capture is refused', () => {
    const { surface, source } = rig();
    surface.captureThrows = true;
    surface.emit('pointerdown', pointer(1, 10, 20, 0));
    expect(source.drain()).toHaveLength(1);
  });

  it('cancels every live pointer on window blur, then ignores their late events', () => {
    const { surface, win, source } = rig();
    surface.emit('pointerdown', pointer(1, 110, 220, 0));
    surface.emit('pointerdown', pointer(2, 210, 320, 1));
    source.drain();

    win.emit('blur');
    surface.emit('pointermove', pointer(1, 120, 220, 120));
    surface.emit('pointerup', pointer(1, 120, 220, 130));

    expect(source.drain()).toEqual([
      { type: 'cancel', id: 1, kind: 'touch', x: 100, y: 200, pressure: 0.5, time: 99 },
      { type: 'cancel', id: 2, kind: 'touch', x: 200, y: 300, pressure: 0.5, time: 99 },
    ]);
  });

  it('cancels live pointers when the page becomes hidden, not when it becomes visible', () => {
    const { surface, doc, source, setHidden } = rig();
    surface.emit('pointerdown', pointer(1, 110, 220, 0));
    source.drain();

    doc.emit('visibilitychange');
    expect(source.drain()).toEqual([]);

    setHidden(true);
    doc.emit('visibilitychange');
    expect(source.drain().map((e) => e.type)).toEqual(['cancel']);
  });

  it('treats lost capture as a cancel while the pointer is down, and as nothing after up', () => {
    const { surface, source } = rig();
    surface.emit('pointerdown', pointer(1, 110, 220, 0));
    surface.emit('lostpointercapture', pointer(1, 110, 220, 10));
    expect(source.drain().map((e) => e.type)).toEqual(['down', 'cancel']);

    surface.emit('pointerdown', pointer(2, 110, 220, 20));
    surface.emit('pointerup', pointer(2, 110, 220, 30));
    surface.emit('lostpointercapture', pointer(2, 110, 220, 30));
    expect(source.drain().map((e) => e.type)).toEqual(['down', 'up']);
  });

  it('reports the element size as the view', () => {
    const { source } = rig();
    expect(source.view()).toEqual({ width: 800, height: 600 });
  });

  it('removes every listener on dispose', () => {
    const { surface, win, doc, source } = rig();
    source.dispose();
    expect(surface.listenerCount() + win.listenerCount() + doc.listenerCount()).toBe(0);
  });
});
