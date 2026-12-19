import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BuyerModule } from '../buyer/buyer.module';
import { PlatformDatabaseModule } from '../db/platform-database.module';
import { PlatformGuard } from '../platform/platform.guard';
import {
  InMemoryDisputeRepository,
  InMemoryNotificationRepository,
  InMemoryOpsAuditRepository,
  InMemoryOutboxRepository,
  InMemoryPlatformAdminRepository,
  InMemoryTicketRepository,
  OpsMemoryStore,
} from './adapters/in-memory-ops.repository';
import { NoopNotificationSink } from './adapters/noop-notification.sink';
import { PostgresOutboxWriter } from './adapters/postgres-outbox-writer';
import { TrustAnchorOrderBinding } from './adapters/trust-anchor-order-binding';
import { FileOutboxRepository, readOutboxFilePath } from './durability/file-outbox.repository';
import { SlaAlertService } from './alerts/sla-alert.service';
import { DependencyCheckService } from './health/dependency-check.service';
import { RecoveryDrillService } from './durability/recovery-drill.service';
import { CapabilityRegistryService } from './capability/capability-registry.service';
import { RiskQueueService } from './risk/risk-rule.service';
import { OpsInternalController } from './ops-internal.controller';
import {
  MerchantAuditSearchController,
  PlatformAuditSearchController,
} from './audit-unified.controller';
import { OpsAtomicService } from './persistence/ops-atomic.service';
import { readOpsPersistenceMode } from './persistence/ops-persistence-mode';
import {
  OPS_DURABLE_REPOSITORY_BUNDLE,
  OPS_REPOSITORY_BUNDLE,
  resolveOpsRepositoryForModule,
} from './persistence/ops-repository-module';
import {
  InMemoryOpsReadStore,
  OPS_READ_STORE,
  PostgresOpsReadStore,
  resolveOpsReadStore,
} from './persistence/postgres-ops-read.store';
import { PostgresOpsStore } from './persistence/postgres-ops-store';
import { PlatformAdminService } from './ops.admin.service';
import { OpsAuditService } from './ops.audit';
import { OpsTaskService } from './ops-task.service';
import { BuyerOpsController } from './buyer-ops.controller';
import { DisputeService } from './ops.dispute.service';
import { MerchantOpsController } from './merchant-ops.controller';
import { NotificationCenterService } from './ops.notification';
import { PlatformOpsController } from './platform-ops.controller';
import { PlatformAutomationController } from './platform-automation.controller';
import { OutboxWorkerService } from './outbox-worker.service';
import { SlaService } from './sla.service';
import { SlaWorkerService } from './sla-worker.service';
import { TicketService } from './ops.ticket.service';
import { FeatureFlagController } from './feature-flag.controller';
import { FeatureFlagService } from './feature-flag/feature-flag.service';
import { InMemoryFeatureFlagRepository } from './feature-flag/feature-flag.memory-repository';
import { PostgresFeatureFlagRepository } from './feature-flag/postgres-feature-flag.repository';
import { FeatureFlagGate } from './feature-flag/feature-flag.gate';
import {
  PostgresOpsAuditRepository,
  PostgresOpsRepositoryBundle,
  PostgresPlatformAdminRepository,
  PostgresDisputeRepository,
  PostgresNotificationRepository,
  PostgresOutboxRepository,
  PostgresTicketRepository,
} from './persistence/postgres-ops-repositories';
import {
  OPS_ADMIN_REPOSITORY,
  OPS_AUDIT_REPOSITORY,
  OPS_DISPUTE_REPOSITORY,
  OPS_DISPUTE_ORDER_BINDING,
  OPS_FEATURE_FLAG_REPOSITORY,
  OPS_NOTIFICATION_REPOSITORY,
  OPS_NOTIFICATION_SINK,
  OPS_OUTBOX_REPOSITORY,
  OPS_TICKET_REPOSITORY,
} from './ops.tokens';

/**
 * Self-contained internal-ops bounded context (INTERNAL_SIMULATION / LOCAL_ONLY).
 *
 * IMPORTANT for integrators: this module is deliberately NOT wired into
 * app.module.ts by work package B. The main agent owns app.module.ts and must
 * add `OpsModule` to `imports`. Guards are reused, never modified.
 */
