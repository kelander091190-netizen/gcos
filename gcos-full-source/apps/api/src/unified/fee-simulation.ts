/**
 * Phase33 C — backward-compatible extension only. Every existing export and
 * behaviour of `simulateFee` is retained. The only behavioural refinement is
 * that the fee arithmetic now uses the shared integer-only basis-point helper
 * (BigInt, HALF_UP) instead of `Math.round` on a floating-point product.
 */
import { computeBpsFeeMinor } from '../fees/fee-policy';

export type FeeBearer = 'MERCHANT' | 'BUYER';
export type RefundScenario = 'NONE' | 'FULL' | 'PARTIAL';

export interface FeeSimulationInput {
  readonly orderAmountMinor: number;
  readonly currency: string;
  readonly platformFeeBps: number;
  readonly planFeeMinor: number;
  readonly refundScenario: RefundScenario;
  readonly refundAmountMinor?: number;
  readonly feeBearer: FeeBearer;
  readonly ruleVersion: string;
}

export interface FeeSimulationResult {
  readonly mode: 'INTERNAL_SIMULATION';
  readonly ruleVersion: string;
  readonly currency: string;
  readonly platformFeeMinor: number;
  readonly planFeeMinor: number;
  readonly refundMinor: number;
  readonly buyerPayableMinor: number;
  readonly merchantNetMinor: number;
  readonly monetaryEffect: 'NONE';
}

export type FeeSimulationOutcome =
  | { readonly ok: true; readonly result: FeeSimulationResult }
  | {
      readonly ok: false;
      readonly code:
        | 'INVALID_AMOUNT'
        | 'INVALID_CURRENCY'
        | 'INVALID_FEE'
        | 'INVALID_REFUND'
        | 'FEE_EXCEEDS_ORDER';
      readonly mode: 'INTERNAL_SIMULATION';
    };

export function simulateFee(input: FeeSimulationInput): FeeSimulationOutcome {
  if (!Number.isInteger(input.orderAmountMinor) || input.orderAmountMinor < 0) {
    return { ok: false, code: 'INVALID_AMOUNT', mode: 'INTERNAL_SIMULATION' };
  }

  if (!/^[A-Z]{3}$/.test(input.currency)) {
    return { ok: false, code: 'INVALID_CURRENCY', mode: 'INTERNAL_SIMULATION' };
  }

  if (
    !Number.isInteger(input.platformFeeBps) ||
    input.platformFeeBps < 0 ||
    input.platformFeeBps > 10_000 ||
    !Number.isInteger(input.planFeeMinor) ||
    input.planFeeMinor < 0 ||
    input.ruleVersion.length === 0
  ) {
    return { ok: false, code: 'INVALID_FEE', mode: 'INTERNAL_SIMULATION' };
  }

  const refundMinor =
    input.refundScenario === 'FULL'
      ? input.orderAmountMinor
      : input.refundScenario === 'PARTIAL'
        ? (input.refundAmountMinor ?? -1)
        : 0;

  if (!Number.isInteger(refundMinor) || refundMinor < 0 || refundMinor > input.orderAmountMinor) {
    return { ok: false, code: 'INVALID_REFUND', mode: 'INTERNAL_SIMULATION' };
  }

  const platformFeeMinor = computeBpsFeeMinor(input.orderAmountMinor, input.platformFeeBps);
  const buyerPayableMinor =
    input.feeBearer === 'BUYER'
      ? input.orderAmountMinor + platformFeeMinor + input.planFeeMinor - refundMinor
      : input.orderAmountMinor - refundMinor;
  const merchantNetMinor =
    input.feeBearer === 'BUYER'
      ? input.orderAmountMinor - refundMinor
      : input.orderAmountMinor - platformFeeMinor - input.planFeeMinor - refundMinor;

  if (buyerPayableMinor < 0 || merchantNetMinor < 0) {
    return { ok: false, code: 'FEE_EXCEEDS_ORDER', mode: 'INTERNAL_SIMULATION' };
  }

  return {
    ok: true,
    result: {
      mode: 'INTERNAL_SIMULATION',
      ruleVersion: input.ruleVersion,
      currency: input.currency,
      platformFeeMinor,
      planFeeMinor: input.planFeeMinor,
      refundMinor,
      buyerPayableMinor,
      merchantNetMinor,
      monetaryEffect: 'NONE',
    },
  };
}

/**
 * Phase33 C convenience re-exports. They ADD names only; no prior export was
 * removed or renamed, so existing callers of `simulateFee` are unaffected.
 */
export { computeBpsFeeMinor, computeFee, resolveActivePolicy } from '../fees/fee-policy';
export type {
  FeeComputationOutcome,
  FeePolicy,
  FeeRuleType,
  FeeSnapshot,
} from '../fees/fee-policy.types';
