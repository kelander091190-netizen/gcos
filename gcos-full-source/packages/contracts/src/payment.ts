/**
 * PaymentIntent DTOs for GCOS M1-A.2 — contract types only (no API, no provider
 * logic, no state-machine implementation).
 *
 * Traceability (see docs/M1A2_TA101_DTO_TRACEABILITY.md):
 *  - PRD v2.2 PAY-002 / PAY-004 / PAY-005
 *  - docs/06_STATE_MACHINES.md §2 (payment state machine)
 *  - docs/04_DATA_MODEL_ERD.md §2.4 (PaymentIntent fields)
 *  - docs/07_OPENAPI_P0.yaml (Money schema, IdempotencyKey parameter,
 *    PAY-002/PAY-004 operations)
 *  - docs/14_DATA_AND_EVENT_FLOW.md §4.1 (E-03/E-04 idempotency scope)
 *  - docs/M1A2_ENGINEERING_PLAN.md §5.2 (PaymentContext test fixture),
 *    §6.3 (state implementation boundary), §7.3 (external_event_id scope)
 *
 * Boundary: refund_* / disputed / partially_refunded enum values are carried
 * ONLY to express the frozen state machine vocabulary. M1-A.2 does NOT
 * implement their transitions, events or APIs (DR-M1A2-002 remains OPEN).
 */

/** ULID — Crockford Base32, 26 chars (docs/04 §3, docs/07 TenantId pattern). */
export type Ulid = string;

/** ISO 4217 currency code — 3 uppercase ASCII letters (docs/07 Money.currency). */
export type CurrencyCode = string;

/**
 * Payment state vocabulary — union of docs/06 §2 and PRD PAY-004.
 * Every value is traceable to a frozen document; none is invented by M1-A.2.
 */
export const PAYMENT_STATES = [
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
] as const;

export type PaymentState = (typeof PAYMENT_STATES)[number];

/**
 * Money in integer minor units (docs/07 Money; no IEEE-754 float arithmetic).
 *
 * D-01 boundary constraint: although the frozen M0 contract types this as
 * int64 (up to 2^63-1), this TypeScript `number` DTO is exact only up to
 * Number.MAX_SAFE_INTEGER (2^53-1 = 9007199254740991). Every `amount_minor`
 * input MUST pass `validateAmountMinor()` (see ./amount.ts) before acceptance;
 * larger values are rejected with the frozen VALIDATION_ERROR code. This is a
 * stage-scoped limit for Mock A-path, not a claim of full int64 support, and
 * does not permanently abandon the decimal-string + BigInt option (option B).
 */
export interface MoneyMinorDto {
  amount_minor: number;
  currency: CurrencyCode;
}

/**
 * PaymentContext — the test-fixture input for createPaymentIntent
 * (M1A2_ENGINEERING_PLAN.md §5.2). Explicitly test_only. The browser must not
 * supply account / provider ref / platform fee (PRD PAY-004/PAY-005, plan §9.1).
 */
export interface PaymentContextDto {
  tenant_id: Ulid;
  payment_context_id: Ulid;
  order_id?: string;
  amount_minor: number;
  currency: CurrencyCode;
  transaction_currency: CurrencyCode;
  quote_snapshot_hash?: string;
  idempotency_key: string;
  is_test: true;
  provider_mode: 'mock';
}

/**
 * PaymentIntent view (docs/04 §2.4, PRD PAY-004/PAY-005).
 * order_id is a logical reference only — no FK to a business Order table
 * exists in M1-A.2 (plan §5.2; no business tables are created in T-A1-01).
 */
export interface PaymentIntentDto {
  id: Ulid;
  tenant_id: Ulid;
  order_id?: string;
  state: PaymentState;
  amount_minor: number;
  currency: CurrencyCode;
  transaction_currency: CurrencyCode;
  idempotency_key: string;
  provider_ref: string;
  provider_mode: 'mock';
  is_test: true;
  created_at: string;
  updated_at: string;
  expires_at?: string;
}
