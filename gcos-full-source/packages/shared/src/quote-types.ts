/**
 * Quote / FeeLine DTOs and DB-function call type wrappers — S1-A skeleton.
 *
 * These are PURE TYPES + pure validators. They mirror the frozen 0013 design
 * and SQL function signatures 1:1 (see GCOS_MVP05_S1_MIGRATION_0013_DESIGN.md
 * §3.2/§3.3, §7.3, §7.6, §7.7, and infrastructure/db/0013_quote_fee.sql).
 *
 * SCOPE (S1-A authorization): TYPES ONLY.
 *  - No PostgreSQL connection, no SQL, no Repository/Service implementation.
 *  - Wrappers describe parameter/return shapes only; they DO NOT perform calls.
 *  - OPEN-2 (amount mapping) and OPEN-3 (error-code mapping) remain undecided
 *    and are explicitly marked TODO — do not treat them as finalized semantics.
 */

/* ============================================================ primitives */

/** CHAR(26) ULID identifier (design: ^[0-9A-HJKMNP-TV-Z]{26}$). */
export type Ulid = string;
/** CHAR(64) lowercase hex hash (token_hash / request_hash). */
export type Hash64 = string;
/** VARCHAR(3) uppercase ISO-4217 code. */
export type Currency3 = string;
/** TIMESTAMPTZ serialized as ISO-8601 string at the type boundary. */
export type IsoTimestamp = string;

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const HASH64_RE = /^[0-9a-f]{64}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

export function isQuoteUlid(v: unknown): v is Ulid {
  return typeof v === 'string' && ULID_RE.test(v);
}
export function isHash64(v: unknown): v is Hash64 {
  return typeof v === 'string' && HASH64_RE.test(v);
}
export function isCurrency3(v: unknown): v is Currency3 {
  return typeof v === 'string' && CURRENCY_RE.test(v);
}

/* ================================================================ intent */

/**
 * Quote access intent whitelist (design §7.3:
 * `p_intent NOT IN ('CONSUME','HISTORY_READ')` => QUOTE_ACCESS_NOT_FOUND).
 * Unknown intent is fail-closed; do not add values without a decision.
 */
export const QUOTE_ACCESS_INTENTS = ['CONSUME', 'HISTORY_READ'] as const;
export type QuoteAccessIntent = (typeof QUOTE_ACCESS_INTENTS)[number];

export function isQuoteAccessIntent(v: unknown): v is QuoteAccessIntent {
  return typeof v === 'string' && (QUOTE_ACCESS_INTENTS as readonly string[]).includes(v);
}

/** Parse an intent from an untrusted string; returns null when not allowed. */
export function parseQuoteAccessIntent(v: unknown): QuoteAccessIntent | null {
  return isQuoteAccessIntent(v) ? v : null;
}

/* ================================================================== DTOs */

