import { describe, expect, it } from 'vitest';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { firstValueFrom, of } from 'rxjs';
import {
  HIGH_RISK_STEP_UP,
  MfaEnforcementInterceptor,
  RequireHighRiskStepUp,
} from './mfa-enforcement.interceptor';
import {
  HIGH_RISK_OPERATION_POLICIES,
  assertedHighRiskOperationCount,
} from './high-risk-operation.registry';
import { StepUpService, type StepUpContext } from './step-up.service';

class FakeSecurity {
  valid = new Set(['123456']);
  async verifyMfaFactor(_userId: string, code: string): Promise<boolean> {
    return this.valid.has(code);
  }
  async auditStepUpEvent(_event: unknown): Promise<void> {
    return undefined;
  }
}

const BODY = { decision: 'APPROVE', amount: 100 };

const MERCHANT: StepUpContext = {
  scope: 'MERCHANT',
  userId: '01J0000000000000000000001',
  role: 'MERCHANT_OWNER',
  sessionKey: 'session-a',
  tenantId: '01J0000000000000000000002',
};

function makeService(now: () => number = () => 1_000_000) {
  return new StepUpService(new FakeSecurity() as never, 60_000, now);
}

describe('Phase18 P18-A Step-up tickets', () => {
  it('issues a ticket only after real MFA verification and consumes it once', async () => {
    const svc = makeService();
    await expect(
      svc.challenge(MERCHANT, 'bulk_export', '000000', 'r1', BODY),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const challenge = await svc.challenge(MERCHANT, 'bulk_export', '123456', 'r2', BODY);
    expect(challenge.operation).toBe('bulk_export');
    expect(challenge.token.length).toBeGreaterThan(30);
    expect(svc.pendingCount()).toBe(1);
    await expect(
      svc.consume(challenge.token, MERCHANT, 'bulk_export', 'r3', BODY),
    ).resolves.toMatchObject({ operation: 'bulk_export' });
    expect(svc.pendingCount()).toBe(0);
    await expect(svc.consume(challenge.token, MERCHANT, 'bulk_export', 'r4', BODY)).rejects.toThrow(
      'MFA_STEP_UP_REPLAY',
    );
  });

  it('fails closed for missing, wrong-operation, expired, session and tenant contexts', async () => {
    const svc = makeService();
    const c = await svc.challenge(MERCHANT, 'account_closure', '123456', 'r5', BODY);
    await expect(
      svc.consume(undefined, MERCHANT, 'account_closure', undefined, BODY),
    ).rejects.toThrow('MFA_STEP_UP_REQUIRED');
    await expect(svc.consume(c.token, MERCHANT, 'bulk_export', undefined, BODY)).rejects.toThrow(
      'MFA_STEP_UP_CONTEXT_MISMATCH',
    );
    await expect(
      svc.consume(
        c.token,
        { ...MERCHANT, sessionKey: 'session-b' },
        'account_closure',
        undefined,
        BODY,
      ),
    ).rejects.toThrow('MFA_STEP_UP_CONTEXT_MISMATCH');
    await expect(
      svc.consume(
        c.token,
        { ...MERCHANT, tenantId: '01J0000000000000000000009' },
        'account_closure',
        undefined,
        BODY,
      ),
    ).rejects.toThrow('MFA_STEP_UP_CONTEXT_MISMATCH');
    await expect(
      svc.consume(
        c.token,
        { ...MERCHANT, role: 'MERCHANT_STAFF' },
        'account_closure',
        undefined,
        BODY,
      ),
    ).rejects.toThrow('MFA_STEP_UP_CONTEXT_MISMATCH');

    let clock = 1_000_000;
    const expiring = new StepUpService(new FakeSecurity() as never, 1_000, () => clock);
    const exp = await expiring.challenge(MERCHANT, 'bulk_export', '123456', 'r6', BODY);
    clock += 1_001;
    await expect(
      expiring.consume(exp.token, MERCHANT, 'bulk_export', undefined, BODY),
    ).rejects.toThrow('MFA_STEP_UP_EXPIRED');
  });

  it('invalidates outstanding tickets on session change', async () => {
    const svc = makeService();
    const c = await svc.challenge(MERCHANT, 'bulk_export', '123456', 'r7', BODY);
    expect(svc.invalidateSession('session-a')).toBe(1);
    await expect(svc.consume(c.token, MERCHANT, 'bulk_export', undefined, BODY)).rejects.toThrow(
      'MFA_STEP_UP_INVALID',
    );
  });

  it('global interceptor enforces tickets even when MFA mode is off', async () => {
    const svc = makeService();
    const c = await svc.challenge(MERCHANT, 'bulk_export', '123456', 'r8', BODY);
    const reflector = new Reflector();
    const policy = {
      hasEnabledMfa: async () => false,
      assertEnrollment: async () => undefined,
      assertStepUp: async () => undefined,
    };
    const interceptor = new MfaEnforcementInterceptor(
      reflector,
      policy as never,
      { mode: 'off' },
      svc,
    );
    const handler = function protectedAction() {
      return undefined;
    };
    RequireHighRiskStepUp('bulk_export')(handler, 'protectedAction', descriptor(handler));
    const context = (token?: string): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({
            headers: token ? { 'x-step-up-token': token } : {},
            body: { ...BODY },
            cookies: {},
            requestId: 'r9',
            auth: {
              userId: MERCHANT.userId,
              tenantId: MERCHANT.tenantId,
              role: MERCHANT.role,
              sessionId: MERCHANT.sessionKey,
            },
          }),
        }),
        getHandler: () => handler,
        getClass: () => ({ name: 'TestController' }),
        getType: () => 'http',
      }) as unknown as ExecutionContext;

    await expect(
      interceptor
        .intercept(context(), { handle: () => of('ok') })
        .then((obs) => firstValueFrom(obs)),
    ).rejects.toThrow('MFA_STEP_UP_REQUIRED');
    await expect(
      interceptor
        .intercept(context('wrong-token'), { handle: () => of('ok') })
        .then((obs) => firstValueFrom(obs)),
    ).rejects.toThrow('MFA_STEP_UP_INVALID');
    await expect(
      firstValueFrom(await interceptor.intercept(context(c.token), { handle: () => of('ok') })),
    ).resolves.toBe('ok');
  });

  it('interceptor rejects unauthenticated high-risk access without a ticket', async () => {
    const reflector = new Reflector();
    const policy = {
      hasEnabledMfa: async () => false,
      assertEnrollment: async () => undefined,
      assertStepUp: async () => undefined,
    };
    const interceptor = new MfaEnforcementInterceptor(
      reflector,
      policy as never,
      { mode: 'off' },
      makeService(),
    );
    const handler = function protectedAction() {
      return undefined;
    };
    RequireHighRiskStepUp('large_refund')(handler, 'protectedAction', descriptor(handler));
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: {}, body: {}, cookies: {}, requestId: 'r10' }),
      }),
      getHandler: () => handler,
      getClass: () => ({ name: 'TestController' }),
      getType: () => 'http',
    } as unknown as ExecutionContext;
    await expect(
      interceptor.intercept(context, { handle: () => of('ok') }).then((obs) => firstValueFrom(obs)),
    ).rejects.toThrow('MFA_STEP_UP_UNAUTHENTICATED');
  });
});

