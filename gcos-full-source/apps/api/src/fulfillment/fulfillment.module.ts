import { Module } from '@nestjs/common';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import {
  FULFILLMENT_ORDER_AUTHORITY,
  FULFILLMENT_REPOSITORY,
  InMemoryFulfillmentOrderAuthority,
  InMemoryFulfillmentRepository,
} from './fulfillment.repository';
import { readFulfillmentPersistenceMode } from './fulfillment-persistence-mode';
import { PostgresFulfillmentRepository } from './postgres-fulfillment.repository';
import { FulfillmentController } from './fulfillment.controller';
import { FulfillmentService } from './fulfillment.service';
import { AutoAcceptanceController } from './auto-acceptance.controller';
import {
  AutoAcceptanceService,
  DISPUTE_REFUND_AUTHORITY,
  NoDisputeRefundAuthority,
} from './auto-acceptance.service';
import {
  ACCEPTANCE_DECISION_STORE,
  InMemoryAcceptanceDecisionStore,
  PostgresAcceptanceDecisionStore,
} from './auto-acceptance.store';

/**
 * Internal-only fulfillment module. Imported by IdentityModule so app.module.ts
 * remains unchanged. No product, payment, refund or ledger module is imported.
 * ORD-007 adds the persistent auto-acceptance runner + API trigger here.
 */
@Module({
  controllers: [FulfillmentController, AutoAcceptanceController],
  providers: [
    FulfillmentService,
    InMemoryFulfillmentRepository,
    PostgresFulfillmentRepository,
    {
      provide: FULFILLMENT_REPOSITORY,
      inject: [InMemoryFulfillmentRepository, PostgresFulfillmentRepository],
      useFactory: (
        memory: InMemoryFulfillmentRepository,
        postgres: PostgresFulfillmentRepository,
      ) => (readFulfillmentPersistenceMode() === 'postgres' ? postgres : memory),
    },
    { provide: FULFILLMENT_ORDER_AUTHORITY, useClass: InMemoryFulfillmentOrderAuthority },
    AutoAcceptanceService,
    InMemoryAcceptanceDecisionStore,
    PostgresAcceptanceDecisionStore,
    {
      provide: ACCEPTANCE_DECISION_STORE,
      inject: [InMemoryAcceptanceDecisionStore, PostgresAcceptanceDecisionStore],
      useFactory: (
        memory: InMemoryAcceptanceDecisionStore,
        postgres: PostgresAcceptanceDecisionStore,
      ) => (readFulfillmentPersistenceMode() === 'postgres' ? postgres : memory),
    },
    { provide: DISPUTE_REFUND_AUTHORITY, useClass: NoDisputeRefundAuthority },
    MerchantRoleGuard,
    CsrfGuard,
  ],
  exports: [
    FulfillmentService,
    FULFILLMENT_REPOSITORY,
    FULFILLMENT_ORDER_AUTHORITY,
    AutoAcceptanceService,
    ACCEPTANCE_DECISION_STORE,
  ],
})
export class FulfillmentModule {}
