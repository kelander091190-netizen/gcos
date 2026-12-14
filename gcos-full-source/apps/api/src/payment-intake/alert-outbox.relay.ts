/**
 * Alert outbox relay — FIX-012 boundary.
 *
 * Alert intent is persisted with the business fact. External delivery happens
 * only after commit, via a fresh lease/fencing protocol. Transport failure does
 * not roll back the payment business state. Dedup prevents repeated enqueue;
 * it does not claim exactly-once external delivery for non-idempotent channels.
 */

import type { PaymentIntakeStore } from './payment-intake.store';
import type { AlertDeliveryResult, AlertRecord, Clock } from './types';

export interface AlertTransport {
  send(alert: AlertRecord): Promise<void>;
}

export interface AlertRelayOptions {
  readonly store: PaymentIntakeStore;
  readonly clock: Clock;
  readonly workerId: string;
  readonly leaseMs?: number;
  readonly maxAttempts?: number;
  readonly retryDelayMs?: number;
}

export class AlertOutboxRelay {
  constructor(private readonly options: AlertRelayOptions) {}

  async relayOnce(transport: AlertTransport): Promise<AlertDeliveryResult[]> {
    const nowMs = this.options.clock.nowMs();
    const due = await this.options.store.listDueAlerts(nowMs, 50);
    const results: AlertDeliveryResult[] = [];

    for (const candidate of due) {
      const claimed = await this.options.store.claimAlert(
        candidate.alert_id,
        this.options.workerId,
        nowMs,
        this.options.leaseMs ?? 1000,
      );
      if (!claimed) {
        results.push({ alertId: candidate.alert_id, outcome: 'NONE' });
        continue;
      }

      // External IO is deliberately outside the business transaction/lock.
      try {
        await transport.send(claimed);
        const sent = await this.options.store.markAlertSent(
          claimed.alert_id,
          this.options.workerId,
          claimed.generation,
        );
        results.push({ alertId: claimed.alert_id, outcome: sent ? 'SENT' : 'NONE' });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.options.store.markAlertFailed(
          claimed.alert_id,
          this.options.workerId,
          claimed.generation,
          message,
          this.options.maxAttempts ?? 3,
          this.options.retryDelayMs ?? 0,
          this.options.clock.nowMs(),
        );
        const latest = await this.options.store.listDueAlerts(this.options.clock.nowMs(), 50);
        const state = latest.some((item) => item.alert_id === claimed.alert_id)
          ? 'RETRY_SCHEDULED'
          : 'DEAD_LETTER';
        results.push({ alertId: claimed.alert_id, outcome: state });
      }
    }
    return results;
  }
}
