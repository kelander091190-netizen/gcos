import { describe, expect, it } from 'vitest';
import { OpsDomainError } from '../ops.errors';
import { platformActor } from '../ops.types';
import { buildOpsHarness } from './ops-test-harness';

const OWNER = platformActor('opsusr_owner_1', 'PLATFORM_OWNER');
const ADMIN = platformActor('opsusr_admin_1', 'PLATFORM_ADMIN');
const ENABLED = { INTERNAL_OPS_MUTATIONS_ENABLED: 'true' };

function capture(fn: () => unknown): OpsDomainError {
  try {
    fn();
  } catch (error) {
    if (error instanceof OpsDomainError) return error;
    throw error;
  }
  throw new Error('expected an OpsDomainError');
}

describe('Platform admin (OWNER-only, fail-closed env gate)', () => {
  it('fails closed when INTERNAL_OPS_MUTATIONS_ENABLED is not exactly true', () => {
    const { admin } = buildOpsHarness();
    for (const env of [
      {},
      { INTERNAL_OPS_MUTATIONS_ENABLED: 'false' },
      { INTERNAL_OPS_MUTATIONS_ENABLED: 'yes' },
    ]) {
      expect(
        capture(() => admin.changeUserStatus('opsusr_admin_1', 'SUSPENDED', '测试停用', OWNER, env))
          .code,
      ).toBe('OPS_MUTATIONS_DISABLED');
      expect(
        capture(() => admin.setSetting('support.sla_hours', '24', '调整时效', OWNER, env)).code,
      ).toBe('OPS_MUTATIONS_DISABLED');
    }
  });

  it('rejects non-OWNER mutations', () => {
    const { admin } = buildOpsHarness();
    expect(
      capture(() =>
        admin.changeUserStatus('opsusr_admin_1', 'SUSPENDED', '测试停用', ADMIN, ENABLED),
      ).code,
    ).toBe('OPS_OWNER_REQUIRED');
    expect(
      capture(() => admin.setSetting('support.sla_hours', '24', '调整时效', ADMIN, ENABLED)).code,
    ).toBe('OPS_OWNER_REQUIRED');
  });

  it('protects the last active OWNER from revoke, suspend and demotion', () => {
    const { admin } = buildOpsHarness();
    // With two active owners, suspending one is allowed; the remaining one is locked.
    expect(
      admin.changeUserStatus('opsusr_owner_1', 'SUSPENDED', '轮换负责人', OWNER, ENABLED).status,
    ).toBe('SUSPENDED');
    expect(
      capture(() =>
        admin.changeUserStatus('opsusr_owner_2', 'SUSPENDED', '再次撤销', OWNER, ENABLED),
      ).code,
    ).toBe('OPS_FORBIDDEN');
    expect(
      capture(() =>
        admin.changeUserRole('opsusr_owner_2', 'PLATFORM_ADMIN', '再次降级', OWNER, ENABLED),
      ).code,
    ).toBe('OPS_FORBIDDEN');
    expect(
      admin.changeUserRole('opsusr_admin_1', 'PLATFORM_SUPPORT', '调整职责', OWNER, ENABLED).role,
    ).toBe('PLATFORM_SUPPORT');
  });

  it('rejects sensitive configuration keys and writes allowed keys', () => {
    const { admin, audit } = buildOpsHarness();
    for (const key of ['db_password', 'api-key', 'accessToken', 'CREDENTIAL_store', 'secret_key']) {
      expect(capture(() => admin.setSetting(key, 'leak-me', '写入测试', OWNER, ENABLED)).code).toBe(
        'OPS_SETTING_KEY_FORBIDDEN',
      );
    }
    expect(admin.listSettings().some((s) => s.key === 'db_password')).toBe(false);

    const saved = admin.setSetting('support.sla_hours', '24', '调整 SLA', OWNER, ENABLED);
    expect(saved.value).toBe('24');
    expect(saved.updatedBy).toBe(OWNER.id);
    expect(admin.listSettings().find((s) => s.key === 'support.sla_hours')?.value).toBe('24');

    const entry = audit.list().at(-1);
    expect(entry).toMatchObject({
      actorScope: 'PLATFORM',
      actorId: OWNER.id,
      action: 'PLATFORM_SETTING_UPDATED',
      target: 'platform-setting:support.sla_hours',
      reason: '调整 SLA',
      result: 'success',
    });
  });

  it('exposes a read-only 0026 role matrix', () => {
    const { admin } = buildOpsHarness();
    const roles = admin.listRoles();
    expect(roles.map((r) => r.name)).toEqual([
      'PLATFORM_OWNER',
      'PLATFORM_ADMIN',
      'PLATFORM_SUPPORT',
      'PLATFORM_VIEWER',
    ]);
    expect(roles.find((r) => r.name === 'PLATFORM_VIEWER')?.permissions).not.toContain(
      'platform:role:manage',
    );
    expect(admin.listUsers()).toHaveLength(5);
  });
});
