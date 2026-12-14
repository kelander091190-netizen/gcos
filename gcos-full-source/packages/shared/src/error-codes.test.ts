import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  OPEN3_ERROR_HTTP_STATUS,
  D3_AMOUNT_MISMATCH_HTTP_STATUS,
  type ErrorCode,
} from './response';

describe('OPEN-3 frozen error codes (founder-approved 2026-11-24)', () => {
  it('includes NOT_FOUND in the frozen ERROR_CODES set', () => {
    expect(ERROR_CODES).toContain('NOT_FOUND');
  });

  it('includes QUOTE_IDEMPOTENCY_CONFLICT in the frozen ERROR_CODES set', () => {
    expect(ERROR_CODES).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
  });

  it('binds NOT_FOUND to HTTP 404', () => {
    expect(OPEN3_ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
  });

  it('binds QUOTE_IDEMPOTENCY_CONFLICT to HTTP 409', () => {
    expect(OPEN3_ERROR_HTTP_STATUS.QUOTE_IDEMPOTENCY_CONFLICT).toBe(409);
  });

  it('keeps QUOTE_ALREADY_CONSUMED and QUOTE_IDEMPOTENCY_CONFLICT distinct', () => {
    expect(ERROR_CODES).toContain('QUOTE_ALREADY_CONSUMED');
    expect(ERROR_CODES).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
    // Two independent codes; the conflict mapping is NOT the replay code.
    expect(OPEN3_ERROR_HTTP_STATUS.QUOTE_IDEMPOTENCY_CONFLICT).toBe(409);
    expect(OPEN3_ERROR_HTTP_STATUS).not.toHaveProperty('QUOTE_ALREADY_CONSUMED');
  });

  it('does not fabricate HTTP statuses for unrelated codes', () => {
    // OPEN3_ERROR_HTTP_STATUS is deliberately partial — only the two frozen codes.
    expect(Object.keys(OPEN3_ERROR_HTTP_STATUS).sort()).toEqual([
      'NOT_FOUND',
      'QUOTE_IDEMPOTENCY_CONFLICT',
    ]);
  });

  it('preserves all pre-existing frozen codes (no removal)', () => {
    const preserved: ErrorCode[] = [
      'AUTH_INVALID_CREDENTIALS',
      'AUTH_RATE_LIMITED',
      'TENANT_ACCESS_DENIED',
      'CART_MERCHANT_MISMATCH',
      'CART_VERSION_CONFLICT',
      'QUOTE_EXPIRED',
      'QUOTE_ALREADY_CONSUMED',
      'PRICE_CHANGED',
      'PAYMENT_STATE_CONFLICT',
      'REFUND_NOT_ALLOWED',
      'FILE_QUARANTINED',
      'POLICY_NOT_ALLOWED',
      'NOT_SUPPORTED',
      'VALIDATION_ERROR',
      'INTERNAL_ERROR',
    ];
    for (const code of preserved) expect(ERROR_CODES).toContain(code);
    // S1-B D3 (2026-11-25) added QUOTE_AMOUNT_MISMATCH as the 18th code.
    expect(ERROR_CODES).toHaveLength(18);
  });
});

describe('S1-B D3 amount-mismatch error (founder-approved 2026-11-25)', () => {
  it('includes QUOTE_AMOUNT_MISMATCH in ERROR_CODES', () => {
    expect(ERROR_CODES).toContain('QUOTE_AMOUNT_MISMATCH');
  });

  it('binds QUOTE_AMOUNT_MISMATCH to HTTP 422', () => {
    expect(D3_AMOUNT_MISMATCH_HTTP_STATUS.QUOTE_AMOUNT_MISMATCH).toBe(422);
  });

  it('keeps QUOTE_AMOUNT_MISMATCH distinct from QUOTE_IDEMPOTENCY_CONFLICT', () => {
    // Two independent codes with different HTTP statuses; no SQLSTATE-based conflation.
    expect(D3_AMOUNT_MISMATCH_HTTP_STATUS.QUOTE_AMOUNT_MISMATCH).toBe(422);
    expect(OPEN3_ERROR_HTTP_STATUS.QUOTE_IDEMPOTENCY_CONFLICT).toBe(409);
    expect(D3_AMOUNT_MISMATCH_HTTP_STATUS).not.toHaveProperty('QUOTE_IDEMPOTENCY_CONFLICT');
    expect(OPEN3_ERROR_HTTP_STATUS).not.toHaveProperty('QUOTE_AMOUNT_MISMATCH');
  });

  it('does not fabricate HTTP statuses for unrelated codes', () => {
    expect(Object.keys(D3_AMOUNT_MISMATCH_HTTP_STATUS).sort()).toEqual(['QUOTE_AMOUNT_MISMATCH']);
  });
});
