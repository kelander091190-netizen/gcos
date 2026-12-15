import { presentMoney } from '@gcos/shared';

/**
 * P1 unified money view fields for every backend public product/order surface.
 *
 * The three fields are ALWAYS present so a client can tell "valid amount" from
 * "amount could not be presented". When the amount or currency is missing or
 * invalid, `display_amount` is null and `amount_status` carries the machine
 * readable MoneyIssue — we never fabricate 0 and never fall back to a default
 * currency.
 */
export interface MoneyViewFields {
  /** ISO-4217 minor-unit exponent, or null when the currency is unusable. */
  readonly currency_exponent: number | null;
  /** Human display string ('$299.00'), or null when it cannot be built. */
  readonly display_amount: string | null;
  /** 'OK' or the MoneyIssue code explaining why no display amount exists. */
  readonly amount_status: string;
}

export function moneyViewFields(amountMinor: unknown, currency: unknown): MoneyViewFields {
  const presentation = presentMoney(amountMinor, currency);
  return {
    currency_exponent: presentation.currencyExponent,
    display_amount: presentation.displayAmount,
    amount_status: presentation.valid ? 'OK' : String(presentation.issue),
  };
}
