import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Reflector } from '@nestjs/core';
import { newUlid } from '@gcos/shared';
import { describe, expect, it } from 'vitest';
import { HIGH_RISK_STEP_UP } from '../../auth/mfa-enforcement.interceptor';
import { HIGH_RISK_OPERATION_POLICIES } from '../../auth/high-risk-operation.registry';
import { PLATFORM_PERMISSION } from '../../platform/platform.guard';
import { InMemoryFeatureFlagRepository } from '../feature-flag/feature-flag.memory-repository';
import {
  FeatureFlagService,
  type FeatureFlagActor,
} from '../feature-flag/feature-flag.service';
import { FeatureFlagController } from '../feature-flag.controller';

const ENV: NodeJS.ProcessEnv = { INTERNAL_OPS_MUTATIONS_ENABLED: 'true' };
const MAKER: FeatureFlagActor = {
  scope: 'PLATFORM',
  id: newUlid(),
  role: 'PLATFORM_OWNER',
  permissions: ['platform:role:manage'],
};
const CHECKER: FeatureFlagActor = {
  scope: 'PLATFORM',
  id: newUlid(),
  role: 'PLATFORM_OWNER',
  permissions: ['platform:role:manage'],
};
const TENANT = newUlid();

function newService(): { service: FeatureFlagService; repo: InMemoryFeatureFlagRepository } {
  const repo = new InMemoryFeatureFlagRepository();
  return { service: new FeatureFlagService(repo), repo };
}

async function createFlag(service: FeatureFlagService, key: string, scopes: Array<Record<string, unknown>> = []) {
  return service.create(
    {
      key,
      description: 'Phase31 ADM-006 test flag',
      module: 'OPS',
      kind: 'BOOLEAN',
      defaultEnabled: false,
      scopes: scopes as never,
      reason: 'automated test setup',
    },
    MAKER,
    ENV,
  );
}

describe('ADM-006 feature flag domain', () => {
  it('fails closed when no durable repository is bound', async () => {
    const service = new FeatureFlagService();
    await expect(service.list()).rejects.toMatchObject({
      code: 'FLAG_PERSISTENCE_UNAVAILABLE',
    });
    await expect(
      createFlag(service, 'ops.no-repo'),
    ).rejects.toMatchObject({ code: 'FLAG_PERSISTENCE_UNAVAILABLE' });
  });

  it('creates flags default-off and writes event + audit atomically', async () => {
    const { service, repo } = newService();
    const flag = await createFlag(service, 'ops.default.off');
    expect(flag.state).toBe('DRAFT');
    expect(flag.version).toBe(1);
    expect(flag.defaultEnabled).toBe(false);

    await expect(
      service.create(
        {
          key: 'ops.default.on',
          description: 'must fail',
          module: 'OPS',
          kind: 'BOOLEAN',
          defaultEnabled: true,
          scopes: [],
          reason: 'invalid default',
        },
        MAKER,
        ENV,
      ),
    ).rejects.toMatchObject({ code: 'FLAG_INVALID_INPUT' });

    expect((await repo.listEvents('ops.default.off')).map((event) => event.event)).toEqual([
      'CREATE',
    ]);
    expect(repo.listAudit()).toHaveLength(1);
    expect(repo.listAudit()[0].target).toBe('feature-flag:ops.default.off');
  });

  it('enforces maker-checker, approval and optimistic locking', async () => {
    const { service } = newService();
    await createFlag(service, 'ops.maker.checker');

    await expect(
      service.mutate(
        { key: 'ops.maker.checker', action: 'ENABLE', expectedVersion: 1, reason: 'bypass approval' },
        MAKER,
        ENV,
      ),
    ).rejects.toMatchObject({ code: 'FLAG_STATE_CONFLICT' });

    const pending = await service.mutate(
      { key: 'ops.maker.checker', action: 'SUBMIT', expectedVersion: 1, reason: 'submit change' },
      MAKER,
      ENV,
    );
    await expect(
      service.mutate(
        {
          key: 'ops.maker.checker',
          action: 'APPROVE',
          expectedVersion: pending.version,
          reason: 'self approval',
        },
        MAKER,
        ENV,
      ),
    ).rejects.toMatchObject({ code: 'FLAG_SELF_APPROVAL_FORBIDDEN' });

    const approved = await service.mutate(
      {
        key: 'ops.maker.checker',
        action: 'APPROVE',
        expectedVersion: pending.version,
        reason: 'independent approval',
      },
      CHECKER,
      ENV,
    );
    await expect(
      service.mutate(
        {
          key: 'ops.maker.checker',
          action: 'ENABLE',
          expectedVersion: pending.version,
          reason: 'stale version',
        },
        CHECKER,
        ENV,
      ),
    ).rejects.toMatchObject({ code: 'FLAG_VERSION_CONFLICT' });

    const enabled = await service.mutate(
      {
        key: 'ops.maker.checker',
        action: 'ENABLE',
        expectedVersion: approved.version,
        reason: 'enable after approval',
      },
      CHECKER,
      ENV,
    );
    expect(enabled.state).toBe('ENABLED');
    expect(enabled.approvedBy).toBe(CHECKER.id);
  });

  it('evaluates five-dimension scopes and reports version', async () => {
    const { service } = newService();
    await createFlag(service, 'ops.scope.eval', [
      { environment: 'production', enabled: false },
      { environment: 'production', tenantId: TENANT, enabled: true },
    ]);
    const pending = await service.mutate(
      { key: 'ops.scope.eval', action: 'SUBMIT', expectedVersion: 1, reason: 'submit eval flag' },
      MAKER,
      ENV,
    );
    const approved = await service.mutate(
      {
        key: 'ops.scope.eval',
        action: 'APPROVE',
        expectedVersion: pending.version,
        reason: 'approve eval flag',
      },
      CHECKER,
      ENV,
    );
    const enabled = await service.mutate(
      {
        key: 'ops.scope.eval',
        action: 'ENABLE',
        expectedVersion: approved.version,
        reason: 'enable eval flag',
      },
      CHECKER,
      ENV,
    );

    const scoped = await service.evaluate('ops.scope.eval', {
      environment: 'production',
      tenantId: TENANT,
    });
    expect(scoped.enabled).toBe(true);
    expect(scoped.version).toBe(enabled.version);
    expect(scoped.matchedScope?.tenantId).toBe(TENANT);

    const global = await service.evaluate('ops.scope.eval', { environment: 'production' });
    expect(global.enabled).toBe(false);
  });

  it('binds create/mutate HTTP handlers to platform permission and step-up', () => {
    const reflector = new Reflector();
    for (const method of [FeatureFlagController.prototype.create, FeatureFlagController.prototype.mutate]) {
      expect(reflector.get(PLATFORM_PERMISSION, method)).toBe('platform:role:manage');
      expect(reflector.get(HIGH_RISK_STEP_UP, method)).toBe('feature_flag_change');
    }
    for (const method of [
      FeatureFlagController.prototype.list,
      FeatureFlagController.prototype.events,
      FeatureFlagController.prototype.evaluate,
    ]) {
      expect(reflector.get(HIGH_RISK_STEP_UP, method)).toBeUndefined();
    }

    const policy = HIGH_RISK_OPERATION_POLICIES.find((p) => p.operation === 'feature_flag_change');
    expect(policy?.bindings.map((binding) => binding.method).sort()).toEqual(['create', 'mutate']);
    const source = readFileSync(
      resolve(process.cwd(), 'src/ops/feature-flag.controller.ts'),
      'utf8',
    );
    expect(source).toContain("@RequireHighRiskStepUp('feature_flag_change')");
  });
});
