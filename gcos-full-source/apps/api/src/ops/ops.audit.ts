import { Inject, Injectable } from '@nestjs/common';
import { opsId, opsNow } from './ops.ids';
import type { OpsAuditRepositoryPort } from './ops.ports';
import { OPS_AUDIT_REPOSITORY } from './ops.tokens';
import type { OpsAuditEntry, OpsAuditInput } from './ops.types';

/** Unified append-only audit log for every internal-ops write operation. */
@Injectable()
export class OpsAuditService {
  constructor(@Inject(OPS_AUDIT_REPOSITORY) private readonly repo: OpsAuditRepositoryPort) {}

  record(input: OpsAuditInput): OpsAuditEntry {
    return this.repo.append({
      id: opsId('opsaudit'),
      actorScope: input.actor.scope,
      actorId: input.actor.id,
      actorRole: input.actor.role ?? null,
      action: input.action,
      target: input.target,
      reason: input.reason ?? null,
      result: input.result ?? 'success',
      requestId: input.requestId ?? null,
      createdAt: opsNow(),
    });
  }

  list(): OpsAuditEntry[] {
    return this.repo.list();
  }
}
