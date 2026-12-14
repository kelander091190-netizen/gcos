import { Injectable } from '@nestjs/common';
import { OrderBindingService } from '../../order-binding/order-binding.service';
import type { UnknownRecoveryBindingPort } from '../refund.ports';
import type { UnknownRecoveryBindingSnapshot } from '../refund-unknown-evidence';

/**
 * P0-A production binding lookup. It delegates to the E-stage authoritative
 * Binding read service and has no journal or latest-record fallback.
 */
@Injectable()
export class OrderBindingUnknownRecoveryAdapter implements UnknownRecoveryBindingPort {
  constructor(private readonly orderBindings: OrderBindingService) {}

  async getAuthoritative(
    tenantId: string,
    orderId: string,
  ): Promise<UnknownRecoveryBindingSnapshot | null> {
    return this.orderBindings.getAuthoritative(tenantId, orderId);
  }
}
