import { createHash } from 'node:crypto';
import { RequestHashV2Error } from '../quote/quote-request-hash-v2';

/**
 * Checkout idempotency fingerprint — D-4 (APPROVED — A), design §3 of
 * CHECKOUT_IDEMPOTENCY_AND_RECOVERY.
 *
 * scope = (buyer_ref, idempotency_key)
 * fingerprint = sha256(canonical_json({
 *   cartId, quoteId, cartVersion, requestHashV2,
 *   termsVersion, regionCode, endpointVersion
 * }))
 *
 * PURE: no DB, no clock, no token, no amount, no payment state.
 * x-request-id is a trace id and MUST NOT be used as the idempotency key.
 */
export interface CheckoutFingerprintInput {
  readonly cartId: string;
  readonly quoteId: string;
  readonly cartVersion: number;
  readonly requestHashV2: string;
  readonly termsVersion: string;
  readonly regionCode: string;
  readonly endpointVersion: string;
}

const HASH64_RE = /^[0-9a-f]{64}$/;

function fail(code: string, message: string): never {
  throw new RequestHashV2Error(code, message);
}

function assertNonEmpty(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    fail('FP_FIELD_INVALID', `${label}: expected non-empty string (<=128)`);
  }
}

/** Validate the client-supplied Idempotency-Key (fail-closed). */
export function assertIdempotencyKey(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    fail('FP_IDEM_KEY_INVALID', 'Idempotency-Key: expected 8-128 char string');
  }
  if (!/^[A-Za-z0-9._:-]+$/.test(value)) {
    fail('FP_IDEM_KEY_INVALID', 'Idempotency-Key: invalid characters');
  }
  return value;
}

/** Compute the deterministic request fingerprint (64-char lowercase hex). */
export function computeCheckoutFingerprint(input: CheckoutFingerprintInput): string {
  assertNonEmpty(input.cartId, 'cartId');
  assertNonEmpty(input.quoteId, 'quoteId');
  if (!Number.isSafeInteger(input.cartVersion) || input.cartVersion < 0) {
    fail('FP_CART_VERSION_INVALID', 'cartVersion: expected non-negative safe integer');
  }
  if (!HASH64_RE.test(input.requestHashV2)) {
    fail('FP_REQUEST_HASH_INVALID', 'requestHashV2: expected 64-char lowercase hex (v2)');
  }
  assertNonEmpty(input.termsVersion, 'termsVersion');
  assertNonEmpty(input.regionCode, 'regionCode');
  assertNonEmpty(input.endpointVersion, 'endpointVersion');

  // Lexicographically sorted keys, no whitespace, integers only.
  const canonical = [
    '"cartId":' + JSON.stringify(input.cartId),
    '"cartVersion":' + input.cartVersion,
    '"endpointVersion":' + JSON.stringify(input.endpointVersion),
    '"quoteId":' + JSON.stringify(input.quoteId),
    '"regionCode":' + JSON.stringify(input.regionCode),
    '"requestHashV2":' + JSON.stringify(input.requestHashV2),
    '"termsVersion":' + JSON.stringify(input.termsVersion),
  ].join(',');
  return createHash('sha256').update(`{${canonical}}`, 'utf8').digest('hex');
}
