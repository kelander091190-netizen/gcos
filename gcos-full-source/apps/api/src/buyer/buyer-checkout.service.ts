import { HttpException, Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { hashToken, normalizeEmail } from '../auth/crypto';
import { computeCheckoutFingerprint } from '../order/checkout-fingerprint';
import { decideCheckoutAttempt, type PersistedCheckoutAttempt } from '../order/checkout-attempt';
import { canonicalJson, RequestHashV2Error } from '../quote/quote-request-hash-v2';
import { buildQuoteSnapshotV2, type TrustedCartLine } from '../quote/quote-snapshot-v2';
import { BuyerDomainError } from './buyer.errors';
import type { BuyerContext } from './buyer.types';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_NO_RE = /^GC-\d{8}-[A-Z0-9]{8}$/;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const REGION_RE = /^[A-Z]{2}$/;
export const BUYER_CHECKOUT_ENDPOINT_VERSION = 'buyer-checkout-v1';
const ENDPOINT_VERSION = BUYER_CHECKOUT_ENDPOINT_VERSION;
const ZERO_HASH = '0'.repeat(64);

export interface BuyerCheckoutRequest {
  readonly buyer: BuyerContext;
  readonly quoteId: string;
  readonly accessToken: string;
  readonly idempotencyKey: string;
  readonly cartId: string;
  readonly cartVersion: number;
  readonly termsVersion: string;
  readonly regionCode: string;
  readonly requestId: string;
}

export interface BuyerCheckoutView {
  readonly orderNo: string | null;
  readonly orderId: string;
  /** Local payment-intent identity (checkout attempt id); never a Provider id. */
  readonly paymentIntentId: string;
  readonly status: string;
  readonly amountMinor: string | null;
  readonly pricingCurrency: string | null;
  readonly accessToken?: string;
  readonly accessTokenReturned: boolean;
  readonly idempotent: boolean;
  readonly requestHashV2: string;
  readonly resultDigest: string | null;
}

interface QuoteAccessRow {
  tenant_id: string;
  quote_id: string;
  status: string;
  consumed_order_id: string | null;
  request_hash: string;
}

interface QuoteRow {
  id: string;
  tenant_id: string;
  product_id: string;
  status: string;
  request_hash: string;
  product_amount_minor: string;
  product_amount_snapshot: string;
  pricing_currency: string;
  product_name_snapshot: string;
  product_desc_snapshot: string | null;
  expires_at: Date | string;
  consumed_order_id: string | null;
}

interface CartRow {
  id: string;
  store_id: string;
  quote_id: string;
  version: string;
}

interface CartItemRow {
  id: string;
  store_id: string;
  product_id: string;
  quantity: number;
  pricing_currency: string;
  name: string;
  description: string | null;
  amount_minor: string;
  digital_file_id: string | null;
  cover_file_id: string | null;
}

interface AttemptRow {
  id: string;
  status: PersistedCheckoutAttempt['status'];
  fingerprint: string;
  order_id: string | null;
  order_no: string | null;
  result_digest: string | null;
  error_code: string | null;
  expires_at: Date | string | null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function newOrderNo(): string {
  const d = new Date();
  const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `GC-${day}-${randomBytes(6).toString('hex').toUpperCase().slice(0, 8)}`;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isQuoteAttemptUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; constraint?: unknown };
  return candidate.code === '23505' && candidate.constraint === 'checkout_attempt_quote_success_uq';
}

/**
 * D-7 production entry: consume an existing Quote through the frozen finalize
 * facade and complete order items, access credential, Trust Anchor, fulfillment
 * bridge and checkout attempt in ONE database transaction.
 *
 * D-4 AUTO-RESUME DISABLED: no pending timeout is supplied to the decision
 * function. A pending attempt always fails closed and requires explicit
 * manual recovery; UNKNOWN is never converted to success or failure.
 */
@Injectable()
export class BuyerCheckoutService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  async checkout(input: BuyerCheckoutRequest): Promise<BuyerCheckoutView> {
    if (!ULID_RE.test(input.quoteId)) {
      throw new BuyerDomainError('CHECKOUT_QUOTE_INVALID', 'Invalid quoteId');
    }
    if (!ULID_RE.test(input.cartId)) {
      throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Invalid cartId');
    }
    if (!Number.isSafeInteger(input.cartVersion) || input.cartVersion < 1) {
      throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Invalid cartVersion');
    }
    if (
      typeof input.termsVersion !== 'string' ||
      input.termsVersion.length === 0 ||
      input.termsVersion.length > 128
    ) {
      throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Invalid termsVersion');
    }
    if (!REGION_RE.test(input.regionCode)) {
      throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Invalid regionCode');
    }

    const tokenHash = hashToken(input.accessToken);
    let access: QuoteAccessRow;
    try {
      const res = await this.pool.query<QuoteAccessRow>(
        `SELECT tenant_id, quote_id, status, consumed_order_id, request_hash
           FROM public.gcos_quote_access_lookup($1,$2,'CONSUME')`,
        [tokenHash, input.quoteId],
      );
      const row = res.rows[0];
      if (!row || row.quote_id !== input.quoteId) {
        throw new Error('QUOTE_ACCESS_NOT_FOUND');
      }
      access = row;
    } catch {
      throw new BuyerDomainError('CHECKOUT_QUOTE_INVALID', 'Quote credential is not usable');
    }

    try {
      return await withTenant(this.pool, { tenantId: access.tenant_id }, async (client) => {
        const session = await client.query<{ email: string | null }>(
          `SELECT email FROM buyer_session
            WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()
              AND risk_state = 'active'`,
          [input.buyer.buyerSessionId],
        );
        const sessionEmail = session.rows[0]?.email ?? null;
        if (!sessionEmail || !EMAIL_RE.test(normalizeEmail(sessionEmail))) {
          throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Buyer session has no trusted email');
        }
        const email = normalizeEmail(sessionEmail);

        const attempt = await this.loadAttempt(client, access.tenant_id, input);
        let decision: ReturnType<typeof decideCheckoutAttempt>;
        try {
          decision = decideCheckoutAttempt(
            attempt,
            await this.buildFingerprint(client, access.tenant_id, input),
            {}, // D-4 AUTO-RESUME DISABLED: never supply a pending timeout
            Date.now(),
          );
        } catch (error) {
          if (error instanceof RequestHashV2Error) {
            if (error.code === 'CHECKOUT_PENDING_TIMEOUT_UNFROZEN') {
              throw new BuyerDomainError(
                'CHECKOUT_PENDING_RECOVERY_REQUIRED',
                'Pending checkout requires explicit recovery; auto-resume is disabled',
              );
            }
            throw new BuyerDomainError('CHECKOUT_ATTEMPT_INVALID', 'Checkout attempt is invalid');
          }
          throw error;
        }

        if (decision.action === 'REPLAY_SUCCESS') {
          return this.readReplay(client, access.tenant_id, decision, input);
        }
        if (decision.action === 'REPLAY_ERROR') {
          throw new BuyerDomainError(
            'CHECKOUT_ATTEMPT_INVALID',
            'Checkout attempt previously failed',
          );
        }
        if (decision.action === 'CONFLICT') {
          throw new BuyerDomainError(
            'CHECKOUT_IDEMPOTENCY_CONFLICT',
            'Checkout idempotency conflict',
          );
        }
        if (decision.action === 'RECOVER_PENDING' || decision.action === 'ABANDON_PENDING') {
          throw new BuyerDomainError(
            'CHECKOUT_PENDING_RECOVERY_REQUIRED',
            'Pending checkout requires explicit recovery; auto-resume is disabled',
          );
        }

        // A Quote may be consumed by exactly one order. A different business
        // idempotency key for the same consumed Quote must replay that order,
        // not create a second succeeded attempt (0019 quote-success uniqueness).
        const succeededByQuote = await client.query<{
          id: string;
          order_id: string;
          order_no: string | null;
          result_digest: string | null;
        }>(
          `SELECT id, order_id, order_no, result_digest
             FROM checkout_attempt
            WHERE tenant_id = $1 AND quote_id = $2 AND status = 'succeeded'
            ORDER BY updated_at DESC, id DESC
            LIMIT 1`,
          [access.tenant_id, input.quoteId],
        );
        const replayed = succeededByQuote.rows[0];
        if (replayed?.order_id) {
          return await this.readReplay(
            client,
            access.tenant_id,
            {
              action: 'REPLAY_SUCCESS',
              orderId: replayed.order_id,
              orderNo: replayed.order_no,
              resultDigest: replayed.result_digest,
              attemptId: replayed.id,
            },
            input,
          );
        }

        const fingerprint = await this.buildFingerprint(client, access.tenant_id, input);
        const attemptId = newUlid();
        await client.query(
          `INSERT INTO checkout_attempt
             (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id,
              cart_id, cart_version, status, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',NULL)`,
          [
            attemptId,
            access.tenant_id,
            input.buyer.buyerRef,
            input.idempotencyKey,
            fingerprint,
            input.quoteId,
            input.cartId,
            input.cartVersion,
          ],
        );

        const quoteRes = await client.query<QuoteRow>(
          `SELECT id, tenant_id, product_id, status, request_hash,
                  product_amount_minor, product_amount_snapshot, pricing_currency,
                  product_name_snapshot, product_desc_snapshot, expires_at,
                  consumed_order_id
             FROM quote WHERE id = $1 AND tenant_id = $2`,
          [input.quoteId, access.tenant_id],
        );
        const quote = quoteRes.rows[0];
        if (!quote) throw new BuyerDomainError('CHECKOUT_QUOTE_INVALID', 'Quote does not exist');
        if (quote.status === 'active' && new Date(quote.expires_at).getTime() <= Date.now()) {
          throw new BuyerDomainError('QUOTE_EXPIRED', 'Quote has expired');
        }
        if (quote.status === 'expired' || quote.status === 'cancelled') {
          throw new BuyerDomainError('CHECKOUT_QUOTE_INVALID', 'Quote is no longer active');
        }
        if (quote.product_amount_minor !== quote.product_amount_snapshot) {
          throw new BuyerDomainError(
            'QUOTE_AMOUNT_MISMATCH',
            'Quote amount snapshot is inconsistent',
          );
        }

        const cart = await this.loadCart(client, access.tenant_id, input, quote);
        const lines = await this.loadTrustedLines(client, access.tenant_id, cart, quote);
        const snapshot = await this.buildSnapshot(access.tenant_id, cart, lines, input);
        const storedLines = await client.query(
          `SELECT line_no, cart_item_id, product_id, product_version_id, quantity,
                  option_snapshot_hash, unit_amount_minor, line_amount_minor,
                  pricing_currency, region_code
             FROM quote_line WHERE tenant_id = $1 AND quote_id = $2 ORDER BY line_no`,
          [access.tenant_id, input.quoteId],
        );
        if ((storedLines.rowCount ?? 0) > 0) {
          const matches =
            storedLines.rows.length === snapshot.lines.length &&
            storedLines.rows.every((row, idx) => {
              const expected = snapshot.lines[idx]!;
              return (
                Number(row.line_no) === expected.lineNo &&
                row.cart_item_id === expected.cartItemId &&
                row.product_id === expected.productId &&
                row.product_version_id === expected.productVersionId &&
                Number(row.quantity) === expected.quantity &&
                row.option_snapshot_hash === expected.optionSnapshotHash &&
                String(row.unit_amount_minor) === expected.unitAmountMinor &&
                String(row.line_amount_minor) === expected.lineAmountMinor &&
                row.pricing_currency === expected.pricingCurrency &&
                row.region_code === expected.regionCode
              );
            });
          if (!matches) {
            throw new BuyerDomainError(
              'CHECKOUT_IDEMPOTENCY_CONFLICT',
              'Quote line snapshot changed',
            );
          }
        } else {
          for (const line of snapshot.lines) {
            await client.query(
              `INSERT INTO quote_line
                 (id, tenant_id, quote_id, line_no, cart_item_id, product_id,
                  product_version_id, quantity, option_snapshot_hash,
                  unit_amount_minor, line_amount_minor, pricing_currency, region_code)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
              [
                newUlid(),
                access.tenant_id,
                input.quoteId,
                line.lineNo,
                line.cartItemId,
                line.productId,
                line.productVersionId,
                line.quantity,
                line.optionSnapshotHash,
                line.unitAmountMinor,
                line.lineAmountMinor,
                line.pricingCurrency,
                line.regionCode,
              ],
            );
          }
        }

        const orderId = newUlid();
        const orderNo = newOrderNo();
        if (!ORDER_NO_RE.test(orderNo)) {
          throw new BuyerDomainError('INTERNAL_ERROR', 'Order number generation failed');
        }
        const plaintextToken = randomBytes(32).toString('base64url');
        const accessTokenHash = hashToken(plaintextToken);

        const finalize = await client.query<{
          new_status: string;
          consumed_order_id_out: string | null;
        }>(
          `SELECT new_status, consumed_order_id_out
             FROM public.gcos_quote_order_finalize($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            input.quoteId,
            access.tenant_id,
            orderId,
            orderNo,
            email,
            BigInt(quote.product_amount_minor).toString(),
            quote.product_name_snapshot,
            quote.product_desc_snapshot,
            tokenHash,
            quote.request_hash,
          ],
        );
        const finalized = finalize.rows[0];
        const effectiveOrderId = finalized?.consumed_order_id_out ?? null;
        if (!effectiveOrderId) {
          throw new BuyerDomainError('INTERNAL_ERROR', 'Finalize did not return an order');
        }

        const replay = effectiveOrderId !== orderId;
        let effectiveOrderNo = orderNo;
        if (replay) {
          const existing = await client.query<{ order_no: string }>(
            `SELECT order_no FROM customer_order WHERE id = $1 AND tenant_id = $2`,
            [effectiveOrderId, access.tenant_id],
          );
          effectiveOrderNo = existing.rows[0]?.order_no ?? '';
          if (!ORDER_NO_RE.test(effectiveOrderNo)) {
            throw new BuyerDomainError('INTERNAL_ERROR', 'Replayed order is inconsistent');
          }
        } else {
          await this.writeOrderItems(client, access.tenant_id, effectiveOrderId, lines, quote);
          await client.query(
            `INSERT INTO order_access (token_hash, order_no, order_id, tenant_id)
             VALUES ($1,$2,$3,$4)`,
            [accessTokenHash, orderNo, effectiveOrderId, access.tenant_id],
          );
          const anchorId = await this.anchors.createInTransaction(client, {
            orderId: effectiveOrderId,
            orderNo,
            tenantId: access.tenant_id,
            buyerRef: input.buyer.buyerRef,
            createdAppUserId: input.buyer.appUserId,
            email,
            sourceChannel: 'QUOTE_CHECKOUT',
            quoteId: input.quoteId,
            checkoutAttemptId: attemptId,
          });
          await client.query(
            `INSERT INTO order_fulfillment_bridge
               (id, tenant_id, order_id, order_no, quote_id, anchor_id,
                checkout_attempt_id, status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')`,
            [
              newUlid(),
              access.tenant_id,
              effectiveOrderId,
              orderNo,
              input.quoteId,
              anchorId,
              attemptId,
            ],
          );
        }

        const resultDigest = sha256(
          canonicalJson({
            orderId: effectiveOrderId,
            orderNo: effectiveOrderNo,
            status: 'pending_payment',
            amountMinor: quote.product_amount_minor,
            pricingCurrency: quote.pricing_currency,
            requestHashV2: snapshot.requestHash,
            checkoutAttemptId: attemptId,
          }),
        );
        await client.query(
          `UPDATE checkout_attempt
              SET status='succeeded', order_id=$1, order_no=$2, result_digest=$3,
                  updated_at=now()
            WHERE id=$4 AND tenant_id=$5`,
          [effectiveOrderId, effectiveOrderNo, resultDigest, attemptId, access.tenant_id],
        );

        return {
          orderNo: effectiveOrderNo,
          orderId: effectiveOrderId,
          paymentIntentId: attemptId,
          status: 'pending_payment',
          amountMinor: quote.product_amount_minor,
          pricingCurrency: quote.pricing_currency,
          accessToken: replay ? undefined : plaintextToken,
          accessTokenReturned: !replay,
          idempotent: replay,
          requestHashV2: snapshot.requestHash,
          resultDigest,
        };
      });
    } catch (error) {
      // Two concurrent keys for the same Quote can both finish finalize as the
      // same consumed order. The loser hits the 0019 succeeded-attempt unique
      // constraint; its transaction is already rolled back, so replay the
      // committed result in a fresh read-only transaction. No token is reissued.
      if (isQuoteAttemptUniqueViolation(error)) {
        return await this.replayByQuote(access.tenant_id, input);
      }
      if (error instanceof BuyerDomainError || error instanceof HttpException) {
        throw error;
      }
      throw new BuyerDomainError('INTERNAL_ERROR', 'Buyer checkout failed');
    }
  }

  private async replayByQuote(
    tenantId: string,
    input: BuyerCheckoutRequest,
  ): Promise<BuyerCheckoutView> {
    try {
      return await withTenant(this.pool, { tenantId }, async (client) => {
        const succeeded = await client.query<{
          id: string;
          order_id: string;
          order_no: string | null;
          result_digest: string | null;
        }>(
          `SELECT id, order_id, order_no, result_digest
             FROM checkout_attempt
            WHERE tenant_id = $1 AND quote_id = $2 AND status = 'succeeded'
            ORDER BY updated_at DESC, id DESC
            LIMIT 1`,
          [tenantId, input.quoteId],
        );
        const row = succeeded.rows[0];
        if (!row?.order_id) {
          throw new BuyerDomainError(
            'CHECKOUT_IDEMPOTENCY_CONFLICT',
            'Quote checkout result is unavailable',
          );
        }
        return await this.readReplay(
          client,
          tenantId,
          {
            action: 'REPLAY_SUCCESS',
            orderId: row.order_id,
            orderNo: row.order_no,
            resultDigest: row.result_digest,
            attemptId: row.id,
          },
          input,
        );
      });
    } catch (error) {
      if (error instanceof BuyerDomainError || error instanceof HttpException) throw error;
      throw new BuyerDomainError('INTERNAL_ERROR', 'Buyer checkout failed');
    }
  }

  private async loadAttempt(
    client: PoolClient,
    tenantId: string,
    input: BuyerCheckoutRequest,
  ): Promise<PersistedCheckoutAttempt | null> {
    const res = await client.query<AttemptRow>(
      `SELECT id, status, fingerprint, order_id, order_no, result_digest,
              error_code, expires_at
         FROM checkout_attempt
        WHERE tenant_id = $1 AND buyer_ref = $2 AND idempotency_key = $3`,
      [tenantId, input.buyer.buyerRef, input.idempotencyKey],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      attemptId: row.id,
      status: row.status,
      fingerprint: row.fingerprint,
      orderId: row.order_id,
      orderNo: row.order_no,
      resultDigest: row.result_digest,
      errorCode: row.error_code,
      expiresAt: row.expires_at === null ? null : iso(row.expires_at),
    };
  }

  private async buildFingerprint(
    client: PoolClient,
    tenantId: string,
    input: BuyerCheckoutRequest,
  ): Promise<string> {
    const requestHashV2 = await this.computeRequestHashV2(client, tenantId, input);
    return computeCheckoutFingerprint({
      cartId: input.cartId,
      quoteId: input.quoteId,
      cartVersion: input.cartVersion,
      requestHashV2,
      termsVersion: input.termsVersion,
      regionCode: input.regionCode,
      endpointVersion: ENDPOINT_VERSION,
    });
  }

  private async computeRequestHashV2(
    client: PoolClient,
    tenantId: string,
    input: BuyerCheckoutRequest,
  ): Promise<string> {
    const cart = await client.query<CartRow>(
      `SELECT id, store_id, quote_id, version FROM cart
        WHERE id = $1 AND tenant_id = $2 AND status = 'active'`,
      [input.cartId, tenantId],
    );
    const cartRow = cart.rows[0];
    if (!cartRow || cartRow.quote_id !== input.quoteId) {
      throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart is not active for this Quote');
    }
    const lines = await this.loadCartRows(client, tenantId, input.cartId);
    if (lines.length === 0) throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart is empty');
    // gcos_app has no direct SELECT on fee-policy tables (0015 least privilege).
    // Use explicit unbound sentinels so the v2 digest is deterministic without
    // widening application grants. Fee amounts remain the persisted Quote's.
    const feeLinesHash = ZERO_HASH;
    const feePolicyVersion = 'NONE';
    const taxPolicyVersion = 'NONE';
    const trusted: TrustedCartLine[] = lines.map((row) => ({
      cartItemId: row.id,
      productId: row.product_id,
      productVersionId: row.product_id,
      quantity: row.quantity,
      optionSnapshotHash: sha256(
        canonicalJson({
          cartItemId: row.id,
          productId: row.product_id,
          quantity: row.quantity,
          unitAmountMinor: row.amount_minor,
          pricingCurrency: row.pricing_currency,
          name: row.name,
          description: row.description,
        }),
      ),
      unitAmountMinor: row.amount_minor,
      pricingCurrency: row.pricing_currency,
      regionCode: input.regionCode,
    }));
    const snapshot = buildQuoteSnapshotV2({
      tenantId,
      storeId: cartRow.store_id,
      cartId: input.cartId,
      cartVersion: input.cartVersion,
      buyerRef: input.buyer.buyerRef,
      pricingCurrency: trusted[0]!.pricingCurrency,
      regionCode: input.regionCode,
      lines: trusted,
      feePolicyVersion,
      taxPolicyVersion,
      feeLinesHash,
      termsVersion: input.termsVersion,
    });
    return snapshot.requestHash;
  }

  private async loadCart(
    client: PoolClient,
    tenantId: string,
    input: BuyerCheckoutRequest,
    quote: QuoteRow,
  ): Promise<CartRow> {
    const res = await client.query<CartRow>(
      `SELECT id, store_id, quote_id, version FROM cart
        WHERE id = $1 AND tenant_id = $2 AND status = 'active'`,
      [input.cartId, tenantId],
    );
    const row = res.rows[0];
    if (!row) throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart is not active');
    if (row.quote_id !== quote.id) {
      throw new BuyerDomainError('CART_QUOTE_CONFLICT', 'Cart is bound to a different Quote');
    }
    if (Number(row.version) !== input.cartVersion) {
      throw new BuyerDomainError('CART_VERSION_CONFLICT', 'Cart version changed');
    }
    return row;
  }

  private async loadCartRows(
    client: PoolClient,
    tenantId: string,
    cartId: string,
  ): Promise<CartItemRow[]> {
    const res = await client.query<CartItemRow>(
      `SELECT ci.id, p.store_id, ci.product_id, ci.quantity, ci.pricing_currency,
              p.name, p.description, p.amount_minor,
              p.digital_file_id, p.cover_file_id
         FROM cart_item ci
         JOIN product p ON p.id = ci.product_id AND p.tenant_id = ci.tenant_id
        WHERE ci.tenant_id = $1 AND ci.cart_id = $2
          AND p.status = 'active' AND p.archived_at IS NULL
        ORDER BY ci.created_at, ci.id`,
      [tenantId, cartId],
    );
    return res.rows;
  }

  private async loadTrustedLines(
    client: PoolClient,
    tenantId: string,
    cart: CartRow,
    quote: QuoteRow,
  ): Promise<CartItemRow[]> {
    const rows = await this.loadCartRows(client, tenantId, cart.id);
    if (rows.length === 0) throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart is empty');
    if (!rows.some((row) => row.product_id === quote.product_id)) {
      throw new BuyerDomainError('CHECKOUT_QUOTE_INVALID', 'Quote product is absent from Cart');
    }
    for (const row of rows) {
      if (row.store_id !== cart.store_id) {
        throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart item store does not match Cart');
      }
      if (row.pricing_currency !== quote.pricing_currency) {
        throw new BuyerDomainError('CHECKOUT_CART_INVALID', 'Cart currency does not match Quote');
      }
      if (row.amount_minor !== quote.product_amount_minor && row.product_id === quote.product_id) {
        throw new BuyerDomainError('PRICE_CHANGED', 'Quote product price changed');
      }
      if (!row.digital_file_id) {
        throw new BuyerDomainError('ORDER_NO_DELIVERABLE_FILE', 'Product has no deliverable file');
      }
      const file = await client.query(
        `SELECT 1 FROM file_object
          WHERE id = $1 AND tenant_id = $2 AND purpose = 'digital_delivery'
            AND status = 'available' AND scan_status = 'clean'
            AND final_object_key IS NOT NULL AND final_version_id IS NOT NULL
            AND final_sha256 IS NOT NULL AND final_size_bytes IS NOT NULL`,
        [row.digital_file_id, tenantId],
      );
      if ((file.rowCount ?? 0) === 0) {
        throw new BuyerDomainError('ORDER_FILE_UNSAFE', 'Deliverable file is not safe');
      }
    }
    return rows.map((row) => ({ ...row, pricing_currency: row.pricing_currency }));
  }

  private async buildSnapshot(
    tenantId: string,
    cart: CartRow,
    rows: CartItemRow[],
    input: BuyerCheckoutRequest,
  ) {
    // Same explicit unbound policy sentinels as computeRequestHashV2(): no
    // additional least-privilege grant and no client-controlled policy value.
    const feeLinesHash = ZERO_HASH;
    const feePolicyVersion = 'NONE';
    const taxPolicyVersion = 'NONE';
    const trusted: TrustedCartLine[] = rows.map((row) => ({
      cartItemId: row.id,
      productId: row.product_id,
      productVersionId: row.product_id,
      quantity: row.quantity,
      optionSnapshotHash: sha256(
        canonicalJson({
          cartItemId: row.id,
          productId: row.product_id,
          quantity: row.quantity,
          unitAmountMinor: row.amount_minor,
          pricingCurrency: row.pricing_currency,
          name: row.name,
          description: row.description,
        }),
      ),
      unitAmountMinor: row.amount_minor,
      pricingCurrency: row.pricing_currency,
      regionCode: input.regionCode,
    }));
    return buildQuoteSnapshotV2({
      tenantId,
      storeId: cart.store_id,
      cartId: cart.id,
      cartVersion: Number(cart.version),
      buyerRef: input.buyer.buyerRef,
      pricingCurrency: rows[0]!.pricing_currency,
      regionCode: input.regionCode,
      lines: trusted,
      feePolicyVersion,
      taxPolicyVersion,
      feeLinesHash,
      termsVersion: input.termsVersion,
    });
  }

  private async writeOrderItems(
    client: PoolClient,
    tenantId: string,
    orderId: string,
    rows: CartItemRow[],
    quote: QuoteRow,
  ): Promise<void> {
    for (const row of rows) {
      await client.query(
        `INSERT INTO order_item
           (id, tenant_id, order_id, product_id, product_name, product_description,
            amount_minor, pricing_currency, digital_file_id, cover_file_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          newUlid(),
          tenantId,
          orderId,
          row.product_id,
          row.product_id === quote.product_id ? quote.product_name_snapshot : row.name,
          row.product_id === quote.product_id ? quote.product_desc_snapshot : row.description,
          row.amount_minor,
          quote.pricing_currency,
          row.digital_file_id,
          row.cover_file_id,
        ],
      );
    }
  }

  private async readReplay(
    client: PoolClient,
    tenantId: string,
    decision: Extract<ReturnType<typeof decideCheckoutAttempt>, { action: 'REPLAY_SUCCESS' }>,
    input: BuyerCheckoutRequest,
  ): Promise<BuyerCheckoutView> {
    const order = await client.query<{
      order_no: string;
      amount_minor: string;
      pricing_currency: string;
    }>(
      `SELECT order_no, amount_minor, pricing_currency
         FROM customer_order WHERE id = $1 AND tenant_id = $2`,
      [decision.orderId, tenantId],
    );
    const row = order.rows[0];
    return {
      orderNo: row?.order_no ?? decision.orderNo,
      orderId: decision.orderId,
      paymentIntentId: decision.attemptId ?? '',
      status: 'pending_payment',
      amountMinor: row?.amount_minor ?? null,
      pricingCurrency: row?.pricing_currency ?? null,
      accessTokenReturned: false,
      idempotent: true,
      requestHashV2: await this.computeRequestHashV2(client, tenantId, input),
      resultDigest: decision.resultDigest,
    };
  }
}
