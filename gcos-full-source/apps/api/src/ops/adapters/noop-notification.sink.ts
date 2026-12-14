import { Injectable } from '@nestjs/common';
import { opsNow } from '../ops.ids';
import type { NotificationSinkPort } from '../ops.ports';
import type { DeliveryResult, OutboxEntry } from '../ops.types';

/**
 * Explicit LOCAL_DELIVERED sink. NO email, NO SMS, NO HTTP, NO webhook.
 * It only returns an in-process delivery marker for the internal simulation.
 */
@Injectable()
export class NoopNotificationSink implements NotificationSinkPort {
  deliver(_entry: OutboxEntry): DeliveryResult {
    return { status: 'LOCAL_DELIVERED', sink: 'NOOP', deliveredAt: opsNow() };
  }
}
