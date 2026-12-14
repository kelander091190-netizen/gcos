import { Module } from '@nestjs/common';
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

/**
 * Internal-only fulfillment module. Imported by IdentityModule so app.module.ts
 * remains unchanged. No product, payment, refund or ledger module is imported.
 */
@Module({
  controllers: [FulfillmentController],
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
  ],
  exports: [FulfillmentService, FULFILLMENT_REPOSITORY, FULFILLMENT_ORDER_AUTHORITY],
})
export class FulfillmentModule {}
