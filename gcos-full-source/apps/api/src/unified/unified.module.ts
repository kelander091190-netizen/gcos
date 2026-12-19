import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { PlatformGuard } from '../platform/platform.guard';
import { InMemoryUsageRepository } from './usage-metering';
import { QuotaReservationLedger } from './authoritative-quota';
import { readUnifiedPersistenceMode } from './unified-persistence-mode';

/**
 * The only persistence switch remains SUBSCRIPTION_PERSISTENCE_MODE.
 * readUnifiedPersistenceMode() validates memory|postgres and fails closed.
 */
import {
  InMemorySubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
  type SubscriptionRepositoryPort,
} from './subscription.repository';
import {
  INCIDENT_REPOSITORY,
  InMemoryIncidentRepository,
  type IncidentRepositoryPort,
} from './incident.repository';
import {
  PostgresIncidentRepository,
  PostgresSubscriptionRepository,
  PostgresUsageRepository,
} from './postgres-unified.repository';
import { USAGE_REPOSITORY, type UsageStorePort } from './usage.repository';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { QuotaEnforcementService } from './quota-enforcement.service';
import { IncidentService } from './incident.service';
import { SubscriptionController } from './subscription.controller';
import { UsageController } from './usage.controller';
import { InternalSaasController } from './internal-saas.controller';
import { IncidentController } from './incident.controller';
import { TenantLifecycleController } from './tenant-lifecycle.controller';
import { FeeSimulationController } from './fee-simulation.controller';
import { OrderAcceptanceController } from './order-acceptance.controller';
import {
  NotificationPreferencesController,
  InMemoryNotificationPreferenceStore,
} from './notification-preferences.controller';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { QuotaExpiryWorkerService } from './quota-expiry.worker';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import { BusinessMeteringBridge } from './business-metering.bridge';
import { MeteredBusinessExecutor } from './metered-business-executor';

/**
 * Second unified module — now with server-authoritative plan catalogue,
 * trusted renewal/metering facts and quota enforcement. Persistence selection
 * stays fail-closed: memory|postgres, never dual-write, never silent fallback.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    SubscriptionController,
    UsageController,
    InternalSaasController,
    IncidentController,
    TenantLifecycleController,
    FeeSimulationController,
    OrderAcceptanceController,
    NotificationPreferencesController,
  ],
  providers: [
    InMemoryNotificationPreferenceStore,
    InMemorySubscriptionRepository,
    PostgresSubscriptionRepository,
    {
      provide: SUBSCRIPTION_REPOSITORY,
      inject: [InMemorySubscriptionRepository, PostgresSubscriptionRepository],
      useFactory: (
        memory: InMemorySubscriptionRepository,
        postgres: PostgresSubscriptionRepository,
      ): SubscriptionRepositoryPort =>
        readUnifiedPersistenceMode() === 'postgres' ? postgres : memory,
    },
    {
      provide: USAGE_REPOSITORY,
      inject: [PostgresUsageRepository],
      useFactory: (postgres: PostgresUsageRepository): UsageStorePort =>
        readUnifiedPersistenceMode() === 'postgres' ? postgres : new InMemoryUsageRepository(),
    },
    PostgresUsageRepository,
    QuotaReservationLedger,
    InMemoryIncidentRepository,
    PostgresIncidentRepository,
    {
      provide: INCIDENT_REPOSITORY,
      inject: [InMemoryIncidentRepository, PostgresIncidentRepository],
      useFactory: (
        memory: InMemoryIncidentRepository,
        postgres: PostgresIncidentRepository,
      ): IncidentRepositoryPort =>
        readUnifiedPersistenceMode() === 'postgres' ? postgres : memory,
    },
    SubscriptionService,
    UsageService,
    QuotaEnforcementService,
    IncidentService,
    DatabaseQuotaRepository,
    QuotaExpiryWorkerService,
    DbQuotaEnforcementService,
    BusinessMeteringBridge,
    MeteredBusinessExecutor,
    PlatformGuard,
    MerchantRoleGuard,
    CsrfGuard,
  ],
  exports: [
    SubscriptionService,
    UsageService,
    QuotaEnforcementService,
    IncidentService,
    DatabaseQuotaRepository,
    QuotaExpiryWorkerService,
    DbQuotaEnforcementService,
    BusinessMeteringBridge,
    MeteredBusinessExecutor,
  ],
})
export class UnifiedModule {}
