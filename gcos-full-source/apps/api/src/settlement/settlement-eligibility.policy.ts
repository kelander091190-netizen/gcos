import {
  SettlementEligibilityDecision,
  SettlementFactMode,
  SettlementIneligibleReason,
  SettlementPolicyInput,
} from './types';

/**
 * Pure Phase 13 policy. It never calls a Provider and never reads or writes
 * money state. With no verified Provider fact the result is always ineligible
 * and labelled UNVERIFIED / MOCK.
 */
export function evaluateSettlementEligibility(
  input: SettlementPolicyInput,
): SettlementEligibilityDecision {
  const reasons: SettlementIneligibleReason[] = [];
  const providerVerified =
    input.providerFunds.payoutEligibilityStatus === 'ELIGIBLE' &&
    input.providerFunds.statusSource === 'VERIFIED' &&
    typeof input.providerFunds.verifiedAt === 'string' &&
    input.providerFunds.verifiedAt.length > 0;

  if (!providerVerified) reasons.push('PROVIDER_FUNDS_NOT_VERIFIED');
  if (!input.capabilityEnabled) reasons.push('CAPABILITY_NOT_ENABLED');
  if (input.fulfillment.total === 0 || input.fulfillment.fulfilled < input.fulfillment.total) {
    reasons.push('FULFILLMENT_INCOMPLETE');
  }
  if (input.refunds.active > 0) reasons.push('REFUND_IN_PROGRESS');
  if (input.disputes.open > 0) reasons.push('DISPUTE_OPEN');
  if (input.observation.count === 0) reasons.push('OBSERVATION_PERIOD_NOT_SATISFIED');

  let factMode: SettlementFactMode = 'UNVERIFIED';
  if (input.observation.factMode === 'SIMULATED_MOCK_ONLY') factMode = 'MOCK';
  if (providerVerified && input.observation.factMode === 'OBSERVATION_ONLY') {
    factMode = 'OBSERVATION_ONLY';
  }

  return { eligible: reasons.length === 0, reasons, factMode };
}
