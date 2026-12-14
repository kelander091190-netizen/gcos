import { describe, expect, it } from 'vitest';
import {
  PAYMENT_STATES,
  type PaymentContextDto,
  type PaymentIntentDto,
  type PaymentState,
} from './payment';

describe('PAYMENT_STATES', () => {
  it('contains the full frozen payment vocabulary (docs/06 §2; PRD PAY-004)', () => {
    const expected = [
      'created',
      'requires_payment',
      'requires_action',
      'processing',
      'succeeded',
      'failed',
      'cancelled',
      'expired',
      'unknown_review',
      'needs_review',
      'refund_pending',
      'refunded',
      'partially_refunded',
      'disputed',
    ];
    expect([...PAYMENT_STATES]).toEqual(expected);
  });

  it('has no duplicate entries', () => {
    expect(new Set(PAYMENT_STATES).size).toBe(PAYMENT_STATES.length);
  });

  it('keeps refund_*/disputed values as vocabulary only (not implemented in M1-A.2)', () => {
    expect(PAYMENT_STATES).toContain('refund_pending');
    expect(PAYMENT_STATES).toContain('refunded');
    expect(PAYMENT_STATES).toContain('disputed');
  });
});

describe('PaymentIntentDto (type-level shape)', () => {
  it('accepts a fully traced mock payment intent', () => {
    const intent: PaymentIntentDto = {
      id: '01J00000000000000000000000',
      tenant_id: '01J00000000000000000000001',
      order_id: 'logical-order-ref',
      state: 'succeeded' as PaymentState,
      amount_minor: 1999,
      currency: 'USD',
      transaction_currency: 'USD',
      idempotency_key: 'idem-abc',
      provider_ref: 'mock_pi_123',
      provider_mode: 'mock',
      is_test: true,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:01.000Z',
    };
    expect(intent.is_test).toBe(true);
    expect(intent.provider_mode).toBe('mock');
    expect(intent.provider_ref.startsWith('mock_')).toBe(true);
    expect(Number.isInteger(intent.amount_minor)).toBe(true);
  });
});

describe('PaymentContextDto (test fixture)', () => {
  it('requires is_test and provider_mode=mock (test-only boundary)', () => {
    const ctx: PaymentContextDto = {
      tenant_id: '01J00000000000000000000001',
      payment_context_id: '01J00000000000000000000002',
      amount_minor: 1999,
      currency: 'USD',
      transaction_currency: 'USD',
      idempotency_key: 'idem-xyz',
      is_test: true,
      provider_mode: 'mock',
    };
    expect(ctx.is_test).toBe(true);
    expect(ctx.provider_mode).toBe('mock');
  });
});
