import { randomInt } from 'node:crypto';
import { MEDIA_IDEMPOTENCY_KEY_RE, MEDIA_ID_RE } from './media.constants';

/**
 * Small pure helpers shared across the Media module (no NestJS / DB imports so
 * the behavior is unit-testable in isolation).
 */

export function isValidMediaId(value: unknown): value is string {
  return typeof value === 'string' && MEDIA_ID_RE.test(value);
}

export function isValidIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && MEDIA_IDEMPOTENCY_KEY_RE.test(value);
}

/**
 * Idempotency key precedence for POST /distributions:
 *   header `Idempotency-Key` (already shape-checked by RequestIdMiddleware) > body.idempotency_key > generated.
 * If BOTH header and body key are supplied they must be identical, otherwise the
 * caller made an ambiguous request -> MEDIA_INVALID_INPUT.
 */
export function resolveIdempotencyKey(
  headerKey: string | undefined | null,
  bodyKey: string | undefined | null,
  generate: () => string,
): string {
  const header = typeof headerKey === 'string' && headerKey.length > 0 ? headerKey : null;
  const body = typeof bodyKey === 'string' && bodyKey.length > 0 ? bodyKey : null;
  if (header && body && header !== body) {
    throw new Error('MEDIA_IDEMPOTENCY_KEY_MISMATCH');
  }
  if (header) {
    if (!isValidIdempotencyKey(header)) throw new Error('MEDIA_IDEMPOTENCY_KEY_INVALID');
    return header;
  }
  if (body) {
    if (!isValidIdempotencyKey(body)) throw new Error('MEDIA_IDEMPOTENCY_KEY_INVALID');
    return body;
  }
  return generate();
}

/* -------------------------------------------------------------------------- */
/* UTC date helpers (all analytics day buckets are UTC calendar days).         */
/* -------------------------------------------------------------------------- */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Start of the UTC calendar day containing `date`. */
export function utcDayStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Add `days` UTC calendar days to a day-start Date. */
export function addUtcDays(dayStart: Date, days: number): Date {
  return new Date(dayStart.getTime() + days * DAY_MS);
}

/** 'YYYY-MM-DD' for the UTC calendar day containing `date`. */
export function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Parse 'YYYY-MM-DD' into the UTC midnight Date; returns null when invalid. */
export function parseUtcDayKey(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (utcDayKey(parsed) !== value) return null;
  return parsed;
}

/** Inclusive list of 'YYYY-MM-DD' keys from fromDayStart for `count` days. */
export function listUtcDayKeys(fromDayStart: Date, count: number): string[] {
  const keys: string[] = [];
  for (let i = 0; i < count; i += 1) keys.push(utcDayKey(addUtcDays(fromDayStart, i)));
  return keys;
}

/** First instant of the UTC month containing `date`. */
export function utcMonthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

/* -------------------------------------------------------------------------- */
/* Tracking links.                                                             */
/* -------------------------------------------------------------------------- */

const SLUG_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
export const TRACKING_SLUG_LENGTH = 10;

/**
 * Random 10-char base36 slug (lowercase), UNPREDICTABLE by default.
 *
 * The default implementation uses a CSPRNG (`crypto.randomInt`, rejection
 * sampling — no modulo bias). `random` stays injectable ONLY so the pure unit
 * tests can assert the mapping deterministically; production code must call it
 * without arguments.
 */
export function generateTrackingSlug(random?: () => number): string {
  let slug = '';
  if (typeof random === 'function') {
    for (let i = 0; i < TRACKING_SLUG_LENGTH; i += 1) {
      const index = Math.floor(random() * SLUG_ALPHABET.length) % SLUG_ALPHABET.length;
      slug += SLUG_ALPHABET[Math.max(0, index)];
    }
    return slug;
  }
  for (let i = 0; i < TRACKING_SLUG_LENGTH; i += 1) {
    slug += SLUG_ALPHABET[randomInt(0, SLUG_ALPHABET.length)];
  }
  return slug;
}

/** Public relative tracking URL served by the anonymous GET /t/:slug endpoint. */
export function buildTrackingUrl(slug: string): string {
  return `/t/${slug}`;
}

/* -------------------------------------------------------------------------- */
/* Destination path safety — ONE implementation shared by the tracking-link    */
/* DTO and the anonymous public redirect.                                       */
/* -------------------------------------------------------------------------- */

export const SAFE_DESTINATION_MAX_LENGTH = 300;

/**
 * THE single destination-path rule of the Media module.
 *
 * Only a SITE-RELATIVE path is allowed: it must start with a single `/`
 * (never `//`), must not contain `..`, and may only use the unreserved URL
 * characters [A-Za-z0-9-._~/%]. Any scheme (`javascript:`, `data:`, `http:`),
 * protocol-relative host, control character or whitespace is rejected by
 * construction — no open redirect is possible.
 *
 * The SAME regex is used by CreateTrackingLinkDto (write time, 400) and by
 * the anonymous GET /t/:slug reader (read time, fail-closed 404).
 */
export const SAFE_DESTINATION_PATH_RE = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$/;

export function isSafeDestinationPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= SAFE_DESTINATION_MAX_LENGTH && SAFE_DESTINATION_PATH_RE.test(value);
}

/* -------------------------------------------------------------------------- */
/* Pagination + numeric normalization.                                         */
/* -------------------------------------------------------------------------- */

export interface Pagination {
  readonly page: number;
  readonly pageSize: number;
  readonly offset: number;
}

export function normalizePagination(
  page: number | undefined,
  pageSize: number | undefined,
  defaults: { maxPageSize: number; defaultPageSize: number },
): Pagination {
  const p =
    typeof page === 'number' && Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
  const rawSize =
    typeof pageSize === 'number' && Number.isFinite(pageSize)
      ? Math.floor(pageSize)
      : defaults.defaultPageSize;
  const size = Math.min(defaults.maxPageSize, Math.max(1, rawSize));
  return { page: p, pageSize: size, offset: (p - 1) * size };
}

/** pg returns BIGINT as string; convert to a safe JS number (counts / minor units). */
export function toSafeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim().length > 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

/** Escape LIKE/ILIKE wildcards in a user-supplied search term. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/** Mask an IP-ish / visitor reference for logs (not used for API output). */
export function shortRef(value: string | null | undefined, keep = 8): string | null {
  if (!value) return null;
  return value.length <= keep ? value : `${value.slice(0, keep)}…`;
}
