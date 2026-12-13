import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import { InMemoryProviderBindingStore } from './adapters/in-memory-provider-binding.store';
import { InMemoryWebhookAuditStore } from './adapters/in-memory-webhook-audit.store';
import { PostgresProviderBindingStore } from './adapters/postgres-provider-binding.store';
import { MerchantProviderAccountController } from './merchant-provider-account.controller';
import { MerchantProviderAccountService } from './merchant-provider-account.service';
import {
  PROVIDER_BINDING_STORE,
  PROVIDER_WEBHOOK_AUDIT_STORE,
  type ProviderBindingStore,
  type ProviderWebhookAuditStore,
} from './provider-binding.store';
import { ProviderRegistry } from './provider-registry';
import { ProviderWebhookController } from './provider-webhook.controller';
import { ProviderWebhookService } from './provider-webhook.service';

/**
 * Default mode remains memory. Postgres mode is opt-in and requires an explicit
 * authorization; no automatic cutover is performed by this module.
 */
@Module({
  controllers: [MerchantProviderAccountController, ProviderWebhookController],
  providers: [
    AirwallexAdapter,
    MockSandboxAdapter,
    ProviderRegistry,
    MerchantProviderAccountService,
    ProviderWebhookService,
    {
      provide: PROVIDER_WEBHOOK_AUDIT_STORE,
      // Default memory audit store, matching the binding-store opt-in pattern.
      // A postgres audit implementation requires a 0052+ migration and is a
      // registered requirement (see reports/B_PROVIDER.md); never auto-cutover.
      useFactory: (): ProviderWebhookAuditStore => new InMemoryWebhookAuditStore(),
    },
    {
      provide: PROVIDER_BINDING_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool): ProviderBindingStore =>
        process.env.PROVIDER_ACCOUNT_PERSISTENCE_MODE === 'postgres'
          ? new PostgresProviderBindingStore(pool)
          : new InMemoryProviderBindingStore(),
    },
  ],
  exports: [MerchantProviderAccountService, ProviderWebhookService, ProviderRegistry],
})
export class ProvidersModule {}
