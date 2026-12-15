/**
 * Money helpers — integer minor units only.
 * AGENTS.md: "金額使用最小貨幣單位或精確 Decimal；禁止 IEEE-754 浮點金額運算".
 * M1-A.1: utility + tests only; no business rules.
 *
 * P1 (2026-12-15): unified currency presentation / conversion contract.
 * Rules:
 *  - Exponents come from an EXPLICIT ISO-4217 table, never from ICU inference.
 *  - All string construction uses BigInt / string slicing — never float division.
 *  - Fail-closed: an invalid amount or currency yields `valid:false` plus a
 *    machine-readable `issue`. Never a fake 0, never a default currency.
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
  if (!isSupportedCurrency(m.currency)) {
    throw new Error('currency must be a supported ISO-4217 currency code');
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

/* ------------------------------------------------------------------ *
 * ISO-4217 explicit exponent table
 * ------------------------------------------------------------------ */

/**
 * Explicit minor-unit exponents for the COMPLETE active ISO-4217 currency list
 * (default 2; 0/3/4 are the documented exceptions below).
 *
 * Rules for this table:
 *  - Withdrawn codes are intentionally ABSENT (HRK, CUC, SLL, ZWL, VEF, MRO,
 *    STD, BYR, LTL, LVL, EEK, SKK, CYP, MTL, SIT, ...) — they fail closed.
 *  - ISO "funds" / "no currency" / precious-metal codes carry no minor unit
 *    (XAU, XAG, XPT, XPD, XBA-XBD, XDR, XSU, XUA, XTS, XXX) and are absent.
 *  - XCG (Caribbean guilder, 2025) replaces ANG; ZWG (Zimbabwe Gold, 2024)
 *    replaces ZWL; SLE replaces SLL; VES/VED replace VEF.
 *  - Anything not listed here is NOT supported: we deliberately refuse to
 *    guess (no ICU inference, no silent default).
 */
export const ISO_4217_EXPONENTS: Readonly<Record<string, number>> = Object.freeze({
  // --- exponent 0 (17) -------------------------------------------
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  // --- exponent 3 (7) --------------------------------------------
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  // --- exponent 4 (2) --------------------------------------------
  CLF: 4,
  UYW: 4,
  // --- exponent 2 (all other active ISO-4217 codes, 138) ---------
  AED: 2,
  AFN: 2,
  ALL: 2,
  AMD: 2,
  AOA: 2,
  ARS: 2,
  AUD: 2,
  AWG: 2,
  AZN: 2,
  BAM: 2,
  BBD: 2,
  BDT: 2,
  BGN: 2,
  BMD: 2,
  BND: 2,
  BOB: 2,
  BOV: 2,
  BRL: 2,
  BSD: 2,
  BTN: 2,
  BWP: 2,
  BYN: 2,
  BZD: 2,
  CAD: 2,
  CDF: 2,
  CHE: 2,
  CHF: 2,
  CHW: 2,
  CNY: 2,
  COP: 2,
  COU: 2,
  CRC: 2,
  CUP: 2,
  CVE: 2,
  CZK: 2,
  DKK: 2,
  DOP: 2,
  DZD: 2,
  EGP: 2,
  ERN: 2,
  ETB: 2,
  EUR: 2,
  FJD: 2,
  FKP: 2,
  GBP: 2,
  GEL: 2,
  GHS: 2,
  GIP: 2,
  GMD: 2,
  GTQ: 2,
  GYD: 2,
  HKD: 2,
  HNL: 2,
  HTG: 2,
  HUF: 2,
  IDR: 2,
  ILS: 2,
  INR: 2,
  IRR: 2,
  JMD: 2,
  KES: 2,
  KGS: 2,
  KHR: 2,
  KPW: 2,
  KYD: 2,
  KZT: 2,
  LAK: 2,
  LBP: 2,
  LKR: 2,
  LRD: 2,
  LSL: 2,
  MAD: 2,
  MDL: 2,
  MGA: 2,
  MKD: 2,
  MMK: 2,
  MNT: 2,
  MOP: 2,
  MRU: 2,
  MUR: 2,
  MVR: 2,
  MWK: 2,
  MXN: 2,
  MXV: 2,
  MYR: 2,
  MZN: 2,
  NAD: 2,
  NGN: 2,
  NIO: 2,
  NOK: 2,
  NPR: 2,
  NZD: 2,
  PAB: 2,
  PEN: 2,
  PGK: 2,
  PHP: 2,
  PKR: 2,
  PLN: 2,
  QAR: 2,
  RON: 2,
  RUB: 2,
  SAR: 2,
  SBD: 2,
  SCR: 2,
  SDG: 2,
  SEK: 2,
  SGD: 2,
  SHP: 2,
  SLE: 2,
  SOS: 2,
  SRD: 2,
  SSP: 2,
  STN: 2,
  SVC: 2,
  SYP: 2,
  SZL: 2,
  THB: 2,
  TJS: 2,
  TMT: 2,
  TOP: 2,
  TRY: 2,
  TTD: 2,
  TWD: 2,
  TZS: 2,
  UAH: 2,
  USD: 2,
  USN: 2,
  UYU: 2,
  UZS: 2,
  VED: 2,
  VES: 2,
  WST: 2,
  XCD: 2,
  XCG: 2,
  YER: 2,
  ZAR: 2,
  ZMW: 2,
  ZWG: 2,
});

