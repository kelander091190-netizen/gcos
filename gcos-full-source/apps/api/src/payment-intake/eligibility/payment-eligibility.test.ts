import { describe, expect, it } from 'vitest';
import {
  evaluateCapabilityEligibility,
  getCapabilityDeclaration,
  MOCK_PROVIDER_ID,
} from './mock-sandbox-capability.model';
import { MerchantPaymentEligibilityGate } from './payment-eligibility.gate';

/**
 * PAY-003/PAY-013: the capability gate is local mock/sandbox only. Real
 * providers are never eligible, and the environment gate is independent.
 */
const DEV = { NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: 'true' } as NodeJS.ProcessEnv;
const PROD = { NODE_ENV: 'production', MOCK_PAYMENT_ENABLED: 'true' } as NodeJS.ProcessEnv;

describe('PAY-003 provider-capability eligibility model', () => {
  it('declares exactly one enabled capability: MOCK_ONLY PAYMENT in SANDBOX', () => {
    const payment = evaluateCapabilityEligibility({
      providerId: MOCK_PROVIDER_ID,
      capability: 'PAYMENT',
    });
    expect(payment.eligible).toBe(true);
    expect(payment.code).toBe('ELIGIBLE');
    expect(payment.factMode).toBe('MOCK_ONLY');

    for (const capability of ['REFUND', 'PAYOUT', 'RECONCILIATION', 'WEBHOOK'] as const) {
      expect(
        evaluateCapabilityEligibility({ providerId: MOCK_PROVIDER_ID, capability }).eligible,
      ).toBe(false);
    }
  });

  it('fail-closes any real provider as authorization required (PAY-013)', () => {
    const real = evaluateCapabilityEligibility({
      providerId: 'airwallex',
      capability: 'PAYMENT',
    });
    expect(real.eligible).toBe(false);
    expect(real.code).toBe('CAPABILITY_AUTHORIZATION_REQUIRED');
    expect(getCapabilityDeclaration('airwallex', 'PAYMENT')).toBeNull();
  });

  it('denies an unknown capability', () => {
    const decision = evaluateCapabilityEligibility({
      providerId: MOCK_PROVIDER_ID,
      capability: 'UNKNOWN' as never,
    });
    expect(decision.code).toBe('PROVIDER_UNSUPPORTED');
  });
});

describe('PAY-003 combined gate', () => {
  const gate = new MerchantPaymentEligibilityGate();

  it('allows the mock payment path only when environment AND capability pass', () => {
    const allowed = gate.evaluate(
      { providerId: MOCK_PROVIDER_ID, capability: 'PAYMENT' },
      DEV,
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.environmentAllowed).toBe(true);
  });

  it('denies in production even when the capability is eligible', () => {
    const denied = gate.evaluate(
      { providerId: MOCK_PROVIDER_ID, capability: 'PAYMENT' },
      PROD,
    );
    expect(denied.allowed).toBe(false);
    expect(denied.code).toBe('ENVIRONMENT_DISABLED');
  });

  it('denies a real provider in an otherwise eligible environment', () => {
    const denied = gate.evaluate(
      { providerId: 'airwallex', capability: 'PAYMENT' },
      DEV,
    );
    expect(denied.allowed).toBe(false);
    expect(denied.code).toBe('CAPABILITY_AUTHORIZATION_REQUIRED');
  });

  it('assertMockPaymentAllowed mirrors the two independent gates', () => {
    expect(gate.assertMockPaymentAllowed(DEV).allowed).toBe(true);
    expect(gate.assertMockPaymentAllowed(PROD).allowed).toBe(false);
    expect(gate.assertMockPaymentAllowed({ NODE_ENV: 'development' }).allowed).toBe(false);
  });
});
