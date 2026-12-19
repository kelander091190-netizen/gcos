import { Module } from '@nestjs/common';
import { MfaPolicyModule } from '../auth/mfa-policy.module';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { PlatformModule } from '../platform/platform.module';
import { PlatformGuard } from '../platform/platform.guard';
import {
  IDENTITY_REPOSITORY,
  IDENTITY_STORAGE,
  InMemoryIdentityRepository,
  MockIdentityStorage,
} from './identity.repository';
import { IDENTITY_PERSISTENCE } from './identity-persistence.port';
import { PostgresIdentityRepository } from './postgres-identity.repository';
import { EncryptedIdentityDocumentStore } from './identity-document-store';
import { IDENTITY_PROVIDER, MockIdentityProvider } from './identity-provider.mock';
import { MERCHANT_ENTITY_BINDING, InMemoryMerchantEntityBinding } from './merchant-entity-binding';
import { readMerchantEntityBindingPersistenceMode } from './merchant-entity-binding-persistence-mode';
import { PostgresMerchantEntityBinding } from './postgres-merchant-entity-binding';
import { IDENTITY_PLATFORM_STEP_UP, PlatformServiceStepUpAdapter } from './identity-step-up';
import { IdentityService } from './identity.service';
import { AccountLifecycleService } from './account-lifecycle';
import { AccountLifecycleFacade } from './account-lifecycle.facade';
import { AccountDataExportService } from './account-data-export.service';
import { PostgresAccountLifecycleStore } from './postgres-account-lifecycle.store';
import {
  MerchantAccountLifecycleController,
  PlatformAccountLifecycleController,
} from './account-lifecycle.controller';
import { MerchantIdentityController } from './merchant-identity.controller';
import { MerchantKybController } from './merchant-kyb.controller';
import { PlatformIdentityController } from './platform-identity.controller';
import {
  MerchantIdentityLifecycleController,
  PlatformIdentityLifecycleController,
} from './identity-lifecycle.controller';
import { FulfillmentModule } from '../fulfillment/fulfillment.module';

/**
 * Identity module with durable PostgreSQL defaults. Fulfillment is wired here
 * so app.module.ts stays byte-identical. No real Provider, payment or KYC/KYB
 * integration is introduced: the only Provider boundary is an explicit mock.
 * Schema comes from the unexecuted, unregistered 0028 migration.
 */
@Module({
  imports: [MfaPolicyModule, PlatformModule, FulfillmentModule],
  controllers: [
    MerchantKybController,
    MerchantIdentityController,
    PlatformIdentityController,
    MerchantIdentityLifecycleController,
    PlatformIdentityLifecycleController,
    MerchantAccountLifecycleController,
    PlatformAccountLifecycleController,
  ],
  providers: [
    IdentityService,
    AccountLifecycleService,
    PostgresAccountLifecycleStore,
    AccountLifecycleFacade,
    AccountDataExportService,
    PlatformGuard,
    MerchantRoleGuard,
    { provide: IDENTITY_REPOSITORY, useClass: PostgresIdentityRepository },
    { provide: IDENTITY_STORAGE, useClass: EncryptedIdentityDocumentStore },
    { provide: IDENTITY_PERSISTENCE, useExisting: IDENTITY_REPOSITORY },
    { provide: IDENTITY_PROVIDER, useClass: MockIdentityProvider },
    InMemoryMerchantEntityBinding,
    PostgresMerchantEntityBinding,
    {
      provide: MERCHANT_ENTITY_BINDING,
      inject: [InMemoryMerchantEntityBinding, PostgresMerchantEntityBinding],
      useFactory: (
        memory: InMemoryMerchantEntityBinding,
        postgres: PostgresMerchantEntityBinding,
      ) => (readMerchantEntityBindingPersistenceMode() === 'postgres' ? postgres : memory),
    },
    { provide: IDENTITY_PLATFORM_STEP_UP, useClass: PlatformServiceStepUpAdapter },
  ],
  exports: [
    IdentityService,
    AccountLifecycleService,
    AccountLifecycleFacade,
    AccountDataExportService,
    IDENTITY_REPOSITORY,
    IDENTITY_STORAGE,
    IDENTITY_PERSISTENCE,
    IDENTITY_PROVIDER,
    MERCHANT_ENTITY_BINDING,
  ],
})
export class IdentityModule {}

/** Kept available for isolated tests; not bound as production providers. */
export {
  InMemoryIdentityRepository,
  MockIdentityStorage,
  PostgresIdentityRepository,
  EncryptedIdentityDocumentStore,
  MockIdentityProvider,
  IDENTITY_PROVIDER,
};
