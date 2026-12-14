/**
 * Work package D — single bounded recovery pass.
 *
 * Order is fixed and observable: expired worker leases are reclaimed first,
 * then due worker tasks are processed, then the alert outbox is relayed. This
 * keeps generation fencing ahead of any handler work and never mixes external
 * delivery into a business transaction.
 */
import type { AlertOutboxRelay, AlertTransport } from '../alert-outbox.relay';
import type { PaymentRecoveryWorker } from '../payment-worker';
import type { AlertDeliveryResult, WorkerTickResult } from '../types';

export interface RecoveryRunOnceResult {
  readonly sequence: 'T_REAP_THEN_TICK_THEN_RELAY';
  readonly reaped: number;
  readonly tick: WorkerTickResult;
  readonly alerts: readonly AlertDeliveryResult[];
}

export class RecoveryOrchestrator {
  constructor(
    private readonly worker: PaymentRecoveryWorker,
    private readonly relay: AlertOutboxRelay,
    private readonly transport: AlertTransport,
  ) {}

  async runOnce(): Promise<RecoveryRunOnceResult> {
    const reaped = await this.worker.tReap();
    const tick = await this.worker.tick();
    const alerts = await this.relay.relayOnce(this.transport);
    return { sequence: 'T_REAP_THEN_TICK_THEN_RELAY', reaped, tick, alerts };
  }
}
