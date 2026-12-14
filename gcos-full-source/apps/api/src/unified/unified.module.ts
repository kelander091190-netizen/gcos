import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { PlatformGuard } from '../platform/platform.guard';
import { InMemoryUsageRepository } from './usage-metering';
import { readUnifiedPersistenceMode } from './unified-persistence-mode';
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
import { IncidentService } from './incident.service';
import { SubscriptionController } from './subscription.controller';
import { UsageController } from './usage.controller';
import { IncidentController } from './incident.controller';
import { TenantLifecycleController } from './tenant-lifecycle.controller';
import { FeeSimulationController } from './fee-simulation.controller';
import { OrderAcceptanceController } from './order-acceptance.controller';
import { NotificationPreferencesController, InMemoryNotificationPreferenceStore } from './notification-preferences.controller';

/**
 * Second unified remaining implementation — subscription / usage / incident.
 *
 * Persistence selection is a single fail-closed env switch
 * (SUBSCRIPTION_PERSISTENCE_MODE=memory|postgres). The two adapters are never
 * wired together: there is no dual write and no silent fallback. `memory` is the
 * default so an unconfigured environment cannot accidentally depend on 0044.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    SubscriptionController,
    UsageController,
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
    IncidentService,
    PlatformGuard,
    MerchantRoleGuard,
    CsrfGuard,
  ],
  exports: [SubscriptionService, UsageService, IncidentService],
})
export class UnifiedModule {}
