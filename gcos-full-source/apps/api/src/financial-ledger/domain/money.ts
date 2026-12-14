/** Exact integer money helpers for the GCOS financial ledger. */
export const MAX_MINOR_UNITS = 9_007_199_254_740_991n;

export type CurrencyCode = string;

export function assertMinorAmount(value: bigint, label = 'amount'): void {
  if (typeof value !== 'bigint') throw new Error('MINOR_AMOUNT_NOT_BIGINT');
  if (value < 0n || value > MAX_MINOR_UNITS) {
    throw new Error(`MINOR_AMOUNT_OUT_OF_RANGE:${label}`);
  }
}

export function assertPositiveMinorAmount(value: bigint, label = 'amount'): void {
  assertMinorAmount(value, label);
  if (value === 0n) throw new Error(`MINOR_AMOUNT_ZERO:${label}`);
}

export function assertCurrency(value: string): void {
  if (!/^[A-Z]{3}$/.test(value)) throw new Error('CURRENCY_INVALID');
}

/** Integer half-up rounding. Negative numerators are rejected by design. */
export function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n) throw new Error('ROUND_NUMERATOR_NEGATIVE');
  if (denominator <= 0n) throw new Error('INVALID_DENOMINATOR');
  return (2n * numerator + denominator) / (2n * denominator);
}

export function bigintMin(a: bigint, b: bigint): bigint {
  return a <= b ? a : b;
}

/** Deterministic JSON stringify that preserves bigint values as decimal strings. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));
}
