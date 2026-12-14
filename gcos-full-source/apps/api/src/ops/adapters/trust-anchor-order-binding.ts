import { Injectable } from '@nestjs/common';
import { BuyerDomainError } from '../../buyer/buyer.errors';
import { GuestOrderTrustAnchorService } from '../../buyer/guest-order-trust-anchor.service';
import { opsInvalidInput } from '../ops.errors';
import type { DisputeOrderBindingPort } from '../ops.ports';

/**
 * Read-only adapter. The DB-side guest order trust anchor is the authoritative
 * (buyer_ref, order_no) binding: it returns a row only for an ACTIVE anchor
 * owned by that buyer. A failed lookup therefore means "order unbound", and
 * the dispute must be rejected. No email/token/provider is involved.
 */
@Injectable()
export class TrustAnchorOrderBinding implements DisputeOrderBindingPort {
  constructor(private readonly anchors: GuestOrderTrustAnchorService) {}

  async assertBuyerOrderBinding(buyerRef: string, orderNo: string): Promise<void> {
    try {
      await this.anchors.assertUsableOnPool({ buyerRef, orderNo });
    } catch (error) {
      // Fail closed. Both an invalid binding and an unavailable lookup are
      // reported as "unbound" — never as a successful dispute creation.
      if (error instanceof BuyerDomainError) {
        throw opsInvalidInput('订单未绑定当前买家，争议未创建');
      }
      throw error;
    }
  }
}
