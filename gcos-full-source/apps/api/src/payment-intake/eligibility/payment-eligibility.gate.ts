/**
 * PAY-003/PAY-013 combined eligibility gate.
 *
 * Two INDEPENDENT fail-closed conditions must both pass before a mock payment
 * may proceed:
 *   1. deployment environment allows MOCK payment (existing environment gate);
 *   2. the local mock/sandbox provider-capability model declares the requested
 *      capability ELIGIBLE (new PAY-003 capability-level gate).
 *
 * No real provider, real credential or real fund is touched. PAY-013 stays
 * BLOCKED_AUTH: a real-provider capability is never eligible here.
 */
import { Injectable } from '@nestjs/common';
import { mockPaymentAllowed } from '../../common/deployment-environment';
import {
  evaluateCapabilityEligibility,
  MOCK_PROVIDER_ID,
  type EligibilityCode,
  type EligibilityDecision,
  type PaymentCapability,
} from './mock-sandbox-capability.model';

export interface MerchantPaymentEligibilityInput {
  readonly providerId: string;
  readonly capability: PaymentCapability;
}

export interface MerchantPaymentEligibilityResult extends EligibilityDecision {
  readonly environmentAllowed: boolean;
  readonly allowed: boolean;
  readonly mode: 'MOCK_ONLY';
}

function result(
  decision: EligibilityDecision,
  environmentAllowed: boolean,
): MerchantPaymentEligibilityResult {
  return {
    ...decision,
    environmentAllowed,
    allowed: decision.eligible && environmentAllowed,
    mode: 'MOCK_ONLY',
  };
}

@Injectable()
export class MerchantPaymentEligibilityGate {
  /**
   * @param env explicit env object for deterministic tests; production callers
   *   leave it undefined so the real process environment is used.
   */
  evaluate(
    input: MerchantPaymentEligibilityInput,
    env: NodeJS.ProcessEnv = process.env,
  ): MerchantPaymentEligibilityResult {
    const capability = evaluateCapabilityEligibility(input);
    const environmentAllowed = mockPaymentAllowed(env);
    if (!environmentAllowed) {
      return result(
        {
          ...capability,
          eligible: false,
          code: 'ENVIRONMENT_DISABLED',
          reason: 'Mock payment is not allowed in this deployment environment.',
        },
        false,
      );
    }
    return result(capability, true);
  }

  /** Shortcut for the authorizer MOCK_ONLY payment path used by OrderService. */
  assertMockPaymentAllowed(env: NodeJS.ProcessEnv = process.env): MerchantPaymentEligibilityResult {
    return this.evaluate({ providerId: MOCK_PROVIDER_ID, capability: 'PAYMENT' }, env);
  }

  /** Denial code suitable for an API error envelope. */
  static denialCode(decision: MerchantPaymentEligibilityResult): EligibilityCode {
    return decision.code;
  }
}
