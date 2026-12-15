import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { PostgresPaymentIntakeStore } from './postgres-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import { PaymentRecoveryWorker } from './payment-worker';
import { PaymentInternalController } from './payment-internal.controller';
import { PaymentQueryController } from './payment-query.controller';
import { PaymentQueryService } from './payment-query.service';
import { MockPaymentBridgeService } from './mock-payment-bridge.service';
import { OrderExpectedEvidenceProvider } from './integration/order-expected-evidence.provider';
import { FinancialLedgerModule } from '../financial-ledger/financial-ledger.module';
import { FINANCIAL_ORDER_SETTLEMENT } from '../financial-ledger/financial-ledger.tokens';
import type { SettlementPort } from './types';
import { PaymentTenantGate, SystemClock } from './integration/runtime-dependencies';
import {
  PAYMENT_CLOCK,
  PAYMENT_EXPECTED_EVIDENCE,
  PAYMENT_INTAKE_STORE,
  PAYMENT_RECOVERY_WORKER,
  PAYMENT_SETTLEMENT_PORT,
  PAYMENT_TENANT_GATE,
} from './payment-intake.tokens';

/**
 * Runtime wiring for the authorized Buyer Checkout → PAY-EI → Order chain.
 * No Provider adapter, no ledger and no migration are introduced here.
 */
@Module({
  imports: [FinancialLedgerModule],
  controllers: [PaymentInternalController, PaymentQueryController],
  providers: [
    {
      provide: PAYMENT_INTAKE_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresPaymentIntakeStore(pool),
    },
    PaymentTenantGate,
    SystemClock,
    OrderExpectedEvidenceProvider,
    { provide: PAYMENT_TENANT_GATE, useExisting: PaymentTenantGate },
    { provide: PAYMENT_CLOCK, useExisting: SystemClock },
    { provide: PAYMENT_EXPECTED_EVIDENCE, useExisting: OrderExpectedEvidenceProvider },
    { provide: PAYMENT_SETTLEMENT_PORT, useExisting: FINANCIAL_ORDER_SETTLEMENT },
    {
      provide: PaymentIntakeService,
      inject: [
        PAYMENT_INTAKE_STORE,
        PAYMENT_TENANT_GATE,
        PAYMENT_EXPECTED_EVIDENCE,
        PAYMENT_SETTLEMENT_PORT,
        PAYMENT_CLOCK,
      ],
      useFactory: (
        store: PostgresPaymentIntakeStore,
        tenantGate: PaymentTenantGate,
        expectedEvidence: OrderExpectedEvidenceProvider,
        settlement: SettlementPort,
        clock: SystemClock,
      ) => new PaymentIntakeService({ store, tenantGate, expectedEvidence, settlement, clock }),
    },
    MockPaymentBridgeService,
    {
      provide: PaymentQueryService,
      inject: [PAYMENT_INTAKE_STORE, PAYMENT_TENANT_GATE],
      useFactory: (
        store: PostgresPaymentIntakeStore,
        tenantGate: PaymentTenantGate,
      ): PaymentQueryService => new PaymentQueryService(store, tenantGate),
    },
    {
      provide: PAYMENT_RECOVERY_WORKER,
      inject: [PAYMENT_INTAKE_STORE, PAYMENT_CLOCK, PaymentIntakeService, PAYMENT_SETTLEMENT_PORT],
      useFactory: (
        store: PostgresPaymentIntakeStore,
        clock: SystemClock,
        intake: PaymentIntakeService,
        settlement: SettlementPort,
      ) =>
        new PaymentRecoveryWorker({
          store,
          clock,
          workerId: 'gcos-payment-recovery',
          handlers: {
            RECOVER_UNKNOWN: async () => {
              await intake.recoverUnknownOperations();
            },
            FULFILLMENT: async (task) => {
              await settlement.markPaidOnce({
                tenantId: task.tenant_id,
                paymentIntentId: task.payment_intent_id,
                orderReference: '',
                externalEventId: task.external_event_id,
              });
            },
          },
        }),
    },
  ],
  exports: [
    PaymentIntakeService,
    MockPaymentBridgeService,
    PaymentQueryService,
    PAYMENT_INTAKE_STORE,
    PAYMENT_EXPECTED_EVIDENCE,
    PAYMENT_SETTLEMENT_PORT,
    PAYMENT_RECOVERY_WORKER,
  ],
})
export class PaymentIntakeModule {}
