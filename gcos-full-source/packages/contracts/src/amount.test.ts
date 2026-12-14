import { describe, expect, it } from 'vitest';
import { MAX_SAFE_AMOUNT_MINOR, validateAmountMinor } from './amount';

/**
 * D-01 boundary tests. Each case states the input, expected accept/reject and
 * the frozen VALIDATION_ERROR code on rejection. No new error code is used.
 */
describe('validateAmountMinor (D-01 boundary guard)', () => {
  it('constant equals the JS safe-integer limit 9007199254740991', () => {
    expect(MAX_SAFE_AMOUNT_MINOR).toBe(9007199254740991);
    expect(MAX_SAFE_AMOUNT_MINOR).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('accepts 0 (lower bound inclusive)', () => {
    expect(validateAmountMinor(0)).toEqual({ ok: true, value: 0 });
  });

  it('accepts 1', () => {
    expect(validateAmountMinor(1)).toEqual({ ok: true, value: 1 });
  });

  it('accepts Number.MAX_SAFE_INTEGER (upper bound inclusive)', () => {
    expect(validateAmountMinor(Number.MAX_SAFE_INTEGER)).toEqual({
      ok: true,
      value: 9007199254740991,
    });
  });

  it('rejects Number.MAX_SAFE_INTEGER + 1 with VALIDATION_ERROR', () => {
    const result = validateAmountMinor(Number.MAX_SAFE_INTEGER + 1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.reason).toBe('EXCEEDS_MAX_SAFE_INTEGER');
      expect(result.max_safe_amount_minor).toBe(9007199254740991);
    }
  });

  it('rejects a negative number', () => {
    const result = validateAmountMinor(-1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.reason).toBe('NEGATIVE');
    }
  });

  it('rejects a fractional number', () => {
    const result = validateAmountMinor(1.5);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.reason).toBe('NOT_AN_INTEGER');
    }
  });

  it('rejects NaN', () => {
    const result = validateAmountMinor(Number.NaN);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.reason).toBe('NOT_A_FINITE_NUMBER');
    }
  });

  it('rejects Infinity', () => {
    const result = validateAmountMinor(Number.POSITIVE_INFINITY);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.reason).toBe('NOT_A_FINITE_NUMBER');
    }
  });

  it('rejects -Infinity and non-number inputs', () => {
    expect(validateAmountMinor(Number.NEGATIVE_INFINITY).ok).toBe(false);
    expect(validateAmountMinor('100').ok).toBe(false);
    expect(validateAmountMinor(undefined).ok).toBe(false);
    expect(validateAmountMinor(null).ok).toBe(false);
  });

  it('rejects an amount above safe limit expressed as a literal (precision loss)', () => {
    // 9007199254740993 is not exactly representable; it rounds to ...992 which
    // is still > MAX_SAFE_INTEGER and must be rejected, not silently accepted.
    const result = validateAmountMinor(9007199254740993);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('VALIDATION_ERROR');
  });
});
