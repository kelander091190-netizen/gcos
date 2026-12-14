import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { AirwallexAdapter } from './adapters/airwallex.adapter';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import { InMemoryProviderBindingStore } from './adapters/in-memory-provider-binding.store';
import { InMemoryWebhookAuditStore } from './adapters/in-memory-webhook-audit.store';
import { PostgresWebhookAuditStore } from './adapters/postgres-webhook-audit.store';
import { PostgresProviderBindingStore } from './adapters/postgres-provider-binding.store';
import { readWebhookAuditPersistenceMode } from './webhook-audit-persistence-mode';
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
      // Phase36: 0054 append-only provider_webhook_audit is the durable
      // authority when WEBHOOK_AUDIT_PERSISTENCE_MODE=postgres. Default remains
      // memory; no automatic cutover. Invalid mode fails closed at construction
      // via readWebhookAuditPersistenceMode(). No dual write.
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool): ProviderWebhookAuditStore =>
        readWebhookAuditPersistenceMode() === 'postgres'
          ? new PostgresWebhookAuditStore(pool)
          : new InMemoryWebhookAuditStore(),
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
