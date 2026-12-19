/**
 * P0-02 — Trusted renewal event sources.
 *
 * A merchant owner must never be able to declare `RENEW_SUCCEEDED`. Renewal
 * success is a *fact about money* and can only originate from a trusted system:
 * Payment Core internal event, a controlled outbox consumer, or an explicitly
 * authorised INTERNAL_SIMULATION handler.
 *
 * This module provides the source vocabulary and the fail-closed validator.
 * It never charges money and never contacts a provider; every accepted event
 * is labelled INTERNAL_SIMULATION until a real Payment Core integration exists.
 */

export const TRUSTED_RENEWAL_SOURCES = [
  'PAYMENT_CORE_INTERNAL_EVENT',
  'OUTBOX_CONSUMER',
  'INTERNAL_SIMULATION',
] as const;

export type TrustedRenewalSource = (typeof TRUSTED_RENEWAL_SOURCES)[number];

export interface TrustedRenewalEvent {
  /** Which trusted system produced the event. */
  readonly source: TrustedRenewalSource;
  /** Stable idempotency key supplied by the upstream system. */
  readonly eventKey: string;
  /** Target billing period, YYYY-MM. */
  readonly billingPeriodKey: string;
  /** New simulated period end (required for RENEW_SUCCEEDED). */
  readonly nextExpiresAt?: string;
  /** Optional audit note. */
  readonly reason?: string;
  /**
   * Fact mode MUST be INTERNAL_SIMULATION while no real Payment Core is wired.
   * A caller claiming a real payment fact without authorization is rejected.
   */
  readonly factMode: 'INTERNAL_SIMULATION';
}

export type TrustedRenewalValidationCode = 'VALID' | 'INVALID_SOURCE' | 'INVALID_FACT_MODE';

export interface TrustedRenewalValidation {
  readonly code: TrustedRenewalValidationCode;
  readonly accepted: boolean;
}

/** Pure, fail-closed validation of an internal renewal event envelope. */
export function validateTrustedRenewalEvent(event: TrustedRenewalEvent): TrustedRenewalValidation {
  if (!TRUSTED_RENEWAL_SOURCES.includes(event.source)) {
    return { code: 'INVALID_SOURCE', accepted: false };
  }
  if (event.factMode !== 'INTERNAL_SIMULATION') {
    return { code: 'INVALID_FACT_MODE', accepted: false };
  }
  return { code: 'VALID', accepted: true };
}

/** Fixed disclosure attached to every trusted renewal acknowledgement. */
export const TRUSTED_RENEWAL_DISCLOSURE = {
  mode: 'INTERNAL_SIMULATION',
  chargeStatus: 'NOT_PRICED',
  monetaryEffect: 'NONE',
  paymentProviderCalled: false,
} as const;
