import type { MockRefundPort, MockRefundResult } from '../refund.ports';
import { sha256Hex } from '../refund.evidence';

/**
 * v1 Mock-only refund adapter. It never calls a Provider, never moves funds and
 * never reads real keys. Every result is explicitly mock evidence.
 */
export class MockRefundAdapter implements MockRefundPort {
  async execute(input: {
    readonly refundId: string;
    readonly tenantId: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';
  }): Promise<MockRefundResult> {
    const base = {
      refundId: input.refundId,
      tenantId: input.tenantId,
      amountMinor: input.amountMinor.toString(),
      currency: input.currency,
      scenario: input.scenario,
    };
    const digest = sha256Hex({ ...base, witness: `MOCK_REFUND_${input.scenario}` });
    const providerRefundReference = `MOCK-RF-${sha256Hex(base).slice(0, 24)}`;

    switch (input.scenario) {
      case 'SUCCESS':
        return {
          providerStatus: 'SUCCEEDED',
          providerRefundReference,
          evidenceDigest: digest,
          providerFundSource: 'GCOS_CASH_CLEARING',
          providerRefundConfirmed: true,
          reasonCode: 'MOCK_REFUND_SUCCESS',
        };
      case 'FAIL':
        return {
          providerStatus: 'FAILED',
          providerRefundReference,
          evidenceDigest: digest,
          providerFundSource: 'GCOS_CASH_CLEARING',
          providerRefundConfirmed: false,
          reasonCode: 'MOCK_REFUND_FAILED_TRUSTED',
        };
      case 'UNKNOWN':
        return {
          providerStatus: 'UNKNOWN',
          providerRefundReference,
          evidenceDigest: digest,
          providerFundSource: 'UNKNOWN',
          providerRefundConfirmed: false,
          reasonCode: 'MOCK_REFUND_UNKNOWN',
        };
      case 'DUPLICATE':
        return {
          providerStatus: 'DUPLICATE',
          providerRefundReference,
          evidenceDigest: digest,
          providerFundSource: 'GCOS_CASH_CLEARING',
          providerRefundConfirmed: false,
          reasonCode: 'MOCK_REFUND_DUPLICATE',
        };
      case 'CONFLICT':
        return {
          providerStatus: 'CONFLICT',
          providerRefundReference,
          evidenceDigest: sha256Hex({ ...base, witness: 'MOCK_REFUND_CONFLICT_ALTERNATE' }),
          providerFundSource: 'UNKNOWN',
          providerRefundConfirmed: false,
          reasonCode: 'MOCK_REFUND_EVIDENCE_CONFLICT',
        };
    }
  }
}
