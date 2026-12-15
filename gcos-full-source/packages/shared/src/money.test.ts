import { describe, it, expect } from 'vitest';
import {
  ISO_4217_EXPONENTS,
  addMinor,
  assertMoney,
  currencyExponent,
  decimalStringToMinor,
  isSafeMinor,
  isSupportedCurrency,
  minorToDecimalString,
  presentMoney,
} from './money';

describe('money minor units', () => {
  it('rejects float amounts', () => {
    expect(isSafeMinor(1.5)).toBe(false);
    expect(() => assertMoney({ amount_minor: 1.5, currency: 'USD' })).toThrow();
  });

  it('adds same-currency minor amounts exactly', () => {
    expect(
      addMinor({ amount_minor: 100, currency: 'USD' }, { amount_minor: 250, currency: 'USD' }),
    ).toEqual({
      amount_minor: 350,
      currency: 'USD',
    });
  });

  it('rejects currency mismatch', () => {
    expect(() =>
      addMinor({ amount_minor: 1, currency: 'USD' }, { amount_minor: 1, currency: 'EUR' }),
    ).toThrow();
  });
});

describe('ISO-4217 explicit exponents', () => {
  it('pins the required majors and special cases explicitly', () => {
    expect(currencyExponent('USD')).toBe(2);
    expect(currencyExponent('EUR')).toBe(2);
    expect(currencyExponent('GBP')).toBe(2);
    expect(currencyExponent('CNY')).toBe(2);
    expect(currencyExponent('SGD')).toBe(2);
    expect(currencyExponent('HKD')).toBe(2);
    expect(currencyExponent('AUD')).toBe(2);
    expect(currencyExponent('CAD')).toBe(2);
    expect(currencyExponent('CHF')).toBe(2);
    expect(currencyExponent('JPY')).toBe(0);
    expect(currencyExponent('KRW')).toBe(0);
    expect(currencyExponent('KWD')).toBe(3);
    expect(currencyExponent('BHD')).toBe(3);
    expect(currencyExponent('CLF')).toBe(4);
    expect(currencyExponent('UYW')).toBe(4);
  });

  it('rejects anything outside the explicit table', () => {
    expect(currencyExponent('usd')).toBeNull();
    expect(currencyExponent('ABC')).toBeNull();
    expect(currencyExponent('XYZ')).toBeNull();
    expect(currencyExponent('')).toBeNull();
    expect(currencyExponent(null)).toBeNull();
    expect(currencyExponent(undefined)).toBeNull();
    expect(currencyExponent(123)).toBeNull();
    expect(currencyExponent('US')).toBeNull();
    expect(currencyExponent('USDD')).toBeNull();
  });
});

