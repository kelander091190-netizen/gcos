import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { isQuoteUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { BuyerDomainError } from './buyer.errors';
import { BuyerScopedCartService } from './buyer-scoped-cart.service';
import type { BuyerContext } from './buyer.types';
import type { BuyerScopedCartView } from './buyer-scoped-cart.dto';

export interface BuyerCartRecoveryCandidate {
  readonly cartId: string;
  readonly tenantId: string;
  readonly storeSlug: string;
  readonly status: string;
  readonly updatedAt: string;
}

export interface BuyerCartRecoveryView {
  readonly mode: 'SAME_BUYER' | 'LINKED_IDENTITY' | 'ANONYMOUS_SAME_SESSION';
  readonly candidates: readonly BuyerCartRecoveryCandidate[];
  readonly conflictStrategy: 'EXPLICIT_SELECTION_ONLY';
}

/**
 * Phase 20 B-05. Recovery never trusts a client-supplied buyerId or tenant.
 * Candidates are resolved through server-written cart anchors and verified
 * buyer REF links; the caller must explicitly claim one cart. No silent merge
 * is performed because the frozen one-product checkout rule forbids it.
 */
@Injectable()
export class BuyerCartRecoveryService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly carts: BuyerScopedCartService,
  ) {}

  async recover(buyer: BuyerContext): Promise<BuyerCartRecoveryView> {
    const refs = await this.allowedBuyerRefs(buyer);
    const rows = await this.pool.query<{
      cart_id: string;
      tenant_id: string;
      buyer_session_id: string;
    }>(
      `SELECT a.cart_id, a.tenant_id, a.buyer_session_id
         FROM public.buyer_cart_access a
         JOIN public.buyer_session s ON s.id = a.buyer_session_id
        WHERE s.buyer_ref = ANY($1::text[])
          AND s.revoked_at IS NULL AND s.expires_at > now() AND s.risk_state = 'active'
        ORDER BY a.created_at DESC
        LIMIT 20`,
      [refs],
    );
    const candidates: BuyerCartRecoveryCandidate[] = [];
    for (const row of rows.rows) {
      if (!isQuoteUlid(row.cart_id) || !isQuoteUlid(row.tenant_id)) continue;
      const detail = await withTenant(this.pool, { tenantId: row.tenant_id }, async (client) =>
        client.query<{ status: string; updated_at: string }>(
          `SELECT status, updated_at::text FROM public.cart
            WHERE id = $1 AND tenant_id = $2 AND status = 'active'`,
          [row.cart_id, row.tenant_id],
        ),
      );
      const cart = detail.rows[0];
      if (!cart) continue;
      // Resolve the store id through the tenant-scoped cart row, never from client input.
      const storeRow = await withTenant(this.pool, { tenantId: row.tenant_id }, async (client) =>
        client.query<{ store_id: string }>(
          `SELECT store_id FROM public.cart WHERE id = $1 AND tenant_id = $2`,
          [row.cart_id, row.tenant_id],
        ),
      );
      const storeId = storeRow.rows[0]?.store_id;
      const storeSlug = storeId
        ? (
            await this.pool.query<{ slug: string }>(
              `SELECT slug FROM public_store_index
                WHERE tenant_id = $1 AND store_id = $2 AND is_public = true`,
              [row.tenant_id, storeId],
            )
          ).rows[0]?.slug
        : undefined;
      if (!storeSlug) continue;
      candidates.push({
        cartId: row.cart_id,
        tenantId: row.tenant_id,
        storeSlug,
        status: cart.status,
        updatedAt: cart.updated_at,
      });
    }
    return {
      mode: buyer.appUserId
        ? 'LINKED_IDENTITY'
        : refs.length > 1
          ? 'SAME_BUYER'
          : 'ANONYMOUS_SAME_SESSION',
      candidates,
      conflictStrategy: 'EXPLICIT_SELECTION_ONLY',
    };
  }

  async claim(
    cartId: string,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    if (!isQuoteUlid(cartId)) {
      throw new BuyerDomainError('VALIDATION_ERROR', 'Invalid cart id', 422);
    }
    const refs = await this.allowedBuyerRefs(buyer);
    const anchor = await this.pool.query<{ tenant_id: string; buyer_ref: string }>(
      `SELECT a.tenant_id, s.buyer_ref
         FROM public.buyer_cart_access a
         JOIN public.buyer_session s ON s.id = a.buyer_session_id
        WHERE a.cart_id = $1`,
      [cartId],
    );
    const row = anchor.rows[0];
    if (!row || !refs.includes(row.buyer_ref)) {
      throw new BuyerDomainError('BUYER_CART_NOT_FOUND', 'Cart not found', 404);
    }
    if (!isQuoteUlid(row.tenant_id)) {
      throw new BuyerDomainError('VALIDATION_ERROR', 'Invalid cart tenant', 422);
    }
    const updated = await this.pool.query(
      `UPDATE public.buyer_cart_access
          SET buyer_session_id = $1
        WHERE cart_id = $2`,
      [buyer.buyerSessionId, cartId],
    );
    if ((updated.rowCount ?? 0) !== 1) {
      throw new BuyerDomainError('BUYER_CART_NOT_FOUND', 'Cart not found', 404);
    }
    return this.carts.get(cartId, buyer, requestId);
  }

  private async allowedBuyerRefs(buyer: BuyerContext): Promise<string[]> {
    const refs = new Set<string>([buyer.buyerRef]);
    if (buyer.appUserId) {
      const linked = await this.pool.query<{ buyer_ref: string }>(
        `SELECT buyer_ref FROM public.buyer_identity_link WHERE app_user_id = $1`,
        [buyer.appUserId],
      );
      for (const row of linked.rows) refs.add(row.buyer_ref);
    }
    return [...refs];
  }
}
