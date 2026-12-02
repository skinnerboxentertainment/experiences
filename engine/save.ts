import { safeLocalStorage, type StorageLike } from '../kit/index.js';

/** Saved state is a flat record of primitives, so every field can be checked on load. */
export type SaveData = Record<string, number | string | boolean>;

export interface Save<T extends SaveData> {
  /** The live state. Change it freely; call `save` to store it. */
  readonly data: T;
  save(): void;
  /** Restores every field to its default and stores that. */
  reset(): void;
}

/**
 * Game state that survives a reload. A stored field is used only if it has the same
 * type as its default (and, for numbers, is finite); anything else keeps the default,
 * so fields can be added or changed between releases.
 */
export function createSave<T extends SaveData>(
  key: string,
  defaults: T,
  storage: StorageLike | null = safeLocalStorage(),
): Save<T> {
  const data: SaveData = { ...defaults };

  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) {
      const stored = parsed as Record<string, unknown>;
      for (const [field, fallback] of Object.entries(defaults)) {
        const value = stored[field];
        if (typeof value !== typeof fallback) continue;
        if (typeof value === 'number' && !Number.isFinite(value)) continue;
        data[field] = value as number | string | boolean;
      }
    }
  } catch {
    // Unreadable or corrupt storage: start from the defaults.
  }

  const save = (): void => {
    try {
      storage?.setItem(key, JSON.stringify(data));
    } catch {
      // Storage is full or refused; the game carries on unsaved.
    }
  };

  return {
    data: data as T,
    save,
    reset() {
      Object.assign(data, defaults);
      save();
    },
  };
}
