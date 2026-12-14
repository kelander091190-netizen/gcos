import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { BuyerDomainError } from './buyer.errors';
import type { BuyerOrderCenterItem, BuyerOrderCenterView } from './buyer-order-center.dto';
import type { BuyerContext } from './buyer.types';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

/**
 * Buyer order centre. Both halves of the principal come from the server:
 * buyerRef from the BuyerSessionGuard context, email digest from the active
 * buyer_session row. The definer function joins ACTIVE trust anchors to orders.
 */
@Injectable()
export class BuyerOrderCenterService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  async list(buyer: BuyerContext, requestId: string): Promise<BuyerOrderCenterView> {
    const session = await this.pool.query<{ email: string | null }>(
      `SELECT email FROM buyer_session
        WHERE id = $1 AND revoked_at IS NULL AND expires_at > now() AND risk_state = 'active'`,
      [buyer.buyerSessionId],
    );
    const email = session.rows[0]?.email;
    if (!email) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session has no trusted email');
    }

    const result = await this.pool.query<{ list: BuyerOrderCenterItem[] | null }>(
      `SELECT public.gcos_buyer_order_list($1, $2) AS list`,
      [buyer.buyerRef, this.anchors.emailDigest(email)],
    );
    return { items: result.rows[0]?.list ?? [], requestId };
  }
}
