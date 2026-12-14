import { Injectable } from '@nestjs/common';
import { AccountLifecycleService, type AccountLifecycleView } from './account-lifecycle';
import { PostgresAccountLifecycleStore } from './postgres-account-lifecycle.store';
import {
  readLifecyclePersistenceMode,
  type LifecyclePersistenceMode,
} from './lifecycle-persistence-mode';

/**
 * Phase 7 Workstream B facade. Routes account-lifecycle operations by mode:
 *  - memory   : legacy in-memory service (Phase 6 behaviour, default).
 *  - postgres : 0032 persistent store as sole authority; fail-closed.
 *
 * Both branches share the same transition matrix, role checks, legal-hold
 * gating and `permanentDeleteAllowed=false` guarantee.
 */
@Injectable()
export class AccountLifecycleFacade {
  private readonly mode: LifecyclePersistenceMode;

  constructor(
    private readonly memory: AccountLifecycleService,
    private readonly postgres: PostgresAccountLifecycleStore,
  ) {
    this.mode = readLifecyclePersistenceMode();
  }

  getMode(): LifecyclePersistenceMode {
    return this.mode;
  }

  isPostgres(): boolean {
    return this.mode === 'postgres';
  }

  getCurrent(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.getCurrent(tenantId, userId, role, requestId)
      : Promise.resolve(this.memory.getCurrent(tenantId, userId, role, requestId));
  }

  requestExport(
    tenantId: string,
    userId: string,
    role: string,
    reason: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.requestExport(tenantId, userId, role, reason, requestId)
      : Promise.resolve(this.memory.requestExport(tenantId, userId, role, reason, requestId));
  }

  requestClosure(
    tenantId: string,
    userId: string,
    role: string,
    mfaCode: string | undefined,
    reason: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.requestClosure(tenantId, userId, role, mfaCode, reason, requestId)
      : this.memory.requestClosure(tenantId, userId, role, mfaCode, reason, requestId);
  }

  verifyClosure(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.verifyClosure(tenantId, userId, role, requestId)
      : Promise.resolve(this.memory.verifyClosure(tenantId, userId, role, requestId));
  }

  enterGrace(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.enterGrace(tenantId, userId, role, requestId)
      : Promise.resolve(this.memory.enterGrace(tenantId, userId, role, requestId));
  }

  closeUnretained(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.closeUnretained(tenantId, userId, role, requestId)
      : Promise.resolve(this.memory.closeUnretained(tenantId, userId, role, requestId));
  }

  applyLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    retentionBasis: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.applyLegalHold(tenantId, userId, actorId, retentionBasis, requestId)
      : Promise.resolve(
          this.memory.applyLegalHold(tenantId, userId, actorId, retentionBasis, requestId),
        );
  }

  releaseLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    code: string | undefined,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.mode === 'postgres'
      ? this.postgres.releaseLegalHold(tenantId, userId, actorId, code, requestId)
      : this.memory.releaseLegalHold(tenantId, userId, actorId, code, requestId);
  }

  async assertTenantOwnership(tenantId: string, userId: string, requestId: string): Promise<void> {
    return this.mode === 'postgres'
      ? this.postgres.assertTenantOwnership(tenantId, userId, requestId)
      : this.memory.assertTenantOwnership(tenantId, userId, requestId);
  }

  /** Postgres-only: dry-run cleanup candidates. Memory mode returns empty. */
  async dryRunCleanup(requestId: string) {
    if (this.mode !== 'postgres') {
      return {
        candidates: [] as Array<{ tenantId: string; userId: string; state: 'PURGED_ELIGIBLE' }>,
        permanentDeleteAllowed: false as const,
      };
    }
    return this.postgres.dryRunCleanup(requestId);
  }
}
