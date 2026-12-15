import { describe, it, expect } from 'vitest';
import { HttpException } from '@nestjs/common';
import {
  isQuoteIdempotencyConflict,
  isQuoteAmountMismatch,
  isQuoteNotFound,
  isTenantMismatch,
  isPlainValidationError,
  mapQuoteError,
} from './quote-error';

/**
 * S1-B error-mapping unit tests. NO database — pure detection/mapping over
 * synthetic pg-like error objects. Verifies D3 (422) is distinct from 409 and
 * that a broad SQLSTATE never maps a generic error to a conflict.
 */
describe('Quote error mapping (OPEN-3 + D3, founder-approved)', () => {
  describe('isQuoteIdempotencyConflict — double condition', () => {
    it('requires BOTH 22023 and exact message', () => {
      expect(
        isQuoteIdempotencyConflict({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' }),
      ).toBe(true);
      expect(isQuoteIdempotencyConflict({ code: '22023', message: 'QUOTE_ACCESS_INVALID' })).toBe(
        false,
      );
      expect(
        isQuoteIdempotencyConflict({ code: '23505', message: 'QUOTE_IDEMPOTENCY_CONFLICT' }),
      ).toBe(false);
    });

    it('accepts the dedicated DETAIL marker as secondary signal', () => {
      expect(
        isQuoteIdempotencyConflict({
          code: '22023',
          message: 'wrapped',
          detail: 'gcos:quote_access:same_hash_different_content',
        }),
      ).toBe(true);
    });

    it('never matches a bare 22023 (the 11+ shared-error SQLSTATE)', () => {
      expect(isQuoteIdempotencyConflict({ code: '22023' })).toBe(false);
      expect(
        isQuoteIdempotencyConflict({ code: '22023', message: 'QUOTE_ORDER_PRODUCT_MISMATCH' }),
      ).toBe(false);
    });
  });

  describe('isQuoteAmountMismatch — D3 422, distinct from 409', () => {
    it('matches 22023 + exact QUOTE_AMOUNT_MISMATCH message', () => {
      expect(isQuoteAmountMismatch({ code: '22023', message: 'QUOTE_AMOUNT_MISMATCH' })).toBe(true);
    });

    it('does NOT match the idempotency conflict', () => {
      expect(isQuoteAmountMismatch({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' })).toBe(
        false,
      );
    });

    it('single SQLSTATE 22023 alone is not a mismatch', () => {
      expect(isQuoteAmountMismatch({ code: '22023' })).toBe(false);
      expect(isQuoteAmountMismatch({ code: '23505', message: 'QUOTE_AMOUNT_MISMATCH' })).toBe(
        false,
      );
    });
  });

  describe('other categories', () => {
    it('P0002 is NOT_FOUND, not 409', () => {
      expect(isQuoteNotFound({ code: 'P0002' })).toBe(true);
      expect(isQuoteIdempotencyConflict({ code: 'P0002' })).toBe(false);
    });

    it('42501 is tenant mismatch', () => {
      expect(isTenantMismatch({ code: '42501' })).toBe(true);
    });

    it('a plain 22023 is a validation error', () => {
      expect(isPlainValidationError({ code: '22023', message: 'QUOTE_ACCESS_INVALID' })).toBe(true);
      expect(isPlainValidationError({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' })).toBe(
        false,
      );
      expect(isPlainValidationError({ code: '22023', message: 'QUOTE_AMOUNT_MISMATCH' })).toBe(
        false,
      );
    });
  });

  describe('mapQuoteError — HTTP status + code envelope', () => {
    it('maps conflict to 409 with QUOTE_IDEMPOTENCY_CONFLICT', () => {
      const e = mapQuoteError({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' }, 'r1');
      expect(e).toBeInstanceOf(HttpException);
      expect(e.getStatus()).toBe(409);
      expect(e.message).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
    });

    it('maps amount mismatch to 422 with QUOTE_AMOUNT_MISMATCH', () => {
      const e = mapQuoteError({ code: '22023', message: 'QUOTE_AMOUNT_MISMATCH' }, 'r2');
      expect(e.getStatus()).toBe(422);
      expect(e.message).toContain('QUOTE_AMOUNT_MISMATCH');
    });

    it('maps the approved_currency fail-closed gate to 422 POLICY_NOT_ALLOWED (never opaque 500)', () => {
      const e = mapQuoteError(
        new Error('pricing_currency USD: not approved (fail-closed)'),
        'r-currency',
      );
      expect(e.getStatus()).toBe(422);
      expect(e.message).toContain('POLICY_NOT_ALLOWED');
      expect(e.message).toContain('r-currency');
      // The refusal never echoes the currency whitelist or the raw error text.
      expect(e.message).not.toContain('not approved (fail-closed)');
      expect(e.message).not.toContain('USD');
    });

    it('does NOT confuse the two codes', () => {
      const c = mapQuoteError({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' }, 'r3');
      const a = mapQuoteError({ code: '22023', message: 'QUOTE_AMOUNT_MISMATCH' }, 'r3');
      expect(c.getStatus()).not.toBe(a.getStatus());
      expect(c.message).not.toBe(a.message);
    });

    it('maps P0002 to 404, 42501 to 403', () => {
      expect(
        mapQuoteError({ code: 'P0002', message: 'QUOTE_ACCESS_NOT_FOUND' }, 'r4').getStatus(),
      ).toBe(404);
      expect(
        mapQuoteError({ code: '42501', message: 'TENANT_CONTEXT_MISMATCH' }, 'r5').getStatus(),
      ).toBe(403);
    });

    it('maps 23505 / timeout / unknown to 500 — never 409, no DB detail leak', () => {
      for (const err of [
        { code: '23505', message: 'duplicate key value violates unique constraint' },
        { code: '57014', message: 'canceling statement due to statement timeout' },
        { code: 'XX000', message: 'secret internal detail table=x' },
        { message: 'connect ECONNREFUSED' },
      ]) {
        const e = mapQuoteError(err, 'r6');
        expect(e.getStatus()).toBe(500);
        expect(e.message as string).toContain('INTERNAL_ERROR');
        expect(e.message as string).not.toContain('secret internal detail');
        expect(e.message as string).not.toContain('duplicate key');
      }
    });
  });
});
