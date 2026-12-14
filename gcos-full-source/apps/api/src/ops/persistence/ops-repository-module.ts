import {
  InMemoryDisputeRepository,
  InMemoryNotificationRepository,
  InMemoryOpsAuditRepository,
  InMemoryOutboxRepository,
  InMemoryPlatformAdminRepository,
  InMemoryTicketRepository,
} from '../adapters/in-memory-ops.repository';
import { readOpsPersistenceMode } from './ops-persistence-mode';
import {
  resolveOpsRepository,
  type OpsRepositoryBundle,
} from './ops-repository-resolver';
import type { PostgresOpsRepositoryBundle } from './postgres-ops-repositories';

/** DI tokens for the resolved repository authority and the durable bundle. */
export const OPS_REPOSITORY_BUNDLE = 'OPS_REPOSITORY_BUNDLE';
export const OPS_DURABLE_REPOSITORY_BUNDLE = 'OPS_DURABLE_REPOSITORY_BUNDLE';

export interface MemoryRepositories {
  disputes: InMemoryDisputeRepository;
  tickets: InMemoryTicketRepository;
  notifications: InMemoryNotificationRepository;
  outbox: InMemoryOutboxRepository;
  admin: InMemoryPlatformAdminRepository;
  audit: InMemoryOpsAuditRepository;
}

export function memoryBundleFrom(m: MemoryRepositories): OpsRepositoryBundle {
  return {
    disputes: m.disputes,
    tickets: m.tickets,
    notifications: m.notifications,
    outbox: m.outbox,
    admin: m.admin,
    audit: m.audit,
  };
}

/**
 * Module factory. The durable bundle is null unless the fully initialized
 * Postgres bundle provider exists; in postgres mode resolveOpsRepository()
 * throws OPS_REPOSITORY_INCOMPLETE rather than mixing authorities.
 */
export function resolveOpsRepositoryForModule(
  memory: MemoryRepositories,
  durable: PostgresOpsRepositoryBundle | null,
): OpsRepositoryBundle {
  return resolveOpsRepository(
    readOpsPersistenceMode(),
    memoryBundleFrom(memory),
    durable ? durable.asBundle() : null,
  );
}
