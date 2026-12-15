import { IsString, IsEmail, IsOptional, MaxLength, Matches, MinLength } from 'class-validator';

/**
 * Order DTOs (MVP-03).
 *
 * CRITICAL: no client input may carry tenant_id, price, currency, amount,
 * file id, order status or entitlement data. All money/identity/file values
 * are resolved SERVER-SIDE from the product snapshot (M0 invariants 6/12).
 */

/**
 * Create an order from the PUBLIC storefront.
 *
 * @deprecated GAP-LEGACY-01: this legacy endpoint has no quote/cart context
 * and only becomes strongly idempotent when `idempotencyKey` is supplied.
 * New buyers should use `POST /buyer/checkout`, which is fully idempotent
 * (checkout_attempt + fingerprint + one-quote-one-order).
 */
export class CreateOrderDto {
  /** Public store slug; used to resolve the owning tenant on the server. */
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'storeSlug is invalid' })
  storeSlug!: string;

  /** Product id selected on the storefront. */
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  productId!: string;

  /** Buyer email (normalized to lowercase server-side). */
  @IsEmail()
  @MaxLength(254)
  buyerEmail!: string;

  /**
   * Optional client-supplied idempotency key. Server-validated format only
   * (8..128 chars, [A-Za-z0-9._:-]); NEVER derived from x-request-id.
   * Same (buyer, product, key) replays one order instead of creating a second.
   * Omitting it keeps the historical non-idempotent behaviour (see @deprecated).
   */
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'idempotencyKey is invalid' })
  idempotencyKey?: string;
}

/** Mock payment request. Only a token + order number; no status fields. */
export class MockPayDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  accessToken!: string;
}

/** Buyer order lookup / download request (credential required). */
export class BuyerOrderQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  accessToken!: string;
}

/** Public product view — safe fields only; no internal ids/keys/credentials. */
export interface PublicProductView {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  amount_minor: number;
  pricing_currency: string;
  has_digital_file: boolean;
  /** ISO-4217 minor-unit exponent (null when the currency is unusable). */
  currency_exponent: number | null;
  /** Unified display string ('$299.00'); null when it cannot be built. */
  display_amount: string | null;
  /** 'OK' or the MoneyIssue code; never a fabricated amount. */
  amount_status: string;
}

export interface PublicStoreView {
  slug: string;
  name: string;
  description: string | null;
  logo_ref: string | null;
}

/** Returned once at order creation; plaintext credential is NEVER persisted. */
export interface CreatedOrderView {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  is_mock_payment: boolean;
  /**
   * High-entropy plaintext access token — shown to the buyer exactly once.
   * On an idempotent replay this is '' because only the hash was persisted and
   * the token cannot be reissued; check `access_token_returned`.
   */
  access_token: string;
  created_at: string;
  /** True when this response replays an existing order (no new order created). */
  idempotent?: boolean;
  /** False on replay: the one-time plaintext token cannot be returned again. */
  access_token_returned?: boolean;
}

/** Merchant-facing order view. buyer email + snapshot; no access token.
 *
 * Field provenance (no invented business data):
 *  - `status` is the single order/payment state field on customer_order
 *    ('pending_payment'|'paid'|'payment_failed'|'cancelled').
 *  - `payment_status` is a PRESENTATION derivation of `status`:
 *    paid/pending_payment/payment_failed/cancelled. There is NO separate
 *    payment-record table or independent payment status column; the merchant
 *    must not be shown fabricated payment transactions.
 *  - `quantity` is always 1 in phase 1 (one order_item per order).
 *  - `delivery_*` come only from delivery_entitlement / order_item snapshots.
 *  - `status_updated_at` is customer_order.updated_at; there is NO status-change
 *    history/event table, so no fabricated timeline is returned.
 */
export interface MerchantOrderView {
  id: string;
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  product_description: string | null;
  is_mock_payment: boolean;
  has_entitlement: boolean;
  entitlement_status: string | null;
  digital_file_id: string | null;
  paid_at: string | null;
  created_at: string;
  /** Presentation-only payment status derived from `status`; never a source of truth. */
  payment_status: string;
  /** Phase-1 constant: one order_item per order. */
  quantity: number;
  /** customer_order.updated_at — last mutation time of the order row. */
  status_updated_at: string | null;
  /** delivery_entitlement.created_at, present only when entitlement exists. */
  delivery_created_at: string | null;
  /** file_object.filename of the delivered file, only when entitlement exists. */
  delivery_filename: string | null;
}

/** Paginated merchant order list envelope. */
export interface MerchantOrderPage {
  items: MerchantOrderView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Validated query for the merchant order list. tenant_id is deliberately
 *  absent: it is ALWAYS derived from the server session, never from the client. */
export class MerchantOrderListQueryDto {
  orderNo?: string;
  status?: string;
  /** Presentation payment status: paid|pending_payment|payment_failed|cancelled. */
  paymentStatus?: string;
  from?: string;
  to?: string;
  /** 1-based page index. */
  page?: string;
  /** Page size, clamped server-side to 1..100. */
  pageSize?: string;
}

/** Buyer-facing order view after credential verification. */
export interface BuyerOrderView {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  product_description: string | null;
  is_mock_payment: boolean;
  can_download: boolean;
  /** Operational state used to explain why a paid order cannot download. */
  entitlement_status: string | null;
  /** Latest refund business state for this order, or null when no refund exists. */
  refund_state: string | null;
  /** E-stage refund eligibility derived from the order's own binding. */
  refund_eligibility?: 'AUTHORITATIVE_BINDING' | 'LEGACY_NOT_REFUNDABLE' | 'NOT_PAID';
  paid_at: string | null;
  created_at: string;
}

export interface BuyerDownloadView {
  download_url: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  expires_in: number;
}
