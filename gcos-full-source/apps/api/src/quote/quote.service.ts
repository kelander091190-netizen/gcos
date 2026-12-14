import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { hashToken } from '../auth/crypto';
import { newUlid } from '@gcos/shared';
import {
  assertCurrencyApproved,
  computeQuoteAmounts,
  toBigIntAmount,
  amountToString,
} from '@gcos/shared';
import {
  isQuoteUlid,
  isHash64,
  validateAccessLookupParams,
  type QuoteAccessLookupResult,
} from '@gcos/shared';
import { mapQuoteError } from './quote-error';
import { CategoryPolicyService } from '../product/category-policy.service';
import type { AuthContext } from '../auth/session.guard';
import type {
  CreateQuoteDto,
  ConsumeQuoteDto,
  RevokeAccessDto,
  CreatedQuoteView,
  ReplayedQuoteView,
  ConsumeResultView,
  QuoteHistoryView,
  RevokeResultView,
} from './quote.dto';

/**
 * Quote application service (S1-B, founder-authorized 2026-11-25).
 *
 * TRUST MODEL
 *  - tenant_id is taken ONLY from the server-side SessionGuard AuthContext;
 *    no client input may carry it. All business reads/writes run under
 *    withTenant (SET LOCAL + RLS FORCE on quote).
 *  - Plaintext access tokens are generated in memory, returned ONCE on the
 *    first create response, and NEVER persisted or logged. Only token_hash
 *    (SHA-256, 64-hex) reaches the database (D1).
 *  - Monetary values for consumption are derived from the PERSISTED Quote
 *    snapshot, never from client DTOs (OPEN-2 / D3).
 *
 * DATABASE LINKAGE STATUS
 *  - The 0013/0015 quote facades and write functions are deployed in the
 *    authorized isolated PG16 runtime. Read/write calls below are real DB
 *    calls under withTenant, not mock-only orchestration.
 *  - Historical design notes that described these facades as pending were
 *    left in the file verbatim; runtime evidence supersedes them.
 */

const QUOTE_TTL_MS = 30 * 60 * 1000; // BASE-002: Quote TTL = 30 minutes
const CREDENTIAL_TTL_MS = 30 * 24 * 60 * 60 * 1000; // BASE-001: temp credential 30 days
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_NO_RE = /^GC-\d{8}-[A-Z0-9]{8}$/;

/** Deterministic request-content hash (same key + same content => same hash).
 *  Used with idempotency_key to distinguish replay from conflict. */
function computeRequestHash(productId: string, regionCode: string | undefined): string {
  const canonical = JSON.stringify({ productId, regionCode: regionCode ?? null });
  return createHash('sha256').update(canonical).digest('hex');
}

function newAccessToken(): string {
  // High-entropy opaque token, plaintext held in memory only.
  return randomBytes(32).toString('base64url');
}

function newOrderNo(): string {
  const d = new Date();
  const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `GC-${day}-${randomBytes(6).toString('hex').toUpperCase().slice(0, 8)}`;
}

function iso(d: Date): string {
  return d.toISOString();
}

interface QuoteSnapshotRow {
  id: string;
  status: string;
  idempotency_key: string;
  request_hash: string;
  product_amount_minor: string;
  buyer_platform_fee_minor: string;
  buyer_payable_total_minor: string;
  merchant_commission_minor: string;
  merchant_net_amount_minor: string;
  pricing_currency: string;
  product_id: string;
  product_name_snapshot: string;
  product_desc_snapshot: string | null;
  product_amount_snapshot: string;
  product_currency_snapshot: string;
  expires_at: Date | string;
  consumed_order_id: string | null;
}

interface ProductRow {
  id: string;
  name: string;
  description: string | null;
  amount_minor: string;
  pricing_currency: string;
  category: string | null;
}

interface CreateTxResult {
  inserted: boolean;
  quote: QuoteSnapshotRow;
  plaintextToken: string | null; // only set when a NEW quote+access was created
  credentialExpiresAt: string | null;
}