/** Quote status enum (design §3.2 CHECK, D1-04 four states). */
export const QUOTE_STATUSES = ['active', 'consumed', 'expired', 'cancelled'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** FeeLine fee_type (design §3.3 CHECK / §7.7). */
export const FEE_TYPE_VALUES = ['buyer_platform_fee', 'merchant_commission'] as const;
export type FeeTypeValue = (typeof FEE_TYPE_VALUES)[number];

/**
 * Quote row (design §3.2). Amounts are strings in the DTO to preserve bigint
 * precision across the boundary (>2^53-1 supported); convert with BigInt().
 */
export interface QuoteView {
  id: Ulid;
  tenant_id: Ulid;
  idempotency_key: string;
  request_hash: Hash64;
  status: QuoteStatus;
  product_amount_minor: string;
  buyer_platform_fee_minor: string;
  buyer_payable_total_minor: string;
  merchant_commission_minor: string;
  merchant_net_amount_minor: string;
  pricing_currency: Currency3;
  display_currency: Currency3;
  transaction_currency: Currency3;
  settlement_currency: Currency3;
  product_id: Ulid;
  product_name_snapshot: string;
  product_desc_snapshot: string | null;
  product_amount_snapshot: string;
  product_currency_snapshot: Currency3;
  expires_at: IsoTimestamp;
  consumed_at: IsoTimestamp | null;
  consumed_order_id: Ulid | null;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
}

/** Input to create a Quote (service-layer DTO; OPEN-2 amount semantics TODO). */
export interface CreateQuoteDto {
  tenantId: Ulid;
  idempotencyKey: string;
  requestHash: Hash64;
  productId: Ulid;
  productNameSnapshot: string;
  productDescSnapshot: string | null;
  amountMinor: bigint | number | string;
  pricingCurrency: Currency3;
  displayCurrency: Currency3;
  transactionCurrency: Currency3;
  settlementCurrency: Currency3;
  regionCode: string;
  pricingAt: IsoTimestamp;
  /**
   * TODO(OPEN-2): customer_order.amount_minor mapping is undecided. This field
   * is a Quote-internal base amount only; do not reuse it as an Order write value.
   */
}

/** FeeLine row (design §3.3). */
export interface FeeLineView {
  id: Ulid;
  tenant_id: Ulid;
  quote_id: Ulid;
  fee_type: FeeTypeValue;
  policy_id: Ulid;
  policy_version: number;
  rate_bps: number;
  amount_minor: string;
  currency: Currency3;
}

/* ============================ DB function call type wrappers (NO calls) */

/**
 * `public.gcos_quote_order_finalize` parameters (design §7.6, 10 args).
 * Signature order MUST match SQL:
 *   (p_quote_id, p_tenant_id, p_order_id, p_order_no, p_buyer_email,
 *    p_amount_minor, p_product_name_snapshot, p_product_desc_snapshot,
 *    p_token_hash, p_request_hash)
 * TODO(OPEN-2): p_amount_minor source mapping not decided — caller supplies it;
 * this type does not assert business mapping.
 */
export interface QuoteFinalizeParams {
  p_quote_id: Ulid;
  p_tenant_id: Ulid;
  p_order_id: Ulid;
  p_order_no: string;
  p_buyer_email: string;
  p_amount_minor: bigint | number | string;
  p_product_name_snapshot: string;
  p_product_desc_snapshot: string | null;
  p_token_hash: Hash64;
  p_request_hash: Hash64;
}

/** `gcos_quote_order_finalize` RETURNS TABLE (design §7.6, 3 columns). */
export interface QuoteFinalizeResult {
  new_status: QuoteStatus;
  consumed_order_id_out: Ulid | null;
  request_hash_out: Hash64;
}

/**
 * `public.gcos_fee_line_build` parameters (design §7.7, 6 args, CORRECTION-07).
 *   (p_quote_id, p_tenant_id, p_pricing_at, p_region_code,
 *    p_pricing_currency, p_fee_line_ids CHAR(26)[])
 * The array is exactly 2 ULIDs in order [buyer_platform_fee, merchant_commission],
 * one-dimensional, lower=1, upper=2, distinct (CORRECTION-08 BLK-N1/N2).
 */
export interface FeeLineBuildParams {
  p_quote_id: Ulid;
  p_tenant_id: Ulid;
  p_pricing_at: IsoTimestamp;
  p_region_code: string;
  p_pricing_currency: Currency3;
  p_fee_line_ids: [Ulid, Ulid];
}

/** `gcos_fee_line_build` returns void (design §7.7). */
export type FeeLineBuildResult = void;

/**
 * `public.gcos_quote_access_lookup` parameters (design §7.3).
 *   (p_token_hash CHAR(64), p_quote_id CHAR(26), p_intent TEXT)
 */
export interface QuoteAccessLookupParams {
  p_token_hash: Hash64;
  p_quote_id: Ulid;
  p_intent: QuoteAccessIntent;
}

/** `gcos_quote_access_lookup` RETURNS TABLE (design §7.3, 6 columns). */
export interface QuoteAccessLookupResult {
  tenant_id: Ulid;
  quote_id: Ulid;
  status: QuoteStatus;
  expires_at: IsoTimestamp;
  consumed_order_id: Ulid | null;
  request_hash: Hash64;
}

/* ========================== pure parameter validation (no DB) ========== */

/**
 * Validate the fee_line_ids array contract (CORRECTION-08 BLK-N1/N2):
 * ① each is a ULID ② the two are distinct. ( dimensionality/lower/upper are
 * guaranteed structurally by the [Ulid,Ulid] tuple type at compile time. )
 */
export function validateFeeLineIds(ids: readonly Ulid[]): void {
  if (ids.length !== 2) throw new RangeError('p_fee_line_ids: exactly 2 IDs required');
  const [a, b] = ids as [Ulid, Ulid];
  if (!isQuoteUlid(a) || !isQuoteUlid(b)) throw new RangeError('p_fee_line_ids: invalid ULID');
  if (a === b) throw new RangeError('p_fee_line_ids: IDs must be distinct (BLK-N1)');
}

/** Validate finalize params that have type-level invariants (no DB access). */
export function validateFinalizeParams(p: QuoteFinalizeParams): void {
  if (!isQuoteUlid(p.p_quote_id) || !isQuoteUlid(p.p_tenant_id) || !isQuoteUlid(p.p_order_id)) {
    throw new RangeError('finalize: quote/tenant/order id must be ULID');
  }
  if (!isHash64(p.p_token_hash) || !isHash64(p.p_request_hash)) {
    throw new RangeError('finalize: token_hash/request_hash must be 64-hex');
  }
}

/** Validate access-lookup params (intent whitelist + hash/id shape). */
export function validateAccessLookupParams(p: QuoteAccessLookupParams): void {
  if (!isHash64(p.p_token_hash)) throw new RangeError('token_hash must be 64-hex');
  if (!isQuoteUlid(p.p_quote_id)) throw new RangeError('quote_id must be ULID');
  if (!isQuoteAccessIntent(p.p_intent)) throw new RangeError('intent not allowed (fail-closed)');
}