@Module({
  imports: [AuthModule, BuyerModule, PlatformDatabaseModule],
  controllers: [
    BuyerOpsController,
    MerchantOpsController,
    PlatformOpsController,
    PlatformAutomationController,
    OpsInternalController,
    PlatformAuditSearchController,
    MerchantAuditSearchController,
    FeatureFlagController,
  ],
  providers: [
    OpsMemoryStore,
    InMemoryDisputeRepository,
    InMemoryTicketRepository,
    InMemoryNotificationRepository,
    InMemoryOutboxRepository,
    InMemoryPlatformAdminRepository,
    InMemoryOpsAuditRepository,
    { provide: OPS_DISPUTE_REPOSITORY, useExisting: InMemoryDisputeRepository },
    { provide: OPS_DISPUTE_ORDER_BINDING, useClass: TrustAnchorOrderBinding },
    { provide: OPS_TICKET_REPOSITORY, useExisting: InMemoryTicketRepository },
    { provide: OPS_NOTIFICATION_REPOSITORY, useExisting: InMemoryNotificationRepository },
    // NOT-002: the in-process outbox is file-backed so PENDING/SENT/DEAD_LETTER
    // survive restarts. The sink remains NOOP; no external delivery is implied.
    // postgres mode keeps the memory token because the PG writer/worker own
    // that path (async lifecycle via SECURITY DEFINER functions).
    { provide: FileOutboxRepository, useFactory: () => new FileOutboxRepository(readOutboxFilePath()) },
    {
      provide: OPS_OUTBOX_REPOSITORY,
      inject: [InMemoryOutboxRepository, FileOutboxRepository],
      useFactory: (memory: InMemoryOutboxRepository, durable: FileOutboxRepository) =>
        readOpsPersistenceMode() === 'postgres' ? memory : durable,
    },
    { provide: OPS_ADMIN_REPOSITORY, useExisting: InMemoryPlatformAdminRepository },
    { provide: OPS_AUDIT_REPOSITORY, useExisting: InMemoryOpsAuditRepository },
    { provide: OPS_NOTIFICATION_SINK, useClass: NoopNotificationSink },
    InMemoryOpsReadStore,
    PostgresOpsReadStore,
    {
      provide: OPS_READ_STORE,
      inject: [InMemoryOpsReadStore, PostgresOpsReadStore],
      useFactory: (memory: InMemoryOpsReadStore, postgres: PostgresOpsReadStore) =>
        resolveOpsReadStore(readOpsPersistenceMode(), memory, postgres),
    },
    OpsAuditService,
    OutboxWorkerService,
    SlaService,
    SlaWorkerService,
    OpsTaskService,
    SlaAlertService,
    DependencyCheckService,
    RecoveryDrillService,
    CapabilityRegistryService,
    RiskQueueService,
    PostgresOutboxWriter,
    PostgresOpsStore,
    OpsAtomicService,
    NotificationCenterService,
    DisputeService,
    TicketService,
    PlatformAdminService,
    PlatformGuard,
    // Six durable PG adapters + bundle. Binding the bundle via the resolver
    // makes `postgres` mode fail closed at bootstrap if any one is missing.
    PostgresDisputeRepository,
    PostgresTicketRepository,
    PostgresNotificationRepository,
    PostgresOutboxRepository,
    PostgresPlatformAdminRepository,
    PostgresOpsAuditRepository,
    PostgresOpsRepositoryBundle,
    {
      provide: OPS_DURABLE_REPOSITORY_BUNDLE,
      useExisting: PostgresOpsRepositoryBundle,
    },
    {
      provide: OPS_REPOSITORY_BUNDLE,
      inject: [
        InMemoryDisputeRepository,
        InMemoryTicketRepository,
        InMemoryNotificationRepository,
        InMemoryOutboxRepository,
        InMemoryPlatformAdminRepository,
        InMemoryOpsAuditRepository,
        PostgresOpsRepositoryBundle,
      ],
      useFactory: (
        disputes: InMemoryDisputeRepository,
        tickets: InMemoryTicketRepository,
        notifications: InMemoryNotificationRepository,
        outbox: InMemoryOutboxRepository,
        admin: InMemoryPlatformAdminRepository,
        audit: InMemoryOpsAuditRepository,
        durable: PostgresOpsRepositoryBundle,
      ) =>
        resolveOpsRepositoryForModule(
          { disputes, tickets, notifications, outbox, admin, audit },
          durable,
        ),
    },
    FeatureFlagService,
    FeatureFlagGate,
    PostgresFeatureFlagRepository,
    // OPS_FEATURE_FLAG_REPOSITORY defaults to memory (tests/dev); `postgres`
    // mode binds only the verified durable adapter, otherwise fail closed.
    {
      provide: OPS_FEATURE_FLAG_REPOSITORY,
      inject: [PostgresFeatureFlagRepository],
      useFactory: (durable: PostgresFeatureFlagRepository) => {
        const mode = readOpsPersistenceMode();
        if (mode === 'postgres') {
          if (!durable.isDurable()) throw new Error('FLAG_PERSISTENCE_UNAVAILABLE');
          return durable;
        }
        return new InMemoryFeatureFlagRepository();
      },
    },
  ],
  exports: [
    DisputeService,
    TicketService,
    NotificationCenterService,
    PlatformAdminService,
    FeatureFlagService,
    FeatureFlagGate,
    OpsAuditService,
    FileOutboxRepository,
    OutboxWorkerService,
    SlaService,
    SlaWorkerService,
    SlaAlertService,
    DependencyCheckService,
    RecoveryDrillService,
    CapabilityRegistryService,
    RiskQueueService,
    OpsTaskService,
    OpsAtomicService,
    OPS_READ_STORE,
    OPS_REPOSITORY_BUNDLE,
    OPS_DURABLE_REPOSITORY_BUNDLE,
  ],
})
export class OpsModule {}
