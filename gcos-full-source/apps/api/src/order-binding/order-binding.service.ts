import { Injectable } from '@nestjs/common';
import {
  PostgresOrderBindingRepository,
  type OrderBindingRecord,
} from './postgres-order-binding.repository';

/**
 * Read-side authority for the E-stage mock order binding.
 * The write path is the same-transaction SettlementTransaction method and is
 * intentionally not exposed here. No journal fallback exists.
 */
@Injectable()
export class OrderBindingService {
  constructor(private readonly repository: PostgresOrderBindingRepository) {}

  async getAuthoritative(tenantId: string, orderId: string): Promise<OrderBindingRecord | null> {
    const binding = await this.repository.get(tenantId, orderId);
    if (!binding) return null;
    if (binding.factMode !== 'MOCK_ONLY') return null;
    if (binding.status !== 'ACTIVE') return null;
    if (binding.journalId !== null) return null;
    return binding;
  }
}
