import { IsString, IsEmail, MaxLength, MinLength, Matches, IsOptional } from 'class-validator';

/**
 * Quote API DTOs (S1-B, founder-authorized 2026-11-25).
 *
 * CRITICAL trust model (M0 invariants 6/12, D1/D3/D4, OPEN-2):
 *  - No client input may carry tenant_id, amount, currency, product snapshots,
 *    fee data or credential hashes. Tenant comes ONLY from SessionGuard.
 *  - amountMinor / productNameSnapshot / productDescSnapshot are DELIBERATELY
 *    ABSENT from ConsumeQuoteDto: the server derives every monetary value from
 *    the persisted Quote snapshot. Global ValidationPipe runs with
 *    forbidNonWhitelisted:true, so a client that injects those fields gets 400.
 *  - The unique Quote-creation entry is POST /quotes (D4); there is NO Access
 *    creation DTO because POST /quotes/:quoteId/access is not implemented.
 *  - A3 history credential travels in `Authorization: Bearer`, never in query.
 */

/** ULID shape: ^[0-9A-HJKMNP-TV-Z]{26}$ (Crockford base32). */
const ULID_RULE = Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'must be a 26-char ULID' });

/** POST /quotes — create a Quote (+ Access atomically). No money fields. */
export class CreateQuoteDto {
  @ULID_RULE
  productId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  idempotencyKey!: string;

  /** Optional region override for fee-policy routing; server defaults when absent. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(16)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'regionCode is invalid' })
  regionCode?: string;
}

/**
 * POST /quotes/:quoteId/consume — consume a Quote into an order.
 * buyerEmail is a legitimate client business input; amount/snapshot fields are
 * NOT accepted (server derives them from the persisted Quote snapshot).
 *
 * F2-CORRECTION (§5.2): requestId is a TRACE identifier ONLY. It is echoed back
 * for correlation and is NOT part of the consumption identity — it MUST NOT be
 * hashed into $10 (p_request_hash). Same Quote + same valid Token replays to the
 * FIRST order regardless of requestId value; the database facade validates the
 * token's validity/revocation/expiry and uses the trusted q.request_hash.
 */
export class ConsumeQuoteDto {
  @IsEmail()
  @MaxLength(254)
  buyerEmail!: string;

  /** Trace/correlation id only — NOT a consumption idempotency key (§5.2). */
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  requestId!: string;

  /** Plaintext credential; service hashes it via hashToken() before DB calls. */
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  accessToken!: string;
}

/**
 * GET /quotes/:quoteId/history — credential gate, no merchant session.
 * A3 security remediation: there is NO query DTO. The credential is carried
 * ONLY in `Authorization: Bearer <token>`, parsed and strictly validated by
 * `quote-bearer.ts` in the controller. URL query tokens are never read.
 */

/** POST /quotes/:quoteId/access/revoke — revoke a credential (idempotent). */
export class RevokeAccessDto {
  /** Plaintext credential; service hashes it via hashToken() before revoke. */
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  accessToken!: string;
}

/* ============================ Response views (server-owned shapes) ============================ */

/** First successful create: plaintext token returned exactly once (D1). */
export interface CreatedQuoteView {
  quoteId: string;
  status: string;
  expiresAt: string;
  /** Plaintext credential — shown ONCE, never persisted, never recovered. */
  accessToken: string;
  credentialExpiresAt: string;
  /** TRUE only on the first successful response. */
  credentialDelivered: true;
  amounts: {
    productAmountMinor: string;
    buyerPlatformFeeMinor: string;
    buyerPayableTotalMinor: string;
    merchantCommissionMinor: string;
    merchantNetAmountMinor: string;
  };
  pricingCurrency: string;
  requestId: string;
}

/**
 * Same-key idempotent replay (D1): existing resource state with NO plaintext
 * token. credentialDelivered is ALWAYS false — the credential cannot be
 * recovered from token_hash and is never re-issued.
 */
export interface ReplayedQuoteView {
  quoteId: string;
  status: string;
  expiresAt: string;
  consumedOrderId: string | null;
  credentialDelivered: false;
  message: string;
  requestId: string;
}

export interface ConsumeResultView {
  quoteId: string;
  newStatus: string;
  consumedOrderId: string | null;
  requestHash: string;
  requestId: string;
}

export interface QuoteHistoryView {
  quoteId: string;
  status: string;
  expiresAt: string;
  consumedOrderId: string | null;
  productNameSnapshot: string;
  productDescSnapshot: string | null;
  productAmountMinor: string;
  pricingCurrency: string;
}

export interface RevokeResultView {
  quoteId: string;
  revoked: true;
  requestId: string;
}
