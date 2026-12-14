import { describe, it, expect } from 'vitest';
import { addMinor, assertMoney, isSafeMinor } from './money';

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
