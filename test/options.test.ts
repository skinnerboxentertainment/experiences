import { describe, expect, it } from 'vitest';
import { Options, defineOptions, parseOverrides, type StorageLike } from '../kit/index.js';

const SCHEMA = defineOptions({
  sensitivity: { type: 'range', label: 'Sensitivity', default: 1, min: 0.25, max: 3, step: 0.25 },
  invertY: { type: 'toggle', label: 'Invert Y', default: false },
  controls: {
    type: 'choice',
    label: 'Controls',
    default: 'auto',
    choices: [
      { value: 'auto', label: 'Automatic' },
      { value: 'always', label: 'Always' },
    ],
  },
});

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }
}

function saved(storage: MemoryStorage): unknown {
  return JSON.parse(storage.items.get('k') ?? 'null');
}

describe('Options', () => {
  it('starts from the schema defaults', () => {
    const options = new Options(SCHEMA);
    expect(options.get('sensitivity')).toBe(1);
    expect(options.get('invertY')).toBe(false);
    expect(options.get('controls')).toBe('auto');
  });

  it('saves every change and tells subscribers', () => {
    const storage = new MemoryStorage();
    const options = new Options(SCHEMA, { storageKey: 'k', storage });
    let calls = 0;
    options.subscribe(() => {
      calls += 1;
    });

    options.set('invertY', true);
    options.set('controls', 'always');

    expect(calls).toBe(2);
    expect(saved(storage)).toEqual({ sensitivity: 1, invertY: true, controls: 'always' });
  });

  it('does not notify when a value is set to what it already is', () => {
    const options = new Options(SCHEMA);
    let calls = 0;
    options.subscribe(() => {
      calls += 1;
    });
    options.set('invertY', false);
    expect(calls).toBe(0);
  });

  it('stops notifying after unsubscribe', () => {
    const options = new Options(SCHEMA);
    let calls = 0;
    const unsubscribe = options.subscribe(() => {
      calls += 1;
    });
    unsubscribe();
    options.set('invertY', true);
    expect(calls).toBe(0);
  });

  it('clamps a range to its limits and snaps it to its step', () => {
    const options = new Options(SCHEMA);
    options.set('sensitivity', 99);
    expect(options.get('sensitivity')).toBe(3);
    options.set('sensitivity', -5);
    expect(options.get('sensitivity')).toBe(0.25);
    options.set('sensitivity', 1.3);
    expect(options.get('sensitivity')).toBe(1.25);
  });

  it('rejects values of the wrong kind without changing anything', () => {
    const options = new Options(SCHEMA);
    expect(options.assign('controls', 'sometimes')).toBe(false);
    expect(options.assign('invertY', 'yes')).toBe(false);
    expect(options.assign('sensitivity', Number.NaN)).toBe(false);
    expect(options.assign('missing', true)).toBe(false);
    expect(options.assign('toString', true)).toBe(false);
    expect(() => {
      options.set('controls', 'sometimes' as 'auto');
    }).toThrow(RangeError);
    expect(options.get('controls')).toBe('auto');
    expect(options.get('invertY')).toBe(false);
  });

  it('restores saved values', () => {
    const storage = new MemoryStorage();
    new Options(SCHEMA, { storageKey: 'k', storage }).set('sensitivity', 2);
    expect(new Options(SCHEMA, { storageKey: 'k', storage }).get('sensitivity')).toBe(2);
  });

  it('falls back to defaults for saved values that are invalid, and ignores unknown keys', () => {
    const storage = new MemoryStorage();
    storage.items.set('k', JSON.stringify({ sensitivity: 'fast', invertY: true, controls: 'gone', extra: 1 }));
    const options = new Options(SCHEMA, { storageKey: 'k', storage });
    expect(options.get('sensitivity')).toBe(1);
    expect(options.get('invertY')).toBe(true);
    expect(options.get('controls')).toBe('auto');
  });

  it('falls back to defaults when the saved text is not an object', () => {
    for (const text of ['not json', 'null', '7']) {
      const storage = new MemoryStorage();
      storage.items.set('k', text);
      expect(new Options(SCHEMA, { storageKey: 'k', storage }).get('sensitivity')).toBe(1);
    }
  });

  it('resets every option, saves, and notifies once', () => {
    const storage = new MemoryStorage();
    const options = new Options(SCHEMA, { storageKey: 'k', storage });
    options.set('sensitivity', 2);
    options.set('invertY', true);
    let calls = 0;
    options.subscribe(() => {
      calls += 1;
    });

    options.reset();

    expect(calls).toBe(1);
    expect(options.get('sensitivity')).toBe(1);
    expect(saved(storage)).toEqual({ sensitivity: 1, invertY: false, controls: 'auto' });
  });

  it('still applies changes when storage refuses writes or is turned off', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const failing = new Options(SCHEMA, { storageKey: 'k', storage });
    failing.set('invertY', true);
    expect(failing.get('invertY')).toBe(true);

    const off = new Options(SCHEMA, { storageKey: 'k', storage: null });
    off.set('invertY', true);
    expect(off.get('invertY')).toBe(true);
  });

  it('writes nothing without a storage key', () => {
    const storage = new MemoryStorage();
    new Options(SCHEMA, { storage }).set('invertY', true);
    expect(storage.items.size).toBe(0);
  });
});

describe('parseOverrides', () => {
  it('reads each kind of option and ignores unknown keys and bad values', () => {
    expect(parseOverrides('invertY=on,sensitivity=2,controls=always', SCHEMA)).toEqual({
      invertY: true,
      sensitivity: 2,
      controls: 'always',
    });
    expect(parseOverrides('invertY=0, sensitivity = 0.5 ', SCHEMA)).toEqual({ invertY: false, sensitivity: 0.5 });
    expect(parseOverrides('nope=1,invertY=maybe,sensitivity=lots,controls=never', SCHEMA)).toEqual({});
    expect(parseOverrides('', SCHEMA)).toEqual({});
  });

  it('clamps and snaps ranges like any other change', () => {
    expect(parseOverrides('sensitivity=99', SCHEMA)).toEqual({ sensitivity: 3 });
    expect(parseOverrides('sensitivity=1.1', SCHEMA)).toEqual({ sensitivity: 1 });
  });
});

describe('Options.applyOverrides', () => {
  it('applies and saves the values it can read, and returns their keys', () => {
    const storage = new MemoryStorage();
    const options = new Options(SCHEMA, { storageKey: 'k', storage });
    expect(options.applyOverrides('invertY=yes,bogus=1')).toEqual(['invertY']);
    expect(options.get('invertY')).toBe(true);
    expect(saved(storage)).toMatchObject({ invertY: true });
  });

  it('restores the defaults for "reset"', () => {
    const options = new Options(SCHEMA);
    options.set('sensitivity', 2);
    options.applyOverrides('reset');
    expect(options.get('sensitivity')).toBe(1);
  });
});