describe('ISO-4217 complete active currency list', () => {
  it('lists 164 active codes: 17 zero-, 138 two-, 7 three- and 2 four-decimal', () => {
    const codes = Object.keys(ISO_4217_EXPONENTS);
    expect(codes).toHaveLength(164);
    const byExponent = (n: number) => codes.filter((c) => ISO_4217_EXPONENTS[c] === n);
    expect(byExponent(0)).toHaveLength(17);
    expect(byExponent(2)).toHaveLength(138);
    expect(byExponent(3)).toHaveLength(7);
    expect(byExponent(4)).toHaveLength(2);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it('covers the extended active currencies requested by the product side', () => {
    const exponent2 = [
      'TWD', 'THB', 'MYR', 'NZD', 'INR', 'IDR', 'PHP', 'AED', 'SAR', 'QAR', 'ILS', 'TRY',
      'RUB', 'UAH', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'SEK', 'NOK', 'DKK', 'ZAR', 'NGN',
      'KES', 'EGP', 'MAD', 'BRL', 'MXN', 'ARS', 'COP', 'PEN',
    ];
    for (const code of exponent2) {
      expect(currencyExponent(code)).toBe(2);
    }
    expect(currencyExponent('CLP')).toBe(0);
    expect(currencyExponent('VND')).toBe(0);
    expect(currencyExponent('KRW')).toBe(0);
  });

  it('excludes withdrawn / non-currency codes', () => {
    for (const code of [
      'HRK', 'CUC', 'SLL', 'ZWL', 'VEF', 'MRO', 'STD', 'BYR', 'LTL', 'LVL', 'EEK', 'SKK',
      'XAU', 'XAG', 'XDR', 'XXX', 'XTS',
    ]) {
      expect(currencyExponent(code)).toBeNull();
    }
  });
});

describe('presentMoney — extended active currencies render instead of UNSUPPORTED', () => {
  it('renders TWD 29900 as NT$299.00 (exponent 2, valid)', () => {
    expect(presentMoney(29900, 'TWD')).toEqual({
      amountMinor: 29900,
      currency: 'TWD',
      currencyExponent: 2,
      displayAmount: 'NT$299.00',
      valid: true,
      issue: null,
    });
    expect(minorToDecimalString(29900, 'TWD')).toBe('299.00');
  });

  it('renders THB and NZD with exponent 2', () => {
    expect(presentMoney(29900, 'THB')).toMatchObject({
      currencyExponent: 2,
      displayAmount: 'THB\u00a0299.00',
      valid: true,
      issue: null,
    });
    expect(presentMoney(29900, 'NZD')).toMatchObject({
      currencyExponent: 2,
      displayAmount: 'NZ$299.00',
      valid: true,
      issue: null,
    });
  });

  it('keeps non-ISO codes as CURRENCY_UNSUPPORTED (no display amount)', () => {
    for (const code of ['ABC', 'XYZ']) {
      expect(presentMoney(100, code)).toMatchObject({
        displayAmount: null,
        valid: false,
        issue: 'CURRENCY_UNSUPPORTED',
      });
    }
  });
});

describe('isSupportedCurrency — single source of truth for supported ISO-4217 codes', () => {
  it('accepts explicitly listed ISO-4217 codes', () => {
    for (const code of ['USD', 'EUR', 'JPY', 'KWD', 'CNY', 'TWD', 'THB', 'NZD', 'INR', 'AED', 'SEK', 'BRL', 'ZAR']) {
      expect(isSupportedCurrency(code)).toBe(true);
    }
  });

  it('rejects non-ISO, malformed and non-string values', () => {
    for (const value of [
      'ABC', 'XXX', 'XTS', 'BTC', 'ETH', 'usd', 'US', '', null, undefined, 123, 'USDD',
      'toString', '__proto__', 'constructor',
    ]) {
      expect(isSupportedCurrency(value)).toBe(false);
    }
  });

  it('assertMoney and addMinor reject non-ISO currencies', () => {
    expect(() => assertMoney({ amount_minor: 100, currency: 'ABC' })).toThrow(
      'currency must be a supported ISO-4217 currency code',
    );
    expect(() => assertMoney({ amount_minor: 100, currency: 'BTC' })).toThrow(
      'currency must be a supported ISO-4217 currency code',
    );
    expect(() =>
      addMinor({ amount_minor: 100, currency: 'ABC' }, { amount_minor: 100, currency: 'ABC' }),
    ).toThrow('currency must be a supported ISO-4217 currency code');
    expect(() => assertMoney({ amount_minor: 100, currency: 'TWD' })).not.toThrow();
  });
});

describe('presentMoney round-trip — extended active currencies', () => {
  it('renders TWD / NZD / THB / INR / AED / SEK / BRL / ZAR with exponent 2', () => {
    const expected: [string, string][] = [
      ['TWD', 'NT$299.00'],
      ['NZD', 'NZ$299.00'],
      ['THB', 'THB\u00a0299.00'],
      ['INR', '\u20b9299.00'],
      ['AED', 'AED\u00a0299.00'],
      ['SEK', 'SEK\u00a0299.00'],
      ['BRL', 'R$299.00'],
      ['ZAR', 'ZAR\u00a0299.00'],
    ];
    for (const [currency, display] of expected) {
      const p = presentMoney(29900, currency);
      expect(p).toMatchObject({
        amountMinor: 29900,
        currency,
        currencyExponent: 2,
        displayAmount: display,
        valid: true,
        issue: null,
      });
      const decimal = minorToDecimalString(29900, currency);
      expect(decimal).toBe('299.00');
      expect(decimalStringToMinor(decimal, currency)).toEqual({
        ok: true,
        amountMinor: 29900,
        currency,
        currencyExponent: 2,
      });
    }
  });

  it('keeps BTC as CURRENCY_UNSUPPORTED (never a fake display amount)', () => {
    expect(presentMoney(100, 'BTC')).toMatchObject({
      amountMinor: 100,
      currency: 'BTC',
      currencyExponent: null,
      displayAmount: null,
      valid: false,
      issue: 'CURRENCY_UNSUPPORTED',
    });
  });
});

describe('presentMoney — valid display', () => {
  it('formats USD / EUR / JPY / KWD exactly', () => {
    expect(presentMoney(29900, 'USD').displayAmount).toBe('$299.00');
    expect(presentMoney(29900, 'EUR').displayAmount).toBe('\u20ac299.00');
    expect(presentMoney(299, 'JPY').displayAmount).toBe('\u00a5299');
    expect(presentMoney(1234, 'KWD').displayAmount).toBe('KWD\u00a01.234');
  });

  it('marks valid results with valid:true and issue:null', () => {
    const p = presentMoney(29900, 'USD');
    expect(p.valid).toBe(true);
    expect(p.issue).toBeNull();
    expect(p.amountMinor).toBe(29900);
    expect(p.currency).toBe('USD');
    expect(p.currencyExponent).toBe(2);
  });

  it('groups thousands without float arithmetic', () => {
    expect(presentMoney(123456789, 'USD').displayAmount).toBe('$1,234,567.89');
    expect(presentMoney(0, 'USD').displayAmount).toBe('$0.00');
    expect(presentMoney(5, 'USD').displayAmount).toBe('$0.05');
    expect(presentMoney(Number.MAX_SAFE_INTEGER, 'USD').displayAmount).toBe(
      '$90,071,992,547,409.91',
    );
  });
});

describe('presentMoney — fail-closed issues', () => {
  it('reports currency problems in the documented order', () => {
    expect(presentMoney(100, null).issue).toBe('CURRENCY_MISSING');
    expect(presentMoney(100, undefined).issue).toBe('CURRENCY_MISSING');
    expect(presentMoney(100, '   ').issue).toBe('CURRENCY_MISSING');
    expect(presentMoney(100, 'usd').issue).toBe('CURRENCY_INVALID');
    expect(presentMoney(100, 'US').issue).toBe('CURRENCY_INVALID');
    expect(presentMoney(100, 42).issue).toBe('CURRENCY_INVALID');
    expect(presentMoney(100, 'ABC').issue).toBe('CURRENCY_UNSUPPORTED');
  });

  it('reports amount problems in the documented order', () => {
    expect(presentMoney(null, 'USD').issue).toBe('AMOUNT_MISSING');
    expect(presentMoney(undefined, 'USD').issue).toBe('AMOUNT_MISSING');
    expect(presentMoney(Number.NaN, 'USD').issue).toBe('AMOUNT_NOT_INTEGER');
    expect(presentMoney(1.5, 'USD').issue).toBe('AMOUNT_NOT_INTEGER');
    expect(presentMoney('100', 'USD').issue).toBe('AMOUNT_NOT_INTEGER');
    expect(presentMoney(-1, 'USD').issue).toBe('AMOUNT_NEGATIVE');
    expect(presentMoney(Number.MAX_SAFE_INTEGER + 2, 'USD').issue).toBe('AMOUNT_UNSAFE');
  });

  it('never fabricates 0 or a default currency on failure', () => {
    for (const [amount, currency] of [
      [null, 'USD'],
      [1.5, 'USD'],
      [-1, 'USD'],
      [100, 'ABC'],
      [100, null],
    ] as [unknown, unknown][]) {
      const p = presentMoney(amount, currency);
      expect(p.valid).toBe(false);
      expect(p.displayAmount).toBeNull();
      expect(p.issue).not.toBeNull();
    }
  });

  it('prioritises currency issues over amount issues', () => {
    expect(presentMoney(null, null).issue).toBe('CURRENCY_MISSING');
    expect(presentMoney(null, 'ABC').issue).toBe('CURRENCY_UNSUPPORTED');
  });
});

describe('minorToDecimalString', () => {
  it('emits plain decimal without grouping or symbol', () => {
    expect(minorToDecimalString(29900, 'USD')).toBe('299.00');
    expect(minorToDecimalString(299, 'JPY')).toBe('299');
    expect(minorToDecimalString(1234, 'KWD')).toBe('1.234');
    expect(minorToDecimalString(123456789, 'USD')).toBe('1234567.89');
  });

  it('returns null for invalid input', () => {
    expect(minorToDecimalString(null, 'USD')).toBeNull();
    expect(minorToDecimalString(100, 'ABC')).toBeNull();
    expect(minorToDecimalString(-1, 'USD')).toBeNull();
  });
});

describe('decimalStringToMinor', () => {
  it('round-trips USD / JPY / KWD exactly', () => {
    for (const [minor, currency] of [
      [29900, 'USD'],
      [299, 'JPY'],
      [1234, 'KWD'],
      [0, 'USD'],
    ] as [number, string][]) {
      const decimal = minorToDecimalString(minor, currency);
      const parsed = decimalStringToMinor(decimal, currency);
      expect(parsed).toEqual({
        ok: true,
        amountMinor: minor,
        currency,
        currencyExponent: currencyExponent(currency),
      });
    }
  });

  it('rejects invalid currencies', () => {
    expect(decimalStringToMinor('1.00', 'usd')).toEqual({ ok: false, reason: 'INVALID_CURRENCY' });
    expect(decimalStringToMinor('1.00', 'ABC')).toEqual({ ok: false, reason: 'INVALID_CURRENCY' });
    expect(decimalStringToMinor('1.00', null)).toEqual({ ok: false, reason: 'INVALID_CURRENCY' });
  });

  it('reports EMPTY and INVALID_FORMAT', () => {
    expect(decimalStringToMinor('', 'USD')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(decimalStringToMinor('   ', 'USD')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(decimalStringToMinor(null, 'USD')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(decimalStringToMinor('-1.00', 'USD')).toEqual({ ok: false, reason: 'INVALID_FORMAT' });
    expect(decimalStringToMinor('1e3', 'USD')).toEqual({ ok: false, reason: 'INVALID_FORMAT' });
    expect(decimalStringToMinor('1,000.00', 'USD')).toEqual({
      ok: false,
      reason: 'INVALID_FORMAT',
    });
    expect(decimalStringToMinor('1.', 'USD')).toEqual({ ok: false, reason: 'INVALID_FORMAT' });
    expect(decimalStringToMinor('.5', 'USD')).toEqual({ ok: false, reason: 'INVALID_FORMAT' });
  });

  it('reports TOO_MANY_DECIMALS', () => {
    expect(decimalStringToMinor('1.000', 'USD')).toEqual({
      ok: false,
      reason: 'TOO_MANY_DECIMALS',
    });
    expect(decimalStringToMinor('1.0', 'JPY')).toEqual({
      ok: false,
      reason: 'TOO_MANY_DECIMALS',
    });
    expect(decimalStringToMinor('1.2345', 'KWD')).toEqual({
      ok: false,
      reason: 'TOO_MANY_DECIMALS',
    });
  });

  it('reports OVERFLOW beyond MAX_SAFE_INTEGER', () => {
    expect(decimalStringToMinor('90071992547409.92', 'USD')).toEqual({
      ok: false,
      reason: 'OVERFLOW',
    });
    expect(decimalStringToMinor('90071992547409.91', 'USD')).toMatchObject({
      ok: true,
      amountMinor: Number.MAX_SAFE_INTEGER,
    });
  });

  it('accepts a whole number for a 2-decimal currency', () => {
    expect(decimalStringToMinor(' 299 ', 'USD')).toEqual({
      ok: true,
      amountMinor: 29900,
      currency: 'USD',
      currencyExponent: 2,
    });
  });
});