describe('Phase18 P18-A high-risk handler registry', () => {
  const root = path.resolve(process.cwd(), '../..');

  it('covers all 13 declared operations with explicit bindings', () => {
    expect(assertedHighRiskOperationCount()).toBe(16);
    expect(HIGH_RISK_OPERATION_POLICIES).toHaveLength(16);
    expect(
      HIGH_RISK_OPERATION_POLICIES.filter((p) =>
        p.bindings.some((b) => b.status === 'NO_REAL_HANDLER'),
      ).map((p) => p.operation),
    ).toEqual(['fee_policy_publish', 'corridor_open', 'permanent_delete', 'key_rotation']);
  });

  it('attaches the fail-closed decorator to every ENFORCED real handler', () => {
    for (const policy of HIGH_RISK_OPERATION_POLICIES) {
      for (const binding of policy.bindings) {
        const source = readFileSync(path.join(root, 'apps/api/src', binding.file), 'utf8');
        expect(source).toContain(binding.method);
        if (binding.status === 'ENFORCED') {
          expect(source).toContain(`@RequireHighRiskStepUp('${policy.operation}')`);
        }
      }
    }
  });

  it('does not fabricate decorators for operations without real handlers', () => {
    for (const policy of HIGH_RISK_OPERATION_POLICIES) {
      const enforced = policy.bindings.some((b) => b.status === 'ENFORCED');
      if (enforced) continue;
      for (const binding of policy.bindings) {
        expect(binding.status).toBe('NO_REAL_HANDLER');
        const source = readFileSync(path.join(root, 'apps/api/src', binding.file), 'utf8');
        expect(source).not.toContain(`@RequireHighRiskStepUp('${policy.operation}')`);
      }
    }
    expect(Reflector).toBeDefined();
    expect(HIGH_RISK_STEP_UP).toBe('phase18_high_risk_step_up');
  });
});

function descriptor(_fn: (...args: unknown[]) => unknown): PropertyDescriptor {
  return { value: _fn, enumerable: false, configurable: true, writable: true };
}
