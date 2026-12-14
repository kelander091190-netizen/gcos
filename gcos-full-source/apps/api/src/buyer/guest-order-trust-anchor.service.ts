import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { normalizeEmail } from '../auth/crypto';
import { BuyerDomainError } from './buyer.errors';

type Queryable = Pick<PoolClient, 'query'>;

interface AnchorRow {
  anchor_id: string;
  order_id: string;
  tenant_id: string;
  email_digest: string;
  anchor_state: string;
}

/** Public safe projection of the trusted anchor, never containing plaintext email. */
export interface ResolvedTrustAnchor {
  readonly anchorId: string;
  readonly orderId: string;
  readonly tenantId: string;
  readonly emailDigest: string;
  readonly anchorState: 'ACTIVE';
}

/**
 * Application-side gateway for the DB-side guest order trust anchor.
 * The lookup function is the only supported read path: no direct table DML is
 * granted to gcos_app, and no plaintext email is returned to callers.
 */
@Injectable()
export class GuestOrderTrustAnchorService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  emailDigest(email: string): string {
    return createHash('sha256').update(normalizeEmail(email)).digest('hex');
  }

  /**
   * Resolve an ACTIVE trust anchor through the controlled DEFINER lookup.
   * The buyer ref and order number are the only lookup inputs; tenant and
   * internal order id are returned by the database, never accepted from the
   * client. A trusted email digest may be supplied for an additional equality
   * check, but plaintext email is never persisted here.
   */
  async lookupActive(input: {
    buyerRef: string;
    orderNo: string;
    email?: string;
  }): Promise<ResolvedTrustAnchor> {
    const result = await this.pool.query(
      `SELECT anchor_id, order_id, tenant_id, email_digest, anchor_state
         FROM public.gcos_guest_order_trust_anchor_lookup($1, $2)`,
      [input.buyerRef, input.orderNo],
    );
    if (result.rowCount !== 1) {
      throw new BuyerDomainError('BUYER_ORDER_NOT_FOUND', 'Order not found', 404);
    }
    const row = result.rows[0] as AnchorRow;
    const digest = String(row.email_digest).trim();
    const digestMatches = input.email === undefined || digest === this.emailDigest(input.email);
    if (String(row.anchor_state).trim() !== 'ACTIVE' || !digestMatches) {
      throw new BuyerDomainError('BUYER_ORDER_NOT_FOUND', 'Order not found', 404);
    }
    return {
      anchorId: String(row.anchor_id).trim(),
      orderId: String(row.order_id).trim(),
      tenantId: String(row.tenant_id).trim(),
      emailDigest: digest,
      anchorState: 'ACTIVE',
    };
  }

  async assertClaimable(
    queryable: Queryable,
    input: { buyerRef: string; orderNo: string; email?: string },
  ): Promise<void> {
    const result = await queryable.query(
      `SELECT anchor_id, order_id, tenant_id, email_digest, anchor_state
         FROM public.gcos_guest_order_trust_anchor_lookup($1, $2)`,
      [input.buyerRef, input.orderNo],
    );
    if (result.rowCount !== 1) {
      throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
    }
    const row = result.rows[0] as AnchorRow;
    const digestMatches =
      input.email === undefined ||
      String(row.email_digest).trim() === this.emailDigest(input.email);
    if (String(row.anchor_state).trim() !== 'ACTIVE' || !digestMatches) {
      throw new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed');
    }
  }

  /** Used by the buyer order service inside the same DB transaction. */
  async createInTransaction(
    client: Queryable,
    input: {
      orderId: string;
      orderNo: string;
      tenantId: string;
      buyerRef: string;
      createdAppUserId: string | null;
      email: string;
      sourceChannel: 'QUOTE_CHECKOUT' | 'PUBLIC_BUYER_ORDER';
      quoteId: string | null;
      checkoutAttemptId: string | null;
    },
  ): Promise<string> {
    const result = await client.query(
      `SELECT public.gcos_guest_order_trust_anchor_create(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) AS anchor_id`,
      [
        input.orderId,
        input.orderNo,
        input.tenantId,
        input.buyerRef,
        input.createdAppUserId,
        this.emailDigest(input.email),
        false,
        input.sourceChannel,
        input.quoteId,
        input.checkoutAttemptId,
      ],
    );
    if (result.rowCount !== 1) {
      throw new BuyerDomainError('BUYER_CLAIM_CONFLICT', 'Order trust anchor could not be created');
    }
    return String((result.rows[0] as { anchor_id: string }).anchor_id);
  }

  async assertUsableOnPool(input: {
    buyerRef: string;
    orderNo: string;
    email?: string;
  }): Promise<void> {
    await this.assertClaimable(this.pool, input);
  }
}
