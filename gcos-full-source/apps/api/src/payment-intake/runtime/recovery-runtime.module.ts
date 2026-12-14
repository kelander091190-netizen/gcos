/**
 * Work package D — composition root for the bounded recovery pass.
 * It is mounted by the authorized main AppModule wiring and does not change
 * the frozen intake semantics.
 */
import { Module } from '@nestjs/common';
import { AlertOutboxRelay } from '../alert-outbox.relay';
import { SystemClock } from '../integration/runtime-dependencies';
import { PaymentIntakeModule } from '../payment-intake.module';
import type { PaymentIntakeStore } from '../payment-intake.store';
import {
  PAYMENT_CLOCK,
  PAYMENT_INTAKE_STORE,
  PAYMENT_RECOVERY_WORKER,
} from '../payment-intake.tokens';
import type { Clock } from '../types';
import type { PaymentRecoveryWorker } from '../payment-worker';
import { NoopAlertTransport } from './noop-alert.transport';
import { RecoveryOrchestrator } from './recovery-orchestrator';
import { RecoveryRuntimeController } from './recovery-runtime.controller';
import {
  PAYMENT_ALERT_RELAY,
  PAYMENT_ALERT_TRANSPORT,
  PAYMENT_RECOVERY_ORCHESTRATOR,
} from './recovery-runtime.tokens';

@Module({
  imports: [PaymentIntakeModule],
  controllers: [RecoveryRuntimeController],
  providers: [
    { provide: PAYMENT_CLOCK, useClass: SystemClock },
    { provide: PAYMENT_ALERT_TRANSPORT, useClass: NoopAlertTransport },
    {
      provide: PAYMENT_ALERT_RELAY,
      inject: [PAYMENT_INTAKE_STORE, PAYMENT_CLOCK],
      useFactory: (store: PaymentIntakeStore, clock: Clock) =>
        new AlertOutboxRelay({
          store,
          clock,
          workerId: 'gcos-alert-relay',
          leaseMs: 1000,
        }),
    },
    {
      provide: PAYMENT_RECOVERY_ORCHESTRATOR,
      inject: [PAYMENT_RECOVERY_WORKER, PAYMENT_ALERT_RELAY, PAYMENT_ALERT_TRANSPORT],
      useFactory: (
        worker: PaymentRecoveryWorker,
        relay: AlertOutboxRelay,
        transport: NoopAlertTransport,
      ) => new RecoveryOrchestrator(worker, relay, transport),
    },
  ],
  exports: [PAYMENT_RECOVERY_ORCHESTRATOR, PAYMENT_ALERT_RELAY, PAYMENT_ALERT_TRANSPORT],
})
export class RecoveryRuntimeModule {}
