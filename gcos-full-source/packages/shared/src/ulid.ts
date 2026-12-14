/**
 * ULID utilities. ID format per docs/07 tenantId pattern:
 * ^[0-9A-HJKMNP-TV-Z]{26}$ (Crockford base32, 26 chars).
 * M1-A.1: generator/validator only; BASE-008 is the authoritative decision.
 */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function isUlid(value: string): boolean {
  return ULID_RE.test(value);
}

/** Deterministic-length ULID-like id for tests/dev (time-prefixed, random tail). */
export function newUlid(now = Date.now(), random = Math.random): string {
  let time = now;
  let prefix = '';
  for (let i = 0; i < 10; i += 1) {
    prefix = CROCKFORD[time % 32] + prefix;
    time = Math.floor(time / 32);
  }
  let tail = '';
  for (let i = 0; i < 16; i += 1) {
    tail += CROCKFORD[Math.floor(random() * 32)];
  }
  const id = prefix + tail;
  if (!isUlid(id)) throw new Error('generated id failed ULID validation');
  return id;
}
