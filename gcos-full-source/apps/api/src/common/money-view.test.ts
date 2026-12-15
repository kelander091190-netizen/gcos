import { describe, expect, it } from 'vitest';
import { moneyViewFields } from './money-view';

/**
 * The three money fields added to every backend public product/order surface
 * (order PublicProductView, website PublicProductView, product ProductView).
 * They are produced by exactly one helper so the three surfaces cannot drift.
 */
describe('moneyViewFields — unified backend money view contract', () => {
  it('presents USD / JPY / KWD with the right exponent and status', () => {
    expect(moneyViewFields(29900, 'USD')).toEqual({
      currency_exponent: 2,
      display_amount: '$299.00',
      amount_status: 'OK',
    });
    expect(moneyViewFields(299, 'JPY')).toEqual({
      currency_exponent: 0,
      display_amount: '\u00a5299',
      amount_status: 'OK',
    });
    expect(moneyViewFields(1234, 'KWD')).toEqual({
      currency_exponent: 3,
      display_amount: 'KWD\u00a01.234',
      amount_status: 'OK',
    });
  });

  it('never fabricates an amount when the value is unusable', () => {
    expect(moneyViewFields(Number.NaN, 'USD')).toEqual({
      currency_exponent: 2,
      display_amount: null,
      amount_status: 'AMOUNT_NOT_INTEGER',
    });
    expect(moneyViewFields(-1, 'USD').amount_status).toBe('AMOUNT_NEGATIVE');
    expect(moneyViewFields(100, 'ABC')).toEqual({
      currency_exponent: null,
      display_amount: null,
      amount_status: 'CURRENCY_UNSUPPORTED',
    });
    expect(moneyViewFields(100, null).amount_status).toBe('CURRENCY_MISSING');
    expect(moneyViewFields(null, 'USD').amount_status).toBe('AMOUNT_MISSING');
  });

  it('always returns all three keys so a client can branch on amount_status', () => {
    for (const [amount, currency] of [
      [29900, 'USD'],
      [299, 'JPY'],
      [1234, 'KWD'],
      [null, 'USD'],
      [100, 'ABC'],
      [1.5, 'EUR'],
    ] as [unknown, unknown][]) {
      expect(Object.keys(moneyViewFields(amount, currency)).sort()).toEqual([
        'amount_status',
        'currency_exponent',
        'display_amount',
      ]);
    }
  });
});
