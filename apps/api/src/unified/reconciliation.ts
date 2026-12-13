export interface OrderObservation {
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly state: string;
}

export interface PaymentObservation {
  readonly paymentId: string;
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly state: string;
}

export interface LedgerObservation {
  readonly ledgerId: string;
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly direction: 'DEBIT' | 'CREDIT';
}

export type ReconciliationCode =
  | 'CONSISTENT'
  | 'ORDER_NOT_FOUND'
  | 'PAYMENT_MISSING'
  | 'LEDGER_MISSING'
  | 'AMOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'STATE_MISMATCH'
  | 'DUPLICATE_PAYMENT';

export interface ReconciliationResult {
  readonly code: ReconciliationCode;
  readonly consistent: boolean;
  readonly differences: readonly string[];
  readonly correctionApplied: false;
}

export function reconcileThreeWay(
  order: OrderObservation,
  payments: readonly PaymentObservation[],
  ledger: readonly LedgerObservation[],
): ReconciliationResult {
  const differences: string[] = [];

  if (payments.length === 0) {
    differences.push('PAYMENT_MISSING');
  }

  if (ledger.length === 0) {
    differences.push('LEDGER_MISSING');
  }

  if (payments.length > 1) {
    differences.push('DUPLICATE_PAYMENT');
  }

  for (const payment of payments) {
    if (payment.orderId !== order.orderId) {
      differences.push('ORDER_NOT_FOUND');
    }
    if (payment.amountMinor !== order.amountMinor) {
      differences.push('AMOUNT_MISMATCH');
    }
    if (payment.currency !== order.currency) {
      differences.push('CURRENCY_MISMATCH');
    }
    if (payment.state !== 'CAPTURED') {
      differences.push('STATE_MISMATCH');
    }
  }

  const credit = ledger.filter((entry) => entry.direction === 'CREDIT');
  for (const entry of credit) {
    if (entry.orderId !== order.orderId) {
      differences.push('ORDER_NOT_FOUND');
    }
    if (entry.amountMinor !== order.amountMinor) {
      differences.push('AMOUNT_MISMATCH');
    }
    if (entry.currency !== order.currency) {
      differences.push('CURRENCY_MISMATCH');
    }
  }

  const unique = [...new Set(differences)];
  return {
    code: unique.length === 0 ? 'CONSISTENT' : (unique[0] as ReconciliationCode),
    consistent: unique.length === 0,
    differences: unique,
    correctionApplied: false,
  };
}

/** Exact integer-minor parser — NUMERIC columns arrive as strings from pg. */
function parseMinor(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError('RECONCILIATION_MINOR_UNSAFE');
    return BigInt(value);
  }
  if (!/^-?\d+$/.test(value)) throw new RangeError('RECONCILIATION_MINOR_INVALID');
  return BigInt(value);
}

export interface CaseDifferenceClassification {
  readonly code: ReconciliationCode;
  readonly consistent: boolean;
  readonly differences: readonly string[];
  /** Absolute expected-minus-actual gap as an exact integer minor string. */
  readonly differenceMinor: string;
  readonly correctionApplied: false;
}

/**
 * Phase33 C: classify one stored reconciliation case using the SAME difference
 * vocabulary as `reconcileThreeWay`. Read-only classification: a case stays
 * visible until explicitly resolved through the existing open-case flow.
 */
export function classifyCaseDifference(input: {
  readonly expectedMinor: string | number | bigint;
  readonly actualMinor: string | number | bigint;
  readonly expectedCurrency: string;
  readonly actualCurrency: string;
}): CaseDifferenceClassification {
  const expected = parseMinor(input.expectedMinor);
  const actual = parseMinor(input.actualMinor);
  const differences: string[] = [];
  if (!/^[A-Z]{3}$/.test(input.expectedCurrency) || !/^[A-Z]{3}$/.test(input.actualCurrency)) {
    differences.push('CURRENCY_MISMATCH');
  } else if (input.expectedCurrency !== input.actualCurrency) {
    differences.push('CURRENCY_MISMATCH');
  }
  if (expected !== actual) differences.push('AMOUNT_MISMATCH');
  const unique = [...new Set(differences)];
  return {
    code: unique.length === 0 ? 'CONSISTENT' : (unique[0] as ReconciliationCode),
    consistent: unique.length === 0,
    differences: unique,
    differenceMinor: (expected > actual ? expected - actual : actual - expected).toString(),
    correctionApplied: false,
  };
}
