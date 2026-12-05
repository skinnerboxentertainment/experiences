/** What every option has besides its type and default. */
interface SpecBase {
  readonly label: string;
  /** A heading the option is listed under; options with the same group should be adjacent. */
  readonly group?: string;
}

export interface ToggleSpec extends SpecBase {
  readonly type: 'toggle';
  readonly default: boolean;
}

export interface RangeSpec extends SpecBase {
  readonly type: 'range';
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export interface ChoiceSpec<V extends string = string> extends SpecBase {
  readonly type: 'choice';
  readonly default: V;
  readonly choices: readonly { readonly value: V; readonly label: string }[];
}

export type OptionSpec = ToggleSpec | RangeSpec | ChoiceSpec;
export type OptionSchema = Readonly<Record<string, OptionSpec>>;
export type OptionValue = boolean | number | string;

export type OptionValueOf<S extends OptionSpec> = S extends ToggleSpec
  ? boolean
  : S extends RangeSpec
    ? number
    : S extends ChoiceSpec<infer V>
      ? V
      : never;

/** Declares a schema while keeping choice values as literal types. */
export function defineOptions<const S extends OptionSchema>(schema: S): S {
  return schema;
}

/** The part of `Storage` that options use. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface OptionsConfig {
  /** Key to save under. Without it nothing is saved. */
  readonly storageKey?: string;
  /** Defaults to `localStorage` when a `storageKey` is given. Pass null to disable saving. */
  readonly storage?: StorageLike | null;
}

/** Returns the stored form of `raw` for `spec`, or undefined if it is not a valid value. */
function sanitize(spec: OptionSpec, raw: unknown): OptionValue | undefined {
  switch (spec.type) {
    case 'toggle':
      return typeof raw === 'boolean' ? raw : undefined;
    case 'range': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
      const clamped = Math.min(spec.max, Math.max(spec.min, raw));
      const snapped = spec.min + Math.round((clamped - spec.min) / spec.step) * spec.step;
      return Number(Math.min(spec.max, snapped).toFixed(6));
    }
    case 'choice':
      return typeof raw === 'string' && spec.choices.some((choice) => choice.value === raw)
        ? raw
        : undefined;
  }
}

/**
 * Reads overrides written as `key=value` pairs separated by commas, such as
 * `shake=off,beatWindow=0.12,tapStyle=poke` (from a `?tune=` address). Toggles take
 * on/off, true/false, yes/no or 1/0; ranges a number; choices their value. Keys the
 * schema lacks and values of the wrong kind are left out. Pure: nothing is applied.
 */
export function parseOverrides(text: string, schema: OptionSchema): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {};
  for (const pair of text.split(',')) {
    const [rawKey, ...rest] = pair.split('=');
    const key = rawKey?.trim() ?? '';
    const value = rest.join('=').trim();
    const spec = Object.hasOwn(schema, key) ? schema[key] : undefined;
    if (!spec || value === '') continue;
    let parsed: OptionValue | undefined;
    switch (spec.type) {
      case 'toggle': {
        const word = value.toLowerCase();
        parsed = ['on', 'true', 'yes', '1'].includes(word) ? true : ['off', 'false', 'no', '0'].includes(word) ? false : undefined;
        break;
      }
      case 'range': {
        const number = Number(value);
        parsed = Number.isFinite(number) ? number : undefined;
        break;
      }
      case 'choice':
        parsed = value;
        break;
    }
    const clean = parsed === undefined ? undefined : sanitize(spec, parsed);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

/** `localStorage`, or null where it is missing or access is refused. */
export function safeLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Storage access can throw in sandboxed frames and private modes.
    return null;
  }
}

/**
 * Player-adjustable settings described by a schema. Values are validated on the way in
 * (ranges are clamped and snapped to their step), saved after every change, and restored
 * on construction; anything missing or invalid in storage falls back to its default.
 */
export class Options<S extends OptionSchema> {
  readonly schema: S;
  private readonly storageKey: string | null;
  private readonly storage: StorageLike | null;
  private readonly current = new Map<string, OptionValue>();
  private readonly listeners = new Set<() => void>();

  constructor(schema: S, config: OptionsConfig = {}) {
    this.schema = schema;
    this.storageKey = config.storageKey ?? null;
    this.storage =
      this.storageKey === null
        ? null
        : config.storage === undefined
          ? safeLocalStorage()
          : config.storage;
    const saved = this.load();
    for (const [key, spec] of Object.entries(schema)) {
      this.current.set(key, sanitize(spec, saved[key]) ?? spec.default);
    }
  }

  get<K extends keyof S & string>(key: K): OptionValueOf<S[K]> {
    return this.current.get(key) as OptionValueOf<S[K]>;
  }

  /** Untyped read, for UI code that walks the schema. Undefined for an unknown key. */
  peek(key: string): OptionValue | undefined {
    return this.current.get(key);
  }

  /** Sets a value. Throws a RangeError if it is not valid for the option. */
  set<K extends keyof S & string>(key: K, value: OptionValueOf<S[K]>): void {
    if (!this.assign(key, value)) throw new RangeError(`Invalid value for option ${key}`);
  }

  /**
   * Sets a value of unknown type, for UI and other untyped callers. Returns false and
   * changes nothing if the key is unknown or the value is not valid for it.
   */
  assign(key: string, value: unknown): boolean {
    const spec = Object.hasOwn(this.schema, key) ? this.schema[key] : undefined;
    if (!spec) return false;
    const clean = sanitize(spec, value);
    if (clean === undefined) return false;
    if (clean === this.current.get(key)) return true;
    this.current.set(key, clean);
    this.changed();
    return true;
  }

  /**
   * Applies `parseOverrides(text)`, saving the result like any change; `reset` restores
   * defaults instead. Returns the keys that were applied.
   */
  applyOverrides(text: string): string[] {
    if (text.trim().toLowerCase() === 'reset') {
      this.reset();
      return Object.keys(this.schema);
    }
    const values = parseOverrides(text, this.schema);
    for (const [key, value] of Object.entries(values)) this.assign(key, value);
    return Object.keys(values);
  }

  /** Restores every option to its default. */
  reset(): void {
    for (const [key, spec] of Object.entries(this.schema)) this.current.set(key, spec.default);
    this.changed();
  }

  /** Calls `listener` after every change. Returns a function that stops the calls. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(): void {
    this.save();
    for (const listener of [...this.listeners]) listener();
  }

  private load(): Record<string, unknown> {
    if (!this.storage || this.storageKey === null) return {};
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(this.storageKey) ?? '{}');
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private save(): void {
    if (!this.storage || this.storageKey === null) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(Object.fromEntries(this.current)));
    } catch {
      // Storage is full or refused; the option still applies for this visit.
    }
  }
}