/**
 * True only for a `^[A-Z]{3}$` string that is EXPLICITLY listed in the
 * ISO-4217 table. Own-property lookup only — the prototype chain is never
 * consulted (e.g. 'toString', '__proto__' or 'constructor' are not currencies).
 */
export function isSupportedCurrency(currency: unknown): currency is string {
  return (
    typeof currency === 'string' &&
    CURRENCY_RE.test(currency) &&
    Object.prototype.hasOwnProperty.call(ISO_4217_EXPONENTS, currency)
  );
}

/**
 * Minor-unit exponent for a currency code.
 * Returns null when the value is not a `^[A-Z]{3}$` string OR when the code is
 * not in the explicit table (unsupported — fail closed).
 */
export function currencyExponent(currency: unknown): number | null {
  if (!isSupportedCurrency(currency)) return null;
  return ISO_4217_EXPONENTS[currency] ?? null;
}

/* ------------------------------------------------------------------ *
 * Presentation
 * ------------------------------------------------------------------ */

export type MoneyIssue =
  | 'AMOUNT_MISSING'
  | 'AMOUNT_NOT_INTEGER'
  | 'AMOUNT_NEGATIVE'
  | 'AMOUNT_UNSAFE'
  | 'CURRENCY_MISSING'
  | 'CURRENCY_INVALID'
  | 'CURRENCY_UNSUPPORTED';

export interface MoneyPresentation {
  readonly amountMinor: number | null;
  readonly currency: string | null;
  readonly currencyExponent: number | null;
  readonly displayAmount: string | null;
  readonly valid: boolean;
  readonly issue: MoneyIssue | null;
}

function invalid(
  amountMinor: number | null,
  currency: string | null,
  currencyExp: number | null,
  issue: MoneyIssue,
): MoneyPresentation {
  return Object.freeze({
    amountMinor,
    currency,
    currencyExponent: currencyExp,
    displayAmount: null,
    valid: false,
    issue,
  });
}

const PURE_ALPHA_RE = /^[A-Za-z]+$/;
const GROUPING = new Intl.NumberFormat('en-US', { useGrouping: true, maximumFractionDigits: 0 });

function groupInteger(intPart: string): string {
  return GROUPING.format(BigInt(intPart));
}

function splitMinor(amountMinor: number, exponent: number): { intPart: string; fracPart: string } {
  const digits = BigInt(amountMinor).toString();
  if (exponent === 0) return { intPart: digits, fracPart: '' };
  const padded = digits.padStart(exponent + 1, '0');
  return {
    intPart: padded.slice(0, padded.length - exponent),
    fracPart: padded.slice(padded.length - exponent),
  };
}

function currencySymbol(currency: string): string | null {
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'symbol',
    }).formatToParts(0);
    const found = parts.find((part) => part.type === 'currency');
    return found ? found.value : null;
  } catch {
    return null;
  }
}

/**
 * Build a human display string + machine-readable validation verdict.
 * Validation order (fixed, documented):
 *   CURRENCY_MISSING → CURRENCY_INVALID → CURRENCY_UNSUPPORTED →
 *   AMOUNT_MISSING → AMOUNT_NOT_INTEGER → AMOUNT_NEGATIVE → AMOUNT_UNSAFE
 */
