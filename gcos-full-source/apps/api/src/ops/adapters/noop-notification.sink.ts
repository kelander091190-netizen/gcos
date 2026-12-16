import { Injectable } from '@nestjs/common';
import { opsNow } from '../ops.ids';
import type {
  DeliveryContext,
  NotificationSinkPort,
  SinkQueryResult,
} from '../ops.ports';
import type { DeliveryResult, OutboxEntry } from '../ops.types';

/**
 * Explicit LOCAL_DELIVERED sink. NO email, NO SMS, NO HTTP, NO webhook.
 * It only returns an in-process delivery marker for the internal simulation.
 *
 * The in-process ledger makes the sink idempotent by `idempotencyKey` and lets
 * `queryResult` answer reconciliation questions, which is what the v3 worker
 * needs to resolve an UNKNOWN attempt without double-sending.
 */
@Injectable()
export class NoopNotificationSink implements NotificationSinkPort {
  private readonly delivered = new Map<string, DeliveryResult>();

  deliver(entry: OutboxEntry, context?: DeliveryContext): DeliveryResult {
    const key = context?.idempotencyKey ?? `gcos-outbox:${entry.id}`;
    const existing = this.delivered.get(key);
    if (existing) return existing;
    const result: DeliveryResult = { status: 'LOCAL_DELIVERED', sink: 'NOOP', deliveredAt: opsNow() };
    this.delivered.set(key, result);
    return result;
  }

  queryResult(idempotencyKey: string): SinkQueryResult | null {
    const found = this.delivered.get(idempotencyKey);
    return found ? { delivered: true, externalRef: `noop:${idempotencyKey}` } : null;
  }
}
