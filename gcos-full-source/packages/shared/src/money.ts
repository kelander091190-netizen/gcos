/**
 * Money helpers — integer minor units only.
 * AGENTS.md: "金額使用最小貨幣單位或精確 Decimal；禁止 IEEE-754 浮點金額運算".
 * M1-A.1: utility + tests only; no business rules.
 */

export interface Money {
  amount_minor: number;
  currency: string;
}

const CURRENCY_RE = /^[A-Z]{3}$/;

export function isSafeMinor(amount: number): boolean {
  return Number.isSafeInteger(amount);
}

export function assertMoney(m: Money): void {
  if (!isSafeMinor(m.amount_minor)) {
    throw new Error('amount_minor must be a safe integer (minor units, no float)');
  }
  if (!CURRENCY_RE.test(m.currency)) {
    throw new Error('currency must be a 3-letter uppercase ISO code');
  }
}

/** Add two same-currency amounts in minor units. */
export function addMinor(a: Money, b: Money): Money {
  assertMoney(a);
  assertMoney(b);
  if (a.currency !== b.currency) throw new Error('currency mismatch');
  const sum = a.amount_minor + b.amount_minor;
  if (!isSafeMinor(sum)) throw new Error('overflow');
  return { amount_minor: sum, currency: a.currency };
}
