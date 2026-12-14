import { V1_ZERO_FEE_MAPPING, type AccountMapping } from '../domain/account';
import { V1_POLICY_VERSION } from '../domain/policy';
import type { QuoteFinancialSnapshot } from '../domain/quote-snapshot';

type V1EventType =
  'PAYMENT_CAPTURED' | 'ORDER_UNPAID' | 'PROVIDER_FEE' | 'SETTLEMENT' | 'REFUND' | 'TAX';

const OBSERVATION_MAPPINGS: Readonly<Record<string, AccountMapping>> = Object.freeze({
  ORDER_UNPAID: {
    policyVersion: V1_POLICY_VERSION,
    eventType: 'ORDER_UNPAID',
    sourceDomain: 'ORDER',
    debitAccountCode: '9000-MERCHANT-PROCEEDS-OBS',
    creditAccountCode: '9000-MERCHANT-PROCEEDS-OBS',
    currencyScope: 'TRANSACTION',
    status: 'OBSERVATION_ONLY',
  },
  PROVIDER_FEE: {
    policyVersion: V1_POLICY_VERSION,
    eventType: 'PROVIDER_FEE',
    sourceDomain: 'PROVIDER',
    debitAccountCode: '9020-PROVIDER-FEE-OBS',
    creditAccountCode: '9020-PROVIDER-FEE-OBS',
    currencyScope: 'TRANSACTION',
    status: 'OBSERVATION_ONLY',
  },
  SETTLEMENT: {
    policyVersion: V1_POLICY_VERSION,
    eventType: 'SETTLEMENT',
    sourceDomain: 'SETTLEMENT',
    debitAccountCode: '9010-PROVIDER-SETTLEMENT-OBS',
    creditAccountCode: '9010-PROVIDER-SETTLEMENT-OBS',
    currencyScope: 'TRANSACTION',
    status: 'OBSERVATION_ONLY',
  },
  REFUND: {
    policyVersion: V1_POLICY_VERSION,
    eventType: 'REFUND',
    sourceDomain: 'REFUND',
    debitAccountCode: '9000-MERCHANT-PROCEEDS-OBS',
    creditAccountCode: '9000-MERCHANT-PROCEEDS-OBS',
    currencyScope: 'TRANSACTION',
    status: 'OBSERVATION_ONLY',
  },
  TAX: {
    policyVersion: V1_POLICY_VERSION,
    eventType: 'TAX',
    sourceDomain: 'FEE',
    debitAccountCode: '9020-PROVIDER-FEE-OBS',
    creditAccountCode: '9020-PROVIDER-FEE-OBS',
    currencyScope: 'TRANSACTION',
    status: 'OBSERVATION_ONLY',
  },
});

/** v1 account mapping policy: zero fees + observation-only facts. */
export class AccountMappingProvider {
  resolvePayment(snapshot: QuoteFinancialSnapshot): AccountMapping {
    if (snapshot.feePolicyVersion !== V1_POLICY_VERSION)
      throw new Error('FEE_POLICY_VERSION_MISMATCH');
    if (snapshot.buyerPlatformFeeMinor > 0n || snapshot.merchantCommissionMinor > 0n) {
      throw new Error('V1_REAL_REVENUE_POLICY_MISSING');
    }
    return V1_ZERO_FEE_MAPPING;
  }

  resolveObservation(eventType: V1EventType): AccountMapping {
    const mapping = OBSERVATION_MAPPINGS[eventType];
    if (!mapping) throw new Error('ACCOUNT_MAPPING_UNKNOWN');
    return mapping;
  }
}
