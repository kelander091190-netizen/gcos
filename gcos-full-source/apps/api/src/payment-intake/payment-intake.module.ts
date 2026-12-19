import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { PlatformGuard } from '../platform/platform.guard';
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
import { MerchantPaymentEligibilityGate } from './eligibility/payment-eligibility.gate';
import { PaymentEligibilityController } from './eligibility/payment-eligibility.controller';
import { ProviderOnboardingAuthorization } from './eligibility/provider-onboarding-authorization';
import {
  InMemoryKeyRotationStore,
  KEY_ROTATION_STORE,
  PostgresKeyRotationStore,
  ProviderKeyRotationService,
} from './key-rotation/provider-key-rotation.service';
import { ProviderKeyRotationController } from './key-rotation/provider-key-rotation.controller';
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
 * PAY-003/013/014 add the local mock capability gate, key-rotation state
 * machine and their HTTP surfaces — all MOCK_ONLY, no real Provider.
 */
@Module({
  imports: [FinancialLedgerModule],
  controllers: [
    PaymentInternalController,
    PaymentQueryController,
    PaymentEligibilityController,
    ProviderKeyRotationController,
  ],
  providers: [
    MerchantPaymentEligibilityGate,
    ProviderOnboardingAuthorization,
    MerchantRoleGuard,
    PlatformGuard,
    CommercialPlatformGuard,
    ProviderKeyRotationService,
    {
      provide: KEY_ROTATION_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresKeyRotationStore(pool),
    },
    InMemoryKeyRotationStore,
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
    MerchantPaymentEligibilityGate,
    ProviderOnboardingAuthorization,
    ProviderKeyRotationService,
  ],
})
export class PaymentIntakeModule {}
