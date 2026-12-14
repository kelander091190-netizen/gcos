import type { CapabilityDescriptor, ProviderCapability } from '../provider.types';

/**
 * Phase 11 Airwallex capability matrix. Deliberately fail-closed: documentation
 * research confirms Platform/Connected Account product areas, but GCOS has NO
 * approved corridor, merchant category, fees split, delayed-settlement or
 * mainland-China Payout contract. Therefore no capability is ENABLED here.
 *
 * Upgrading any status requires written Airwallex commercial/compliance
 * confirmation and a separate authorization; never infer from other regions.
 */
export const AIRWALLEX_PHASE11_CAPABILITIES: Readonly<
  Partial<Record<ProviderCapability, CapabilityDescriptor>>
> = {
  MERCHANT_ACCOUNT: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Connected Account API sandbox availability and mainland entity eligibility require Airwallex confirmation.',
  },
  ONBOARDING: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Hosted/Embedded onboarding is business-account scoped in official docs; mainland individual/individual-business eligibility unconfirmed.',
  },
  VERIFICATION: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Verification status events and retrieve semantics must be validated in approved sandbox.',
  },
  PAYMENT_CAPABILITY: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason: 'No approved merchant category, digital-goods policy or payment-method matrix yet.',
  },
  PAYMENT: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason: 'No production or sandbox credential; no live payment is authorized.',
  },
  REFUND: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Refund authority remains with frozen GCOS Refund/PAY-SM logic; provider adapter has no live authority.',
  },
  DISPUTE: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Dispute responsibility/fees depend on platform vs CA-owned payment model; unconfirmed.',
  },
  PAYOUT: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Mainland personal bank-card Payout, delayed settlement and observation-period reserve are unconfirmed.',
  },
  WEBHOOK: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'x-timestamp/x-signature HMAC-SHA256 is documented, but exact signing string requires approved sandbox contract test.',
  },
  RECONCILIATION: {
    status: 'PENDING_PROVIDER_CONFIRMATION',
    contractVersion: 'PHASE11-DOC-ONLY-2026-12-07',
    supportedCorridors: [],
    supportedCurrencies: [],
    supportedPaymentMethods: [],
    reason:
      'Report availability is documented; field-level mapping and authority semantics require sandbox validation.',
  },
};
