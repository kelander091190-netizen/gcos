/**
 * SEC-003 - untrusted input boundary.
 *
 * Rejects prototype-pollution carriers and enforces explicit bounds before a
 * value reaches a service or a parameterized SQL statement. These helpers only
 * inspect/reshape in-memory data; they never decide authorization.
 */

export class InputGuardError extends Error {
  constructor(code: string) {
    super(code);
    this.name = 'InputGuardError';
  }
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Recursively drop prototype-pollution keys. Arrays are preserved as arrays. */
export function stripDangerousKeys<T>(value: T, depth = 0): T {
  if (depth > 16) throw new InputGuardError('INPUT_NESTING_TOO_DEEP');
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const safe: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      safe[key] = stripDangerousKeys(source[key], depth + 1);
    }
    return safe as T;
  }
  return value;
}

/** Require a plain object (not null, not array, not Date, not class instance). */
export function assertPlainObject(value: unknown, code = 'INPUT_OBJECT_REQUIRED'): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new InputGuardError(code);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new InputGuardError(code);
  return value as Record<string, unknown>;
}

export interface BoundedStringOptions {
  readonly min?: number;
  readonly max: number;
  readonly pattern?: RegExp;
  readonly trim?: boolean;
  readonly code?: string;
}

/** Validate a string field with explicit length and optional regex bounds. */
export function assertBoundedString(value: unknown, options: BoundedStringOptions): string {
  const code = options.code ?? 'INPUT_STRING_INVALID';
  if (typeof value !== 'string') throw new InputGuardError(code);
  const out = options.trim === false ? value : value.trim();
  if (options.min !== undefined && out.length < options.min) throw new InputGuardError(code);
  if (out.length > options.max) throw new InputGuardError(code);
  if (options.pattern && !options.pattern.test(out)) throw new InputGuardError(code);
  return out;
}

/** Coerce an unknown query value to an integer within an inclusive range. */
export function assertBoundedInteger(value: unknown, min: number, max: number, code = 'INPUT_INTEGER_INVALID'): number {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (typeof raw !== 'number' && typeof raw !== 'string') throw new InputGuardError(code);
  if (typeof raw === 'string' && !/^-?\d+$/.test(raw)) throw new InputGuardError(code);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new InputGuardError(code);
  return n;
}
