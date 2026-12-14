export const JOURNAL_DIRECTIONS = ['DEBIT', 'CREDIT'] as const;
export type JournalDirection = (typeof JOURNAL_DIRECTIONS)[number];

export const ACCOUNT_TYPES = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'CONTRA_REVENUE',
  'EXPENSE',
  'CLEARING',
  'MEMO_OBSERVATION',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface FinancialAccount {
  readonly code: string;
  readonly type: AccountType;
  readonly postingEnabled: boolean;
}

import { V1_POLICY_VERSION } from './policy';

/** Chart of Accounts boundary from FINAL_FINANCIAL_LEDGER_DESIGN.md §3. */
export const FINANCIAL_ACCOUNTS: Readonly<Record<string, FinancialAccount>> = Object.freeze({
  '1200-BUYER-FEE-AR': { code: '1200-BUYER-FEE-AR', type: 'ASSET', postingEnabled: true },
  '1210-MERCH-COMM-AR': { code: '1210-MERCH-COMM-AR', type: 'ASSET', postingEnabled: true },
  '1300-GCOS-CASH-CLEARING': {
    code: '1300-GCOS-CASH-CLEARING',
    type: 'CLEARING',
    postingEnabled: true,
  },
  '2000-PROVIDER-FEE-AP': {
    code: '2000-PROVIDER-FEE-AP',
    type: 'LIABILITY',
    postingEnabled: false,
  },
  '4000-BUYER-FEE-REV': { code: '4000-BUYER-FEE-REV', type: 'REVENUE', postingEnabled: true },
  '4010-MERCH-COMM-REV': { code: '4010-MERCH-COMM-REV', type: 'REVENUE', postingEnabled: true },
  '4100-BUYER-FEE-CONTRA': {
    code: '4100-BUYER-FEE-CONTRA',
    type: 'CONTRA_REVENUE',
    postingEnabled: true,
  },
  '4110-MERCH-COMM-CONTRA': {
    code: '4110-MERCH-COMM-CONTRA',
    type: 'CONTRA_REVENUE',
    postingEnabled: true,
  },
  '5000-PROVIDER-PROCESSING-FEE': {
    code: '5000-PROVIDER-PROCESSING-FEE',
    type: 'EXPENSE',
    postingEnabled: false,
  },
  '5010-PROVIDER-REFUND-FEE': {
    code: '5010-PROVIDER-REFUND-FEE',
    type: 'EXPENSE',
    postingEnabled: false,
  },
  '5020-PROVIDER-DISPUTE-FEE': {
    code: '5020-PROVIDER-DISPUTE-FEE',
    type: 'EXPENSE',
    postingEnabled: false,
  },
  '5030-PROVIDER-FX-FEE': { code: '5030-PROVIDER-FX-FEE', type: 'EXPENSE', postingEnabled: false },
  '9000-MERCHANT-PROCEEDS-OBS': {
    code: '9000-MERCHANT-PROCEEDS-OBS',
    type: 'MEMO_OBSERVATION',
    postingEnabled: false,
  },
  '9010-PROVIDER-SETTLEMENT-OBS': {
    code: '9010-PROVIDER-SETTLEMENT-OBS',
    type: 'MEMO_OBSERVATION',
    postingEnabled: false,
  },
  '9020-PROVIDER-FEE-OBS': {
    code: '9020-PROVIDER-FEE-OBS',
    type: 'MEMO_OBSERVATION',
    postingEnabled: false,
  },
});

export function getAccount(code: string): FinancialAccount | null {
  return FINANCIAL_ACCOUNTS[code] ?? null;
}

export function assertPostableAccount(code: string): FinancialAccount {
  const account = getAccount(code);
  if (!account) throw new Error('ACCOUNT_MAPPING_UNKNOWN');
  if (account.type === 'MEMO_OBSERVATION' || !account.postingEnabled) {
    throw new Error('ACCOUNT_NOT_POSTABLE');
  }
  return account;
}

export interface AccountMapping {
  readonly policyVersion: number;
  readonly eventType: string;
  readonly sourceDomain: string;
  readonly debitAccountCode: string;
  readonly creditAccountCode: string;
  readonly currencyScope: 'TRANSACTION';
  readonly status: 'ENABLED' | 'OBSERVATION_ONLY';
}

export const V1_ZERO_FEE_MAPPING: AccountMapping = Object.freeze({
  policyVersion: V1_POLICY_VERSION,
  eventType: 'PAYMENT_CAPTURED',
  sourceDomain: 'PAYMENT',
  debitAccountCode: '',
  creditAccountCode: '',
  currencyScope: 'TRANSACTION',
  status: 'OBSERVATION_ONLY',
});

export function isObservationCode(code: string): boolean {
  return code.startsWith('9');
}
