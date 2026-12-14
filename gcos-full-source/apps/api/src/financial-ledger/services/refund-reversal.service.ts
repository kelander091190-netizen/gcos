import {
  computeRefundTargets,
  decideReversalAccount,
  type ReversalAccountDecision,
  type ReversalAccountDecisionInput,
} from '../domain/refund-policy';

/** Domain façade for refund target calculation and account-direction policy. */
export class RefundReversalService {
  computeTargets(
    args: Parameters<typeof computeRefundTargets>[0],
  ): ReturnType<typeof computeRefundTargets> {
    return computeRefundTargets(args);
  }

  decideAccounts(input: ReversalAccountDecisionInput): ReversalAccountDecision {
    return decideReversalAccount(input);
  }
}
