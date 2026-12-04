import { describe, expect, it } from 'vitest';
import { GameFlow, versionLine, type FlowConfig } from '../engine/index.js';
import type { StorageLike } from '../kit/index.js';

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

function rig(config: Partial<FlowConfig> = {}, storage = new MemoryStorage()) {
  const flow = new GameFlow({ title: 'Test', ...config }, 'k', storage);
  const log: string[] = [];
  flow.onStart(() => log.push('start'));
  flow.onEnd(() => log.push('end'));
  return { flow, log, storage };
}

describe('GameFlow', () => {
  it('starts on the title screen with no score or best', () => {
    const { flow } = rig();
    expect(flow.state).toBe('title');
    expect(flow.playing).toBe(false);
    expect(flow.score).toBe(0);
    expect(flow.best).toBeNull();
  });

  it('goes title, playing, over, playing, running start listeners each time', () => {
    const { flow, log } = rig();
    flow.confirm();
    expect(flow.state).toBe('playing');
    flow.end();
    expect(flow.state).toBe('over');
    flow.confirm();
    expect(flow.state).toBe('playing');
    expect(log).toEqual(['start', 'end', 'start']);
  });

  it('pauses and resumes only from the right states', () => {
    const { flow } = rig();
    flow.pause();
    expect(flow.state).toBe('title');
    flow.start();
    flow.pause();
    expect(flow.state).toBe('paused');
    flow.start();
    expect(flow.state).toBe('paused');
    flow.confirm();
    expect(flow.state).toBe('playing');
    flow.resume();
    expect(flow.state).toBe('playing');
  });

  it('counts score only while playing and resets it on each start', () => {
    const { flow } = rig();
    flow.addScore(5);
    expect(flow.score).toBe(0);
    flow.start();
    flow.addScore(5);
    flow.addScore(2);
    expect(flow.score).toBe(7);
    flow.pause();
    flow.addScore(100);
    expect(flow.score).toBe(7);
    flow.resume();
    flow.end();
    flow.addScore(100);
    expect(flow.score).toBe(7);
    flow.start();
    expect(flow.score).toBe(0);
  });

  it('keeps the highest score as best, saves it, and flags a new best', () => {
    const { flow, storage } = rig();
    flow.start();
    flow.score = 10;
    flow.end();
    expect(flow.best).toBe(10);
    expect(flow.isNewBest).toBe(true);
    flow.start();
    expect(flow.isNewBest).toBe(false);
    flow.score = 4;
    flow.end();
    expect(flow.best).toBe(10);
    expect(flow.isNewBest).toBe(false);
    expect(storage.items.get('k')).toBe('10');
  });

  it('keeps the lowest score as best for timed games', () => {
    const { flow } = rig({ best: 'lower' });
    flow.start();
    flow.score = 30;
    flow.end();
    flow.start();
    flow.score = 20;
    flow.end();
    flow.start();
    flow.score = 25;
    flow.end();
    expect(flow.best).toBe(20);
  });

  it('restores the saved best and ignores a corrupt one', () => {
    const storage = new MemoryStorage();
    storage.items.set('k', '42');
    expect(rig({}, storage).flow.best).toBe(42);
    storage.items.set('k', 'lots');
    expect(rig({}, storage).flow.best).toBeNull();
  });

  it('keeps no best when score is turned off', () => {
    const { flow, storage } = rig({ score: false });
    flow.start();
    flow.end();
    expect(flow.best).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it('ignores scores that are not finite', () => {
    const { flow } = rig();
    flow.start();
    flow.score = Number.NaN;
    flow.score = Number.POSITIVE_INFINITY;
    expect(flow.score).toBe(0);
  });

  it('notifies change listeners on state and score changes, until removed', () => {
    const { flow } = rig();
    let changes = 0;
    const off = flow.onChange(() => {
      changes += 1;
    });
    flow.start();
    flow.addScore(1);
    flow.pause();
    expect(changes).toBe(3);
    off();
    flow.resume();
    expect(changes).toBe(3);
  });
});

describe('versionLine', () => {
  it('shows the version and the build time', () => {
    const line = versionLine('v0.5', '2026-12-04T19:12:00Z', 'en-US');
    expect(line.startsWith('v0.5 · built Dec')).toBe(true);
  });

  it('leaves out whichever part is missing or invalid', () => {
    expect(versionLine('v0.5')).toBe('v0.5');
    expect(versionLine('v0.5', 'not a time')).toBe('v0.5');
    expect(versionLine(undefined, '2026-12-04T19:12:00Z', 'en-US').startsWith('built Dec')).toBe(true);
    expect(versionLine()).toBe('');
  });
});