export function presentMoney(amountMinor: unknown, currency: unknown): MoneyPresentation {
  const currencyOut = typeof currency === 'string' ? currency : null;
  const amountOut = typeof amountMinor === 'number' ? amountMinor : null;

  // 1. currency
  if (currency === undefined || currency === null || (typeof currency === 'string' && currency.trim() === '')) {
    return invalid(amountOut, currencyOut, null, 'CURRENCY_MISSING');
  }
  if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
    return invalid(amountOut, currencyOut, null, 'CURRENCY_INVALID');
  }
  const exponent = currencyExponent(currency);
  if (exponent === null) {
    return invalid(amountOut, currencyOut, null, 'CURRENCY_UNSUPPORTED');
  }

  // 2. amount
  if (amountMinor === undefined || amountMinor === null) {
    return invalid(amountOut, currencyOut, exponent, 'AMOUNT_MISSING');
  }
  if (typeof amountMinor !== 'number' || !Number.isInteger(amountMinor) || Number.isNaN(amountMinor)) {
    return invalid(amountOut, currencyOut, exponent, 'AMOUNT_NOT_INTEGER');
  }
  if (amountMinor < 0) {
    return invalid(amountOut, currencyOut, exponent, 'AMOUNT_NEGATIVE');
  }
  if (!Number.isSafeInteger(amountMinor)) {
    return invalid(amountOut, currencyOut, exponent, 'AMOUNT_UNSAFE');
  }

  // 3. exact string construction (BigInt / slicing only — no float division)
  try {
    const { intPart, fracPart } = splitMinor(amountMinor, exponent);
    const numberText = fracPart.length > 0 ? `${groupInteger(intPart)}.${fracPart}` : groupInteger(intPart);
    const symbol = currencySymbol(currency);
    if (symbol === null || symbol.length === 0) {
      return invalid(amountOut, currencyOut, exponent, 'CURRENCY_UNSUPPORTED');
    }
    const displayAmount = PURE_ALPHA_RE.test(symbol)
      ? `${symbol}\u00a0${numberText}`
      : `${symbol}${numberText}`;
    return Object.freeze({
      amountMinor,
      currency,
      currencyExponent: exponent,
      displayAmount,
      valid: true,
      issue: null,
    });
  } catch {
    // Never throw, never return 0 and never fall back to a default currency.
    return invalid(amountOut, currencyOut, exponent, 'CURRENCY_UNSUPPORTED');
  }
}

/** Plain decimal string without grouping or symbol ('299.00' / '299' / '1.234'). */
export function minorToDecimalString(amountMinor: unknown, currency: unknown): string | null {
  const presentation = presentMoney(amountMinor, currency);
  if (!presentation.valid || presentation.amountMinor === null || presentation.currencyExponent === null) {
    return null;
  }
  const { intPart, fracPart } = splitMinor(presentation.amountMinor, presentation.currencyExponent);
  return fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
}

/* ------------------------------------------------------------------ *
 * Decimal string → minor units
 * ------------------------------------------------------------------ */

export type DecimalParseReason =
  | 'EMPTY'
  | 'INVALID_FORMAT'
  | 'INVALID_CURRENCY'
  | 'TOO_MANY_DECIMALS'
  | 'OVERFLOW';

export type DecimalParseResult =
  | {
      readonly ok: true;
      readonly amountMinor: number;
      readonly currency: string;
      readonly currencyExponent: number;
    }
  | { readonly ok: false; readonly reason: DecimalParseReason };

const DECIMAL_RE = /^\d+(\.\d+)?$/;

/**
 * Exact decimal-string → minor-unit conversion.
 * Reason order: EMPTY → INVALID_FORMAT → INVALID_CURRENCY → TOO_MANY_DECIMALS → OVERFLOW
 */
export function decimalStringToMinor(decimal: unknown, currency: unknown): DecimalParseResult {
  if (typeof decimal !== 'string' || decimal.trim().length === 0) {
    return { ok: false, reason: 'EMPTY' };
  }
  const trimmed = decimal.trim();
  if (!DECIMAL_RE.test(trimmed)) {
    return { ok: false, reason: 'INVALID_FORMAT' };
  }
  const exponent = currencyExponent(currency);
  if (exponent === null || typeof currency !== 'string') {
    return { ok: false, reason: 'INVALID_CURRENCY' };
  }
  const [intPart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > exponent) {
    return { ok: false, reason: 'TOO_MANY_DECIMALS' };
  }
  const digits = intPart + fracPart.padEnd(exponent, '0');
  const value = BigInt(digits);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, reason: 'OVERFLOW' };
  }
  return { ok: true, amountMinor: Number(value), currency, currencyExponent: exponent };
}
