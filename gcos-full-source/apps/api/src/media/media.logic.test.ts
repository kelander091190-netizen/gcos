import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  TRACKING_SLUG_LENGTH,
  addUtcDays,
  buildTrackingUrl,
  escapeLikePattern,
  generateTrackingSlug,
  isValidIdempotencyKey,
  isValidMediaId,
  listUtcDayKeys,
  normalizePagination,
  parseUtcDayKey,
  resolveIdempotencyKey,
  shortRef,
  toSafeNumber,
  utcDayKey,
  utcDayStart,
  utcMonthStart,
} from './media.logic';

const VALID_ID = '01J0000000000000000000000A';

describe('isValidMediaId()', () => {
  it('accepts 26-char Crockford base32 ULIDs', () => {
    expect(isValidMediaId(VALID_ID)).toBe(true);
    expect(isValidMediaId('01ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe(true);
  });

  it('rejects wrong length, lowercase and excluded letters I/L/O/U', () => {
    expect(isValidMediaId('01J000000000000000000000A')).toBe(false); // 25 chars
    expect(isValidMediaId('01J0000000000000000000000AA')).toBe(false); // 27 chars
    expect(isValidMediaId('01j0000000000000000000000a')).toBe(false);
    for (const bad of ['I', 'L', 'O', 'U']) {
      expect(isValidMediaId(`01J000000000000000000000${bad}A`)).toBe(false);
    }
    expect(isValidMediaId(null)).toBe(false);
    expect(isValidMediaId(123)).toBe(false);
  });
});

describe('isValidIdempotencyKey()', () => {
  it('accepts 8..128 chars from [A-Za-z0-9._:-]', () => {
    expect(isValidIdempotencyKey('order-12345')).toBe(true);
    expect(isValidIdempotencyKey('A1_b.C:2-3')).toBe(true);
    expect(isValidIdempotencyKey('x'.repeat(8))).toBe(true);
    expect(isValidIdempotencyKey('x'.repeat(128))).toBe(true);
  });

  it('rejects too short, too long, whitespace, slashes and non-strings', () => {
    expect(isValidIdempotencyKey('short7!')).toBe(false);
    expect(isValidIdempotencyKey('x'.repeat(129))).toBe(false);
    expect(isValidIdempotencyKey('has space')).toBe(false);
    expect(isValidIdempotencyKey('a/b/c/d/e')).toBe(false);
    expect(isValidIdempotencyKey(undefined)).toBe(false);
    expect(isValidIdempotencyKey(42)).toBe(false);
  });
});

describe('resolveIdempotencyKey()', () => {
  const gen = () => 'generated-key-0001';

  it('prefers the header key when both header and body agree', () => {
    expect(resolveIdempotencyKey('order-12345', 'order-12345', gen)).toBe('order-12345');
  });

  it('uses the body key when no header key is present', () => {
    expect(resolveIdempotencyKey(undefined, 'body-key-1234', gen)).toBe('body-key-1234');
    expect(resolveIdempotencyKey('', 'body-key-1234', gen)).toBe('body-key-1234');
  });

  it('uses the header key when no body key is present', () => {
    expect(resolveIdempotencyKey('header-key-1234', null, gen)).toBe('header-key-1234');
  });

  it('generates a key when neither is supplied', () => {
    expect(resolveIdempotencyKey(undefined, undefined, gen)).toBe('generated-key-0001');
    expect(resolveIdempotencyKey('', '', gen)).toBe('generated-key-0001');
  });

  it('throws MEDIA_IDEMPOTENCY_KEY_MISMATCH when header and body keys differ', () => {
    expect(() => resolveIdempotencyKey('header-key-1', 'body-key-1234', gen)).toThrow(
      /MEDIA_IDEMPOTENCY_KEY_MISMATCH/,
    );
  });

  it('throws MEDIA_IDEMPOTENCY_KEY_INVALID for malformed header or body keys', () => {
    expect(() => resolveIdempotencyKey('bad key', undefined, gen)).toThrow(/MEDIA_IDEMPOTENCY_KEY_INVALID/);
    expect(() => resolveIdempotencyKey(undefined, 'x', gen)).toThrow(/MEDIA_IDEMPOTENCY_KEY_INVALID/);
  });
});

describe('UTC date helpers', () => {
  it('utcDayStart() truncates to UTC midnight', () => {
    const start = utcDayStart(new Date('2026-12-16T23:59:59.999Z'));
    expect(start.toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(DAY_MS).toBe(86_400_000);
  });

  it('addUtcDays() crosses month and year boundaries', () => {
    const day = new Date('2026-12-30T00:00:00.000Z');
    expect(utcDayKey(addUtcDays(day, 2))).toBe('2027-01-01');
    expect(utcDayKey(addUtcDays(day, -30))).toBe('2026-11-30');
  });

  it('utcDayKey() uses the UTC calendar day, not local time', () => {
    expect(utcDayKey(new Date('2026-12-16T00:00:00.000Z'))).toBe('2026-12-16');
    expect(utcDayKey(new Date('2026-12-16T23:59:59.999Z'))).toBe('2026-12-16');
  });

  it('parseUtcDayKey() accepts strict YYYY-MM-DD and returns UTC midnight', () => {
    const parsed = parseUtcDayKey('2026-12-16');
    expect(parsed?.toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(parseUtcDayKey('2028-02-29')?.toISOString()).toBe('2028-02-29T00:00:00.000Z'); // leap year
  });

  it('parseUtcDayKey() rejects malformed strings and non-existent calendar dates', () => {
    for (const bad of [
      '2026-12-16T00:00:00Z',
      '2026-12-1',
      '2026/12/16',
      '2026-13-01',
      '2026-00-10',
      '2026-02-30',
      '2027-02-29',
      '',
      null,
      undefined,
      20261216,
    ]) {
      expect(parseUtcDayKey(bad)).toBeNull();
    }
  });

  it('listUtcDayKeys() returns inclusive consecutive day keys spanning a year boundary', () => {
    expect(listUtcDayKeys(new Date('2026-12-30T00:00:00.000Z'), 4)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(listUtcDayKeys(new Date('2026-12-16T00:00:00.000Z'), 0)).toEqual([]);
  });

  it('utcMonthStart() returns the first instant of the UTC month', () => {
    expect(utcMonthStart(new Date('2026-12-16T23:59:59.999Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(utcMonthStart(new Date('2026-01-31T12:00:00.000Z')).toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('tracking links', () => {
  it('generateTrackingSlug() is 10 lowercase base36 chars driven by the injected RNG', () => {
    expect(TRACKING_SLUG_LENGTH).toBe(10);
    expect(generateTrackingSlug(() => 0)).toBe('0000000000');
    expect(generateTrackingSlug(() => 0.999999)).toBe('zzzzzzzzzz');
    // floor(0.5 * 36) = 18 -> 'i'
    expect(generateTrackingSlug(() => 0.5)).toBe('iiiiiiiiii');
    expect(generateTrackingSlug()).toMatch(/^[0-9a-z]{10}$/);
    // RNG returning 1 is clamped safely (never yields an out-of-range char)
    expect(generateTrackingSlug(() => 1)).toBe('0000000000');
  });

  it('buildTrackingUrl() builds the relative /t/<slug> path', () => {
    expect(buildTrackingUrl('ab12cd34ef')).toBe('/t/ab12cd34ef');
  });
});

describe('normalizePagination()', () => {
  const defaults = { maxPageSize: 100, defaultPageSize: 20 };

  it('applies defaults when inputs are missing', () => {
    expect(normalizePagination(undefined, undefined, defaults)).toEqual({ page: 1, pageSize: 20, offset: 0 });
  });

  it('clamps page and pageSize into valid ranges and computes offset', () => {
    expect(normalizePagination(3, 25, defaults)).toEqual({ page: 3, pageSize: 25, offset: 50 });
    expect(normalizePagination(0, 0, defaults)).toEqual({ page: 1, pageSize: 1, offset: 0 });
    expect(normalizePagination(-4, 5000, defaults)).toEqual({ page: 1, pageSize: 100, offset: 0 });
    expect(normalizePagination(2.9, 10.8, defaults)).toEqual({ page: 2, pageSize: 10, offset: 10 });
  });

  it('falls back to defaults for non-finite numbers', () => {
    expect(normalizePagination(Number.NaN, Number.POSITIVE_INFINITY, defaults)).toEqual({
      page: 1,
      pageSize: 20,
      offset: 0,
    });
  });
});

describe('numeric / string helpers', () => {
  it('toSafeNumber() converts pg BIGINT strings, bigints and numbers; falls back otherwise', () => {
    expect(toSafeNumber('123')).toBe(123);
    expect(toSafeNumber('19900')).toBe(19_900);
    expect(toSafeNumber(42)).toBe(42);
    expect(toSafeNumber(BigInt(7))).toBe(7);
    expect(toSafeNumber('')).toBe(0);
    expect(toSafeNumber('abc')).toBe(0);
    expect(toSafeNumber(null)).toBe(0);
    expect(toSafeNumber(undefined, -1)).toBe(-1);
    expect(toSafeNumber(Number.NaN, 5)).toBe(5);
  });

  it('escapeLikePattern() escapes backslash, percent and underscore wildcards', () => {
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    expect(escapeLikePattern('plain')).toBe('plain');
    expect(escapeLikePattern('%%%')).toBe('\\%\\%\\%');
  });

  it('shortRef() returns null for empty values and truncates long ones with an ellipsis', () => {
    expect(shortRef(null)).toBeNull();
    expect(shortRef(undefined)).toBeNull();
    expect(shortRef('')).toBeNull();
    expect(shortRef('short')).toBe('short');
    expect(shortRef('0123456789abcdef', 8)).toBe('01234567…');
    expect(shortRef('0123456789', 10)).toBe('0123456789');
  });
});
