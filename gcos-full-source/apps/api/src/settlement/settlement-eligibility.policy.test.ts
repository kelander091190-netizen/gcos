import { describe, expect, it } from 'vitest';
import { evaluateSettlementEligibility } from './settlement-eligibility.policy';
import { SettlementPolicyInput } from './types';

const unconfigured: SettlementPolicyInput = {
  capabilityEnabled: false,
  providerFunds: {
    payoutEligibilityStatus: 'NOT_CONFIGURED',
    statusSource: 'UNVERIFIED',
    verifiedAt: null,
  },
  fulfillment: { total: 0, fulfilled: 0 },
  refunds: { active: 0 },
  disputes: { open: 0 },
  observation: { count: 0, factMode: 'UNVERIFIED' },
};

const verified: SettlementPolicyInput = {
  capabilityEnabled: true,
  providerFunds: {
    payoutEligibilityStatus: 'ELIGIBLE',
    statusSource: 'VERIFIED',
    verifiedAt: '2026-12-07T00:00:00.000Z',
  },
  fulfillment: { total: 2, fulfilled: 2 },
  refunds: { active: 0 },
  disputes: { open: 0 },
  observation: { count: 1, factMode: 'OBSERVATION_ONLY' },
};

describe('settlement eligibility policy', () => {
  it('fails closed with no verified Provider fact', () => {
    const result = evaluateSettlementEligibility(unconfigured);
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain('PROVIDER_FUNDS_NOT_VERIFIED');
    expect(result.factMode).toBe('UNVERIFIED');
  });

  it('labels simulated observations as MOCK and still denies', () => {
    const result = evaluateSettlementEligibility({
      ...unconfigured,
      observation: { count: 1, factMode: 'SIMULATED_MOCK_ONLY' },
    });
    expect(result.eligible).toBe(false);
    expect(result.factMode).toBe('MOCK');
  });

  it('rejects verified Provider facts when a dispute is open', () => {
    const result = evaluateSettlementEligibility({
      ...verified,
      disputes: { open: 1 },
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain('DISPUTE_OPEN');
  });

  it('rejects incomplete fulfillment, active refunds and missing observation', () => {
    const result = evaluateSettlementEligibility({
      ...verified,
      fulfillment: { total: 2, fulfilled: 1 },
      refunds: { active: 1 },
      observation: { count: 0, factMode: 'UNVERIFIED' },
    });
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        'FULFILLMENT_INCOMPLETE',
        'REFUND_IN_PROGRESS',
        'OBSERVATION_PERIOD_NOT_SATISFIED',
      ]),
    );
    expect(result.eligible).toBe(false);
  });

  it('allows only when every domain and capability gate pass', () => {
    const result = evaluateSettlementEligibility(verified);
    expect(result).toEqual({ eligible: true, reasons: [], factMode: 'OBSERVATION_ONLY' });
  });
});
