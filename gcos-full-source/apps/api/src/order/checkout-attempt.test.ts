import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { RequestHashV2Error } from '../quote/quote-request-hash-v2';
import {
  computeCheckoutFingerprint,
  assertIdempotencyKey,
  type CheckoutFingerprintInput,
} from './checkout-fingerprint';
import {
  decideCheckoutAttempt,
  PENDING_TIMEOUT_DECISION_ERROR,
  type PersistedCheckoutAttempt,
} from './checkout-attempt';

const H = (s: string) => createHash('sha256').update(s).digest('hex');

function fpInput(): CheckoutFingerprintInput {
  return {
    cartId: 'cart-1',
    quoteId: '01J00000000000000000000031',
    cartVersion: 3,
    requestHashV2: H('v2-hash'),
    termsVersion: 'terms-2026-01',
    regionCode: 'CN',
    endpointVersion: 'v1',
  };
}

function attempt(patch: Partial<PersistedCheckoutAttempt> = {}): PersistedCheckoutAttempt {
  return {
    status: 'pending',
    attemptId: null,
    fingerprint: H('fp'),
    orderId: null,
    orderNo: null,
    resultDigest: null,
    errorCode: null,
    expiresAt: '2026-12-02T00:10:00.000Z',
    ...patch,
  };
}

describe('computeCheckoutFingerprint (D-4)', () => {
  it('is deterministic and does not include token/amount/request-id', () => {
    const a = computeCheckoutFingerprint(fpInput());
    const b = computeCheckoutFingerprint(fpInput());
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when any bound field changes', () => {
    const base = computeCheckoutFingerprint(fpInput());
    for (const key of [
      'cartId',
      'quoteId',
      'requestHashV2',
      'termsVersion',
      'regionCode',
      'endpointVersion',
    ] as const) {
      const mutated = { ...fpInput(), [key]: key === 'requestHashV2' ? H('other') : 'changed' };
      expect(computeCheckoutFingerprint(mutated)).not.toBe(base);
    }
    expect(computeCheckoutFingerprint({ ...fpInput(), cartVersion: 4 })).not.toBe(base);
  });

  it('fails closed on invalid idempotency key and bad v2 hash', () => {
    expect(() => assertIdempotencyKey('')).toThrow(RequestHashV2Error);
    expect(() => assertIdempotencyKey('bad key!')).toThrow(RequestHashV2Error);
    expect(assertIdempotencyKey('idem-uuid-1234')).toBe('idem-uuid-1234');
    expect(() => computeCheckoutFingerprint({ ...fpInput(), requestHashV2: 'not-a-hash' })).toThrow(
      RequestHashV2Error,
    );
  });
});

describe('decideCheckoutAttempt (D-4 / D-10)', () => {
  const NOW = Date.parse('2026-12-02T00:05:00.000Z');

  it('PROCEED when no attempt exists', () => {
    expect(decideCheckoutAttempt(null, H('fp'), {}, NOW)).toEqual({ action: 'PROCEED' });
  });

  it('succeeded + same fingerprint replays first result, no token', () => {
    const d = decideCheckoutAttempt(
      attempt({ status: 'succeeded', orderId: 'order-1', orderNo: 'GC-1', resultDigest: H('r') }),
      H('fp'),
      {},
      NOW,
    );
    expect(d).toEqual({
      action: 'REPLAY_SUCCESS',
      orderId: 'order-1',
      orderNo: 'GC-1',
      resultDigest: H('r'),
      attemptId: null,
    });
  });

  it('same key + different fingerprint => CONFLICT in any status', () => {
    for (const status of ['pending', 'succeeded', 'failed', 'conflict', 'abandoned'] as const) {
      const d = decideCheckoutAttempt(attempt({ status }), H('different'), {}, NOW);
      expect(d).toEqual({ action: 'CONFLICT' });
    }
  });

  it('failed replays classified error; conflict replays conflict', () => {
    expect(
      decideCheckoutAttempt(
        attempt({ status: 'failed', errorCode: 'QUOTE_EXPIRED' }),
        H('fp'),
        {},
        NOW,
      ),
    ).toEqual({ action: 'REPLAY_ERROR', errorCode: 'QUOTE_EXPIRED' });
    expect(decideCheckoutAttempt(attempt({ status: 'conflict' }), H('fp'), {}, NOW)).toEqual({
      action: 'CONFLICT',
    });
  });

  it('pending with NO frozen timeout fails closed (never invents a value)', () => {
    expect(() => decideCheckoutAttempt(attempt(), H('fp'), {}, NOW)).toThrow(RequestHashV2Error);
    try {
      decideCheckoutAttempt(attempt(), H('fp'), {}, NOW);
    } catch (e) {
      expect((e as RequestHashV2Error).code).toBe(PENDING_TIMEOUT_DECISION_ERROR);
    }
    expect(() => decideCheckoutAttempt(attempt(), H('fp'), { pendingTimeoutMs: 0 }, NOW)).toThrow(
      RequestHashV2Error,
    );
  });

  it('pending within an EXPLICIT frozen window => RECOVER_PENDING', () => {
    const d = decideCheckoutAttempt(attempt(), H('fp'), { pendingTimeoutMs: 15 * 60 * 1000 }, NOW);
    expect(d).toEqual({ action: 'RECOVER_PENDING' });
  });

  it('pending past the window => ABANDON_PENDING (explicit recovery)', () => {
    const later = Date.parse('2026-12-02T00:20:00.000Z');
    const d = decideCheckoutAttempt(
      attempt(),
      H('fp'),
      { pendingTimeoutMs: 15 * 60 * 1000 },
      later,
    );
    expect(d).toEqual({ action: 'ABANDON_PENDING' });
  });

  it('abandoned never auto-retries', () => {
    expect(decideCheckoutAttempt(attempt({ status: 'abandoned' }), H('fp'), {}, NOW)).toEqual({
      action: 'ABANDON_PENDING',
    });
  });

  it('succeeded without orderId is inconsistent and fails closed', () => {
    expect(() => decideCheckoutAttempt(attempt({ status: 'succeeded' }), H('fp'), {}, NOW)).toThrow(
      RequestHashV2Error,
    );
  });
});
