import { Inject, Injectable } from '@nestjs/common';
import { OpsAuditService } from './ops.audit';
import {
  FORBIDDEN_SETTING_KEY,
  internalOpsMutationsEnabled,
  PLATFORM_ROLES,
  PLATFORM_ROLE_PERMISSIONS,
  type PlatformRole,
} from './ops.constants';
import { OpsDomainError, opsNotFound } from './ops.errors';
import { opsNow } from './ops.ids';
import type { PlatformAdminRepositoryPort } from './ops.ports';
import { OPS_ADMIN_REPOSITORY } from './ops.tokens';
import type { OpsActor, PlatformUser, SystemSetting } from './ops.types';

/**
 * Platform user / role / settings administration. OWNER-only writes, fail-closed
 * env gate, last-active-OWNER protection, and forbidden setting-key rejection.
 */
@Injectable()
export class PlatformAdminService {
  constructor(
    @Inject(OPS_ADMIN_REPOSITORY) private readonly repo: PlatformAdminRepositoryPort,
    private readonly audit: OpsAuditService,
  ) {}

  listUsers(): PlatformUser[] {
    return this.repo.listUsers();
  }

  listRoles(): Array<{
    name: PlatformRole;
    label: string;
    canManage: boolean;
    permissions: readonly string[];
  }> {
    return PLATFORM_ROLES.map((role) => ({
      ...role,
      permissions: PLATFORM_ROLE_PERMISSIONS[role.name],
    }));
  }

  listSettings(): SystemSetting[] {
    return this.repo.listSettings();
  }

  private assertMutationsEnabled(env: NodeJS.ProcessEnv): void {
    if (!internalOpsMutationsEnabled(env)) {
      throw new OpsDomainError(
        'OPS_MUTATIONS_DISABLED',
        'INTERNAL_OPS_MUTATIONS_ENABLED 未显式设为 true，平台变更已拒绝',
      );
    }
  }

  private assertOwner(actor: OpsActor): void {
    if (actor.scope !== 'PLATFORM' || actor.role !== 'PLATFORM_OWNER') {
      throw new OpsDomainError('OPS_OWNER_REQUIRED', '仅平台 OWNER 可执行该变更');
    }
  }

  private userOrThrow(id: string): PlatformUser {
    const user = this.repo.findUser(id);
    if (!user) throw opsNotFound('平台用户');
    return user;
  }

  private assertNotLastOwner(
    target: PlatformUser,
    nextRole: PlatformRole,
    nextStatus: PlatformUser['status'],
  ): void {
    const losingOwner =
      target.role === 'PLATFORM_OWNER' &&
      (nextRole !== 'PLATFORM_OWNER' || nextStatus !== 'ACTIVE');
    if (!losingOwner) return;
    const activeOwners = this.repo
      .listUsers()
      .filter((u) => u.role === 'PLATFORM_OWNER' && u.status === 'ACTIVE');
    if (activeOwners.length <= 1 && activeOwners.some((u) => u.id === target.id)) {
      throw new OpsDomainError('OPS_FORBIDDEN', '最后一个活跃 OWNER 不可撤销、停用或降级');
    }
  }

  changeUserStatus(
    id: string,
    status: PlatformUser['status'],
    reason: string,
    actor: OpsActor,
    env: NodeJS.ProcessEnv = process.env,
    requestId?: string,
  ): PlatformUser {
    this.assertMutationsEnabled(env);
    this.assertOwner(actor);
    const current = this.userOrThrow(id);
    this.assertNotLastOwner(current, current.role, status);
    const updated = this.repo.updateUser({ ...current, status });
    this.audit.record({
      actor,
      action: 'PLATFORM_USER_STATUS_CHANGED',
      target: `platform-user:${id}`,
      reason,
      requestId,
    });
    return updated;
  }

  changeUserRole(
    id: string,
    role: PlatformRole,
    reason: string,
    actor: OpsActor,
    env: NodeJS.ProcessEnv = process.env,
    requestId?: string,
  ): PlatformUser {
    this.assertMutationsEnabled(env);
    this.assertOwner(actor);
    const current = this.userOrThrow(id);
    this.assertNotLastOwner(current, role, current.status);
    const updated = this.repo.updateUser({ ...current, role });
    this.audit.record({
      actor,
      action: 'PLATFORM_USER_ROLE_CHANGED',
      target: `platform-user:${id}`,
      reason,
      requestId,
    });
    return updated;
  }

  setSetting(
    key: string,
    value: string,
    reason: string,
    actor: OpsActor,
    env: NodeJS.ProcessEnv = process.env,
    requestId?: string,
  ): SystemSetting {
    this.assertMutationsEnabled(env);
    this.assertOwner(actor);
    if (FORBIDDEN_SETTING_KEY.test(key)) {
      throw new OpsDomainError(
        'OPS_SETTING_KEY_FORBIDDEN',
        '该配置键属于敏感凭据，禁止通过接口写入',
      );
    }
    const updated = this.repo.saveSetting({ key, value, updatedAt: opsNow(), updatedBy: actor.id });
    this.audit.record({
      actor,
      action: 'PLATFORM_SETTING_UPDATED',
      target: `platform-setting:${key}`,
      reason,
      requestId,
    });
    return updated;
  }
}
