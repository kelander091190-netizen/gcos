import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { MOCK_ONLY_FACT_MODE } from './order-binding.domain';

export interface OrderBindingRecord {
  readonly bindingId: string;
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly orderNo: string;
  readonly quoteId: string;
  readonly quoteHash: string;
  readonly checkoutAttemptId: string;
  readonly paymentEventId: string;
  readonly paymentEventRef: string;
  readonly paymentEventDigest: string;
  readonly financialEventId: string;
  readonly financialEventDigest: string;
  readonly journalId: string | null;
  readonly factMode: 'MOCK_ONLY';
  readonly evidenceSha256: string;
  readonly policyVersion: number;
  readonly amountMinor: string;
  readonly currency: string;
  readonly status: 'ACTIVE';
  readonly createdAt: string;
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`ORDER_BINDING_FIELD_INVALID:${label}`);
  }
  return value;
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapBinding(value: unknown): OrderBindingRecord | null {
  if (!value || typeof value !== 'object') return null;
  const b = value as Record<string, unknown>;
  const factMode = text(b.fact_mode, 'fact_mode');
  if (factMode !== MOCK_ONLY_FACT_MODE) return null;
  return {
    bindingId: text(b.binding_id, 'binding_id'),
    tenantId: text(b.tenant_id, 'tenant_id'),
    orderId: text(b.order_id, 'order_id'),
    orderItemId: text(b.order_item_id, 'order_item_id'),
    orderNo: text(b.order_no, 'order_no'),
    quoteId: text(b.quote_id, 'quote_id'),
    quoteHash: text(b.quote_hash, 'quote_hash'),
    checkoutAttemptId: text(b.checkout_attempt_id, 'checkout_attempt_id'),
    paymentEventId: text(b.payment_event_id, 'payment_event_id'),
    paymentEventRef: text(b.payment_event_ref, 'payment_event_ref'),
    paymentEventDigest: text(b.payment_event_digest, 'payment_event_digest'),
    financialEventId: text(b.financial_event_id, 'financial_event_id'),
    financialEventDigest: text(b.financial_event_digest, 'financial_event_digest'),
    journalId: nullableText(b.journal_id),
    factMode: MOCK_ONLY_FACT_MODE,
    evidenceSha256: text(b.evidence_sha256, 'evidence_sha256'),
    policyVersion: Number(b.policy_version),
    amountMinor: text(b.amount_minor, 'amount_minor'),
    currency: text(b.currency, 'currency'),
    status: 'ACTIVE',
    createdAt: text(b.created_at, 'created_at'),
  };
}

@Injectable()
export class PostgresOrderBindingRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async get(tenantId: string, orderId: string): Promise<OrderBindingRecord | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<{ payload: unknown }>(
        `SELECT public.gcos_order_binding_get_v1($1, $2) AS payload`,
        [tenantId, orderId],
      );
      return mapBinding(result.rows[0]?.payload);
    });
  }
}