@Injectable()
export class QuoteService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly categoryPolicy: CategoryPolicyService,
  ) {}

  /* ============================ A1: create Quote (+ Access) ============================ */

  /**
   * POST /quotes — the UNIQUE creation entry (D4). Quote and Access are created
   * inside ONE withTenant transaction; any failure rolls both back.
   *
   * Idempotency: keyed by (tenant_id, idempotency_key). Same key + same content
   *  -> replay of existing state with credentialDelivered:false and NO token.
   * Same key + different content -> QUOTE_IDEMPOTENCY_CONFLICT / 409.
   */
  async createQuote(
    dto: CreateQuoteDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<CreatedQuoteView | ReplayedQuoteView> {
    const tenantId = auth.tenantId; // server-side only; never from client
    if (!isQuoteUlid(tenantId)) throw this.badRequest('invalid tenant context', requestId);
    const requestHash = computeRequestHash(dto.productId, dto.regionCode);
    const reqForError = requestId;

    let result: CreateTxResult;
    try {
      result = await withTenant(this.pool, { tenantId, userId: auth.userId }, async (client) => {
        // 1) Server-side product read (trusted price/source). RLS scopes tenant.
        const productRes = await client.query<ProductRow>(
          `SELECT id, name, description, amount_minor, pricing_currency, category
             FROM product
            WHERE id = $1 AND tenant_id = $2
              AND status = 'active' AND archived_at IS NULL`,
          [dto.productId, tenantId],
        );
        if ((productRes.rowCount ?? 0) === 0) {
          // Uniform anti-enumeration NOT_FOUND (OPEN-3).
          throw this.notFound(reqForError);
        }
        const product = productRes.rows[0]!;

        // 2) approved_currency whitelist read + fail-closed (OPEN-4, read only).
        const curRes = await client.query<{ code: string }>(`SELECT code FROM approved_currency`);
        const approved = curRes.rows.map((r) => r.code);
        assertCurrencyApproved(product.pricing_currency, approved);

        // 2b) ONB-004 (Phase-2): category admission gate on the Quote path.
        // Quote is the mandatory predecessor of Checkout; a restricted category
        // cannot obtain a Quote credential, so Checkout cannot be reached for it.
        // Fail-closed and server-side (cannot be bypassed by direct API calls).
        // FROZEN SEMANTICS UNCHANGED: no request_hash/finalize/intent changes.
        await this.categoryPolicy.check(product.category, 'quote', reqForError);

        // 3) Peer amounts via S1-A pure computation (BigInt, floor, fail-closed).
        //    Fee rates default to 0 in S1 (EXT-005 undecided => zero-fee skeleton).
        const amounts = computeQuoteAmounts({
          productAmountMinor: product.amount_minor,
          buyerPlatformFeeMinor: 0,
          merchantCommissionMinor: 0,
        });
        const productAmountMinor = amountToString(amounts.productAmountMinor);
        const currency = product.pricing_currency;
        const now = new Date();
        const expiresAt = new Date(now.getTime() + QUOTE_TTL_MS);
        const credentialExpiresAt = new Date(now.getTime() + CREDENTIAL_TTL_MS);
        const quoteId = newUlid();

        // 4) INSERT quote; ON CONFLICT on (tenant_id, idempotency_key) => replay path.
        const insertRes = await client.query(
          `INSERT INTO quote (
             id, tenant_id, idempotency_key, request_hash, status,
             product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor,
             merchant_commission_minor, merchant_net_amount_minor,
             pricing_currency, display_currency, transaction_currency, settlement_currency,
             product_id, product_name_snapshot, product_desc_snapshot,
             product_amount_snapshot, product_currency_snapshot, expires_at,
             created_at, updated_at)
           VALUES ($1,$2,$3,$4,'active',$5,$6,$7,$8,$9,$10,$10,$10,$10,$11,$12,$13,$5,$14,$15,$16,$16)
           ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
          [
            quoteId,
            tenantId,
            dto.idempotencyKey,
            requestHash,
            productAmountMinor,
            amountToString(amounts.buyerPlatformFeeMinor),
            amountToString(amounts.buyerPayableTotalMinor),
            amountToString(amounts.merchantCommissionMinor),
            amountToString(amounts.merchantNetAmountMinor),
            currency,
            product.id,
            product.name,
            product.description,
            currency,
            iso(expiresAt),
            iso(now),
          ],
        );

        if ((insertRes.rowCount ?? 0) === 0) {
          // Idempotent replay: read the existing row and compare content hash.
          const existing = await client.query<QuoteSnapshotRow>(
            `SELECT id, status, idempotency_key, request_hash, product_amount_minor,
                    buyer_platform_fee_minor, buyer_payable_total_minor,
                    merchant_commission_minor, merchant_net_amount_minor,
                    pricing_currency, product_id, product_name_snapshot,
                    product_desc_snapshot, product_amount_snapshot,
                    product_currency_snapshot, expires_at, consumed_order_id
               FROM quote WHERE tenant_id = $1 AND idempotency_key = $2`,
            [tenantId, dto.idempotencyKey],
          );
          const row = existing.rows[0];
          if (!row) throw this.conflict(reqForError);
          if (row.request_hash !== requestHash) throw this.conflict(reqForError);
          return { inserted: false, quote: row, plaintextToken: null, credentialExpiresAt: null };
        }

        // 5) Generate the plaintext token IN MEMORY; persist only its hash.
        const plaintextToken = newAccessToken();
        const tokenHash = hashToken(plaintextToken);
        if (!isHash64(tokenHash)) throw this.internal(reqForError);

        // 6) Deployed 0013/0015 access facade; token hash only.
        //    Call contract: gcos_quote_access_create(token_hash, quote_id,
        //    tenant_id, credential_expires_at) with ON CONFLICT DO NOTHING +
        //    four-field explicit compare inside the function (U-1/U-2).
        await this.callAccessCreate(client, tokenHash, quoteId, tenantId, iso(credentialExpiresAt));

        // 7) Fee lines: gcos_fee_line_build already exists in frozen 0013 SQL.
        //    Zero-fee skeleton: no fee ids to build in S1 (EXT-005 undecided).
        //    (When EXT-005 is resolved, add two ULIDs here and build fee lines.)

        const createdRow: QuoteSnapshotRow = {
          id: quoteId,
          status: 'active',
          idempotency_key: dto.idempotencyKey,
          request_hash: requestHash,
          product_amount_minor: productAmountMinor,
          buyer_platform_fee_minor: amountToString(amounts.buyerPlatformFeeMinor),
          buyer_payable_total_minor: amountToString(amounts.buyerPayableTotalMinor),
          merchant_commission_minor: amountToString(amounts.merchantCommissionMinor),
          merchant_net_amount_minor: amountToString(amounts.merchantNetAmountMinor),
          pricing_currency: currency,
          product_id: product.id,
          product_name_snapshot: product.name,
          product_desc_snapshot: product.description,
          product_amount_snapshot: productAmountMinor,
          product_currency_snapshot: currency,
          expires_at: expiresAt,
          consumed_order_id: null,
        };
        return {
          inserted: true,
          quote: createdRow,
          plaintextToken,
          credentialExpiresAt: iso(credentialExpiresAt),
        };
      });
    } catch (e) {
      throw mapQuoteError(e, reqForError);
    }

    if (!result.inserted) {
      const q = result.quote;
      return {
        quoteId: q.id,
        status: q.status,
        expiresAt: iso(new Date(q.expires_at)),
        consumedOrderId: q.consumed_order_id,
        credentialDelivered: false,
        message: '凭证仅在首次响应返回，无法恢复；如需访问请新建 Quote',
        requestId: reqForError,
      };
    }

    return {
      quoteId: result.quote.id,
      status: result.quote.status,
      expiresAt: iso(new Date(result.quote.expires_at)),
      accessToken: result.plaintextToken!,
      credentialExpiresAt: result.credentialExpiresAt!,
      credentialDelivered: true,
      amounts: {
        productAmountMinor: result.quote.product_amount_minor,
        buyerPlatformFeeMinor: result.quote.buyer_platform_fee_minor,
        buyerPayableTotalMinor: result.quote.buyer_payable_total_minor,
        merchantCommissionMinor: result.quote.merchant_commission_minor,
        merchantNetAmountMinor: result.quote.merchant_net_amount_minor,
      },
      pricingCurrency: result.quote.pricing_currency,
      requestId: reqForError,
    };
  }

  /* ============================ A2: consume Quote -> order ============================ */

  /**
   * POST /quotes/:quoteId/consume — consume a Quote into an order atomically.
   * p_amount_minor and product snapshots come from the PERSISTED Quote row
   * (OPEN-2), never from client DTO fields (which are rejected at the DTO gate).
   */
  async consumeQuote(
    quoteId: string,
    dto: ConsumeQuoteDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<ConsumeResultView> {
    if (!isQuoteUlid(quoteId)) throw this.badRequest('invalid quoteId', requestId);
    if (!EMAIL_RE.test(dto.buyerEmail)) throw this.badRequest('invalid buyerEmail', requestId);
    if (!isQuoteUlid(auth.tenantId)) throw this.badRequest('invalid tenant context', requestId);

    // F2-CORRECTION §5.2: requestId is a TRACE identifier ONLY. It MUST NOT be
    // hashed into the consumption identity. The ONLY token-side value that
    // reaches the database is hashToken(dto.accessToken) as $9 (p_token_hash).
    // The $10 (p_request_hash) is the TRUSTED q.request_hash read from the
    // persisted Quote snapshot below — NOT hashToken(dto.requestId).
    const tokenHash = hashToken(dto.accessToken);

    try {
      return await withTenant(
        this.pool,
        { tenantId: auth.tenantId, userId: auth.userId },
        async (client) => {
          // 1) Read the trusted Quote snapshot under RLS.
          const quoteRes = await client.query<QuoteSnapshotRow>(
            `SELECT id, status, idempotency_key, request_hash, product_amount_minor,
                    buyer_platform_fee_minor, buyer_payable_total_minor,
                    merchant_commission_minor, merchant_net_amount_minor,
                    pricing_currency, product_id, product_name_snapshot,
                    product_desc_snapshot, product_amount_snapshot,
                    product_currency_snapshot, expires_at, consumed_order_id
               FROM quote WHERE id = $1 AND tenant_id = $2`,
            [quoteId, auth.tenantId],
          );
          const q = quoteRes.rows[0];
          if (!q) throw this.notFound(requestId);

          // 2) §5.2: consumed replay is NOT short-circuited here. Every consume
          //    (first or replay) goes through gcos_quote_order_finalize so the
          //    SECURITY DEFINER facade alone validates token/revocation/credential
          //    expiry/tenant binding and returns the FIRST consumed_order_id.
          //    The facade's status='consumed' branch returns the original order
          //    when v_q.request_hash = p_request_hash ($10) and creates no 2nd order.
          //    active + expired (Quote TTL) is still rejected in the app layer;
          //    consumed + expired enters the facade (token TTL is checked there).
          if (q.status === 'active' && new Date(q.expires_at).getTime() <= Date.now()) {
            throw this.quoteExpired(requestId);
          }
          if (q.status === 'expired' || q.status === 'cancelled') throw this.notFound(requestId);

          // 3) OPEN-2 / D3: authoritative amount = Quote product principal.
          //    Any client-supplied amount is impossible here (DTO gate rejects it).
          const pAmountMinor = toBigIntAmount(q.product_amount_minor);
          assertAmountMatches(pAmountMinor, q.product_amount_snapshot, requestId);

          const orderId = newUlid();
          const orderNo = newOrderNo();
          if (!ORDER_NO_RE.test(orderNo)) throw this.internal(requestId);

          // 4) Call the frozen finalize facade. It internally does access lookup,
          //    tenant check, FOR UPDATE, consumed replay / order INSERT, bind,
          //    consume and history window. $9 = token hash; $10 = q.request_hash
          //    (trusted snapshot), NEVER hashToken(dto.requestId).
          const finalizeRes = await client.query(
            `SELECT new_status, consumed_order_id_out, request_hash_out
               FROM gcos_quote_order_finalize($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              quoteId,
              auth.tenantId,
              orderId,
              orderNo,
              dto.buyerEmail.toLowerCase(),
              pAmountMinor.toString(),
              q.product_name_snapshot,
              q.product_desc_snapshot,
              tokenHash,
              q.request_hash,
            ],
          );
          const f = finalizeRes.rows[0];
          if (!f) throw this.internal(requestId);
          return {
            quoteId,
            newStatus: String(f.new_status),
            consumedOrderId: f.consumed_order_id_out ? String(f.consumed_order_id_out) : null,
            requestHash: String(f.request_hash_out),
            requestId,
          };
        },
      );
    } catch (e) {
      throw mapQuoteError(e, requestId);
    }
  }

  /* ============================ A3: history read ============================ */

  /** GET /quotes/:quoteId/history — credential-gated, no merchant session.
   *  A3 security remediation: the plaintext token arrives from theController's
   *  strict `Authorization: Bearer` parse (query credentials are never read).
   *  It is hashed ONCE here and ONLY the hash reaches the DB facade.
   *  All reads go through gcos_quote_access_lookup; no bypass path (D1-03). */
  async getHistory(
    quoteId: string,
    plaintextToken: string,
    requestId: string,
  ): Promise<QuoteHistoryView> {
    if (!isQuoteUlid(quoteId)) throw this.badRequest('invalid quoteId', requestId);
    const tokenHash = hashToken(plaintextToken);
    validateAccessLookupParams({
      p_token_hash: tokenHash,
      p_quote_id: quoteId,
      p_intent: 'HISTORY_READ',
    });

    try {
      // The lookup facade is SECURITY DEFINER and resolves its own tenant; it
      // raises P0002 uniformly for missing/revoked/expired (anti-enumeration).
      const lookup = await this.pool.query<QuoteAccessLookupResult>(
        `SELECT tenant_id, quote_id, status, expires_at, consumed_order_id, request_hash
           FROM gcos_quote_access_lookup($1,$2,'HISTORY_READ')`,
        [tokenHash, quoteId],
      );
      const l = lookup.rows[0];
      if (!l) throw this.notFound(requestId);
      const tenantId = l.tenant_id;

      return await withTenant(this.pool, { tenantId }, async (client) => {
        const quoteRes = await client.query<QuoteSnapshotRow>(
          `SELECT id, status, expires_at, consumed_order_id, product_name_snapshot,
                  product_desc_snapshot, product_amount_minor, pricing_currency
             FROM quote WHERE id = $1 AND tenant_id = $2`,
          [quoteId, tenantId],
        );
        const q = quoteRes.rows[0];
        if (!q) throw this.notFound(requestId);
        return {
          quoteId,
          status: String(q.status),
          expiresAt: iso(new Date(q.expires_at)),
          consumedOrderId: q.consumed_order_id,
          productNameSnapshot: q.product_name_snapshot,
          productDescSnapshot: q.product_desc_snapshot,
          productAmountMinor: q.product_amount_minor,
          pricingCurrency: q.pricing_currency,
        };
      });
    } catch (e) {
      throw mapQuoteError(e, requestId);
    }
  }

  /* ============================ A5: revoke Access ============================ */

  /** POST /quotes/:quoteId/access/revoke — idempotent; 0 rows still success.
   *  gcos_quote_access_revoke is registered by 0013_quote_access_write.patch.sql
   *  and hardened by 0015; no pending DB patch is required. */
  async revokeAccess(
    quoteId: string,
    dto: RevokeAccessDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<RevokeResultView> {
    if (!isQuoteUlid(quoteId)) throw this.badRequest('invalid quoteId', requestId);
    if (!isQuoteUlid(auth.tenantId)) throw this.badRequest('invalid tenant context', requestId);
    const tokenHash = hashToken(dto.accessToken);

    try {
      await withTenant(
        this.pool,
        { tenantId: auth.tenantId, userId: auth.userId },
        async (client) => {
          // PENDING DB PATCH call contract: revoke(TOKEN_HASH, QUOTE_ID, TENANT_ID).
          // Updates only revoked_at WHERE revoked_at IS NULL; 0 rows = idempotent success.
          await this.callAccessRevoke(client, tokenHash, quoteId, auth.tenantId);
        },
      );
      return { quoteId, revoked: true, requestId };
    } catch (e) {
      throw mapQuoteError(e, requestId);
    }
  }

  /* ============================ PENDING DB PATCH call contracts ============================ */

  /** Deployed 0013/0015 write facade. The plaintext token never reaches this
   *  method; only its SHA-256 hash is passed to the SECURITY DEFINER function. */
  private async callAccessCreate(
    client: PoolClient,
    tokenHash: string,
    quoteId: string,
    tenantId: string,
    credentialExpiresAt: string,
  ): Promise<void> {
    await client.query(`SELECT public.gcos_quote_access_create($1,$2,$3,$4)`, [
      tokenHash,
      quoteId,
      tenantId,
      credentialExpiresAt,
    ]);
  }

  /** Deployed 0013/0015 revoke facade; idempotent when already revoked. */
  private async callAccessRevoke(
    client: PoolClient,
    tokenHash: string,
    quoteId: string,
    tenantId: string,
  ): Promise<void> {
    await client.query(`SELECT public.gcos_quote_access_revoke($1,$2,$3)`, [
      tokenHash,
      quoteId,
      tenantId,
    ]);
  }

  /* ============================ structured errors ============================ */

  private badRequest(message: string, requestId: string) {
    return mapQuoteError({ code: '22023', message: `QUOTE_ACCESS_INVALID:${message}` }, requestId);
  }
  private notFound(requestId: string) {
    return mapQuoteError({ code: 'P0002', message: 'QUOTE_ACCESS_NOT_FOUND' }, requestId);
  }
  private conflict(requestId: string) {
    return mapQuoteError({ code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' }, requestId);
  }
  private quoteExpired(requestId: string) {
    return mapQuoteError({ code: 'P0002', message: 'QUOTE_EXPIRED' }, requestId);
  }
  private internal(requestId: string) {
    return mapQuoteError({ code: 'XX000', message: 'INTERNAL' }, requestId);
  }
}

/**
 * OPEN-2 / D3 defense-in-depth: the amount we pass to finalize MUST equal the
 * Quote product snapshot. In normal flow these are identical by construction;
 * a mismatch would indicate a tampered snapshot and is raised as 422 via the
 * same stable message the (pending) DB assertion uses.
 */
function assertAmountMatches(
  pAmount: bigint,
  productSnapshotMinor: string,
  requestId: string,
): void {
  if (pAmount !== toBigIntAmount(productSnapshotMinor)) {
    throw mapQuoteError({ code: '22023', message: 'QUOTE_AMOUNT_MISMATCH' }, requestId);
  }
}
