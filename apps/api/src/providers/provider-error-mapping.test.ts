import { describe, expect, it } from 'vitest';
import {
  classifyProviderFailure,
  isRetryableCategory,
  PROVIDER_ERROR_CATEGORIES,
  toProviderApiError,
} from './provider-error-mapping';
import type { ProviderFailureCode } from './provider.types';

describe('Phase33 unified Provider error mapping', () => {
  it('maps all 11 categories to existing ProviderFailureCode values, fail-closed', () => {
    expect(PROVIDER_ERROR_CATEGORIES).toHaveLength(11);
    const allowed: ProviderFailureCode[] = [
      'NOT_CONFIGURED',
      'UNSUPPORTED_BY_PROVIDER',
      'PENDING_PROVIDER_CONFIRMATION',
      'PROVIDER_RESTRICTED',
      'BINDING_MISMATCH',
      'EVIDENCE_MISMATCH',
      'IDEMPOTENCY_CONFLICT',
      'PROVIDER_TIMEOUT_UNKNOWN',
      'PROVIDER_ERROR',
      'INVALID_ARGUMENT',
    ];
    for (const category of PROVIDER_ERROR_CATEGORIES) {
      const error = classifyProviderFailure({
        category,
        providerId: 'airwallex',
        capability: 'PAYMENT',
      });
      expect(allowed).toContain(error.code);
      expect(error.authoritative).toBe(false);
      expect(error.retryable).toBe(isRetryableCategory(category));
    }
  });

  it('never copies raw Provider detail into the error or browser envelope', () => {
    const secret = 'SECRET_BODY_WITH_CARD_4111111111111111';
    const error = classifyProviderFailure({
      category: 'TEMPORARY_UNAVAILABLE',
      providerId: 'airwallex',
      capability: 'PAYMENT',
      rawProviderDetail: { body: secret, token: 'sk_live_xxx' },
    });
    expect(JSON.stringify(error)).not.toContain(secret);
    expect(error.message).toBe('PROVIDER_TEMPORARILY_UNAVAILABLE');

    const envelope = toProviderApiError('AUTHENTICATION_FAILED', 'req-1');
    expect(JSON.stringify(envelope)).not.toContain('sk_live');
    expect(envelope.error.message).toBe('PROVIDER_AUTHENTICATION_FAILED');
    expect(envelope.error.request_id).toBe('req-1');
  });

  it('distinguishes timeout/unknown outcome from invalid argument', () => {
    const timeout = classifyProviderFailure({
      category: 'TIMEOUT',
      providerId: 'airwallex',
      capability: 'PAYMENT',
    });
    const invalid = classifyProviderFailure({
      category: 'INVALID_ARGUMENT',
      providerId: 'airwallex',
      capability: 'PAYMENT',
    });
    expect(timeout.code).toBe('PROVIDER_TIMEOUT_UNKNOWN');
    expect(timeout.retryable).toBe(true);
    expect(invalid.code).toBe('INVALID_ARGUMENT');
    expect(invalid.retryable).toBe(false);
    expect(
      classifyProviderFailure({
        category: 'REFUND_UNSUPPORTED',
        providerId: 'airwallex',
        capability: 'REFUND',
      }).code,
    ).toBe('UNSUPPORTED_BY_PROVIDER');
  });
});
