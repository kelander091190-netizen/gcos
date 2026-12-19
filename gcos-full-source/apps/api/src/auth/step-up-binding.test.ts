import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { MfaEnforcementInterceptor, RequireHighRiskStepUp } from './mfa-enforcement.interceptor';
import {
  STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS,
  STEP_UP_NO_BODY_ALLOWED_OPERATIONS,
} from './high-risk-operation.registry';
import type { HighRiskOperation } from './mfa-policy';
import {
  canonicalStepUpBinding,
  canonicalStepUpTarget,
  parseStepUpTarget,
  STEP_UP_TARGET_INVALID,
  StepUpService,
  type StepUpAuditEvent,
  type StepUpContext,
  type StepUpTarget,
} from './step-up.service';

/** Security fake that captures the real audit-sink callback contract. */
class AuditedSecurity {
  valid = new Set(['123456']);
  events: StepUpAuditEvent[] = [];
  async verifyMfaFactor(_userId: string, code: string): Promise<boolean> {
    return this.valid.has(code);
  }
  async auditStepUpEvent(event: StepUpAuditEvent): Promise<void> {
    this.events.push(event);
  }
}

const CTX: StepUpContext = {
  scope: 'PLATFORM',
  userId: '01J0000000000000000000001',
  role: 'PLATFORM_ADMIN',
  sessionKey: 'session-x',
  tenantId: '01J0000000000000000000002',
};
const OP: HighRiskOperation = 'merchant_review_decision';
const BODY = { decision: 'APPROVE', reasonCode: 'R1' };

function errorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  try {
    const parsed = JSON.parse(err.message) as { error?: { code?: string } };
    return parsed.error?.code ?? null;
  } catch {
    return null;
  }
}

function service(security = new AuditedSecurity(), clock: () => number = () => 1_000_000) {
  return { svc: new StepUpService(security as never, 60_000, clock), security };
}

describe('STEP_UP_003 binding sets and canonical fingerprint', () => {
  it('explicit no-body allowlist is exactly the four NO_REAL_HANDLER operations', () => {
    expect([...STEP_UP_NO_BODY_ALLOWED_OPERATIONS].sort()).toEqual(
      ['corridor_open', 'fee_policy_publish', 'key_rotation', 'permanent_delete'].sort(),
    );
    expect(STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS.has(OP)).toBe(true);
    expect(STEP_UP_BODY_BINDING_REQUIRED_OPERATIONS.size).toBe(12);
    expect(STEP_UP_NO_BODY_ALLOWED_OPERATIONS.size).toBe(4);
  });

  it('canonical fingerprint ignores control fields and key order', () => {
    expect(canonicalStepUpBinding({ decision: 'APPROVE', reasonCode: 'R1' })).toBe(
      canonicalStepUpBinding({ reasonCode: 'R1', decision: 'APPROVE' }),
    );
    expect(
      canonicalStepUpBinding({
        decision: 'APPROVE',
        reasonCode: 'R1',
        stepUpToken: 'a',
        confirmPassword: 'pw',
      }),
    ).toBe(canonicalStepUpBinding(BODY));
  });
});

describe('STEP_UP_003 body binding', () => {
  it('a bound ticket consumes with an identical body (control fields ignored)', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'bind-ok', BODY);
    await expect(
      svc.consume(issued.token, CTX, OP, 'bind-ok-consume', {
        ...BODY,
        stepUpToken: issued.token,
        confirmPassword: 'secret',
      }),
    ).resolves.toMatchObject({ operation: OP });
  });

  it('changing a bound body param fails with MFA_STEP_UP_BINDING_MISMATCH', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'bind-bad', {
      decision: 'APPROVE',
      amount: 100,
    });
    await expect(
      svc.consume(issued.token, CTX, OP, 'bind-bad-consume', {
        decision: 'APPROVE',
        amount: 1_000_000,
      }),
    ).rejects.toSatisfy((err: unknown) => errorCode(err) === 'MFA_STEP_UP_BINDING_MISMATCH');
  });

  it('ENFORCED operation without requestBody is rejected at challenge (was unbound)', async () => {
    const { svc, security } = service();
    await expect(svc.challenge(CTX, OP, '123456', 'unbound')).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_BINDING_REQUIRED',
    );
    expect(svc.pendingCount()).toBe(0);
    expect(security.events.map((e) => `${e.result}:${e.reason}`)).toContain(
      'DENIED:MFA_STEP_UP_BINDING_REQUIRED',
    );
  });

  it('consume rejects a legacy/pre-fix UNBOUND ticket for an ENFORCED operation', async () => {
    const { svc } = service();
    const token = 'legacy-unbound-ticket';
    const hash = createHash('sha256').update(token).digest('hex');
    const internal = svc as unknown as {
      tickets: Map<string, Record<string, unknown>>;
    };
    internal.tickets.set(hash, {
      hash,
      userId: CTX.userId,
      scope: CTX.scope,
      role: CTX.role,
      tenantId: CTX.tenantId,
      sessionKey: CTX.sessionKey,
      operation: OP,
      expiresAt: 1_060_000,
      boundBodyHash: undefined,
    });
    await expect(svc.consume(token, CTX, OP, 'legacy-unbound-consume', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_BINDING_REQUIRED',
    );
  });

  it('NO_REAL_HANDLER allowlist operations may be issued and consumed with no body', async () => {
    const { svc, security } = service();
    for (const op of STEP_UP_NO_BODY_ALLOWED_OPERATIONS) {
      const issued = await svc.challenge(CTX, op, '123456', `allow-${op}`);
      await expect(
        svc.consume(issued.token, CTX, op, `allow-${op}-consume`),
      ).resolves.toMatchObject({ operation: op });
    }
    expect(security.events.every((e) => e.binding === 'UNBOUND')).toBe(true);
  });

  it('interceptor forwards the actual body: matching passes, tampered fails', async () => {
    const merchantCtx: StepUpContext = {
      scope: 'MERCHANT',
      userId: '01J0000000000000000000003',
      role: 'MERCHANT_OWNER',
      sessionKey: 'merchant-session',
      tenantId: '01J0000000000000000000004',
    };
    const { svc } = service();
    const bound = { decision: 'APPROVE', amount: 100 };
    const issued = await svc.challenge(merchantCtx, 'bulk_export', '123456', 'int-bind', bound);
    const interceptor = new MfaEnforcementInterceptor(
      new Reflector(),
      {
        hasEnabledMfa: async () => false,
        assertEnrollment: async () => undefined,
        assertStepUp: async () => undefined,
      } as never,
      { mode: 'off' },
      svc,
    );
    const handler = function protectedAction() {
      return undefined;
    };
    RequireHighRiskStepUp('bulk_export')(handler, 'protectedAction', {
      value: handler,
      configurable: true,
      writable: true,
      enumerable: false,
    });
    const context = (body: Record<string, unknown>): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({
            headers: { 'x-step-up-token': issued.token },
            body: { ...body, stepUpToken: issued.token },
            cookies: {},
            requestId: 'int-bind-req',
            auth: {
              userId: merchantCtx.userId,
              tenantId: merchantCtx.tenantId,
              role: merchantCtx.role,
              sessionId: merchantCtx.sessionKey,
            },
          }),
        }),
        getHandler: () => handler,
        getClass: () => ({ name: 'TestController' }),
        getType: () => 'http',
      }) as unknown as ExecutionContext;

    await expect(
      interceptor
        .intercept(context(bound), { handle: () => of('ok') })
        .then((o) => firstValueFrom(o)),
    ).resolves.toBe('ok');

    // A fresh ticket is required: the first successful consume burned it.
    const second = await svc.challenge(merchantCtx, 'bulk_export', '123456', 'int-tamper', bound);
    const tamperedContext = {
      ...context({}),
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-step-up-token': second.token },
          body: { decision: 'APPROVE', amount: 999_999, stepUpToken: second.token },
          cookies: {},
          requestId: 'int-tamper-req',
          auth: {
            userId: merchantCtx.userId,
            tenantId: merchantCtx.tenantId,
            role: merchantCtx.role,
            sessionId: merchantCtx.sessionKey,
          },
        }),
      }),
    } as unknown as ExecutionContext;
    await expect(
      interceptor
        .intercept(tamperedContext, { handle: () => of('ok') })
        .then((o) => firstValueFrom(o)),
    ).rejects.toThrow('MFA_STEP_UP_BINDING_MISMATCH');
  });
});

describe('STEP_UP_003 single-use / context isolation', () => {
  it('allows exactly one of 25 simultaneous consumes (same process)', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'race', BODY);
    const codes: (string | null)[] = [];
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        svc
          .consume(issued.token, CTX, OP, `race-${i}`, BODY)
          .then(() => codes.push('OK'))
          .catch((err: unknown) => codes.push(errorCode(err))),
      ),
    );
    expect(codes.filter((c) => c === 'OK')).toHaveLength(1);
    expect(codes.filter((c) => c === 'MFA_STEP_UP_REPLAY')).toHaveLength(24);
    expect(svc.pendingCount()).toBe(0);
  });

  it('replay, cross-user, cross-tenant and expired tickets are denied', async () => {
    let clock = 1_000_000;
    const { svc } = service(undefined, () => clock);
    const issued = await svc.challenge(CTX, OP, '123456', 'isolation', BODY);
    await expect(svc.consume(issued.token, CTX, OP, 'ok', BODY)).resolves.toMatchObject({
      operation: OP,
    });
    await expect(svc.consume(issued.token, CTX, OP, 'replay', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_REPLAY',
    );

    const crossUser = await svc.challenge(CTX, OP, '123456', 'cross-user', BODY);
    await expect(
      svc.consume(crossUser.token, { ...CTX, userId: 'another-user' }, OP, 'cu', BODY),
    ).rejects.toSatisfy((err: unknown) => errorCode(err) === 'MFA_STEP_UP_CONTEXT_MISMATCH');

    const crossTenant = await svc.challenge(CTX, OP, '123456', 'cross-tenant', BODY);
    await expect(
      svc.consume(crossTenant.token, { ...CTX, tenantId: 'another-tenant' }, OP, 'ct', BODY),
    ).rejects.toSatisfy((err: unknown) => errorCode(err) === 'MFA_STEP_UP_CONTEXT_MISMATCH');

    const expiring = new StepUpService(new AuditedSecurity() as never, 1_000, () => clock);
    const exp = await expiring.challenge(CTX, OP, '123456', 'expired', BODY);
    clock += 1_001;
    await expect(expiring.consume(exp.token, CTX, OP, 'expired-consume', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_EXPIRED',
    );
  });
});

describe('STEP_UP_003 audit fail-closed', () => {
  it('records ISSUED and CONSUMED SUCCESS events with BOUND status', async () => {
    const { svc, security } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'audit-ok', BODY);
    await svc.consume(issued.token, CTX, OP, 'audit-ok-consume', BODY);
    expect(security.events.map((e) => `${e.eventType}:${e.result}:${e.binding}`)).toEqual([
      'MFA_STEP_UP_TICKET_ISSUED:SUCCESS:BOUND',
      'MFA_STEP_UP_TICKET_CONSUMED:SUCCESS:BOUND',
    ]);
    expect(security.events[0]).toMatchObject({ operation: OP, userId: CTX.userId });
  });

  it('failed ISSUED SUCCESS audit denies challenge and stores no ticket', async () => {
    const broken = new AuditedSecurity();
    const spy = vi.spyOn(broken, 'auditStepUpEvent').mockRejectedValue(new Error('sink down'));
    const local = new StepUpService(broken as never, 60_000, () => 1_000_000);
    await expect(local.challenge(CTX, OP, '123456', 'sink-down', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_AUDIT_FAILED',
    );
    expect(local.pendingCount()).toBe(0);
    expect(spy).toHaveBeenCalled();
  });

  it('failed CONSUMED SUCCESS audit denies consume and burns the ticket', async () => {
    const broken = new AuditedSecurity();
    let calls = 0;
    vi.spyOn(broken, 'auditStepUpEvent').mockImplementation(async (event) => {
      calls += 1;
      if (calls === 2) throw new Error('sink down'); // failed DB write is not persisted
      broken.events.push(event);
    });
    const local = new StepUpService(broken as never, 60_000, () => 1_000_000);
    const issued = await local.challenge(CTX, OP, '123456', 'sink-consume', BODY);
    await expect(local.consume(issued.token, CTX, OP, 'sink-consume-down', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_AUDIT_FAILED',
    );
    await expect(
      local.consume(issued.token, CTX, OP, 'sink-consume-replay', BODY),
    ).rejects.toSatisfy((err: unknown) => errorCode(err) === 'MFA_STEP_UP_REPLAY');
    expect(broken.events.map((e) => `${e.result}:${e.reason ?? ''}`)).toEqual([
      'SUCCESS:',
      'DENIED:MFA_STEP_UP_AUDIT_FAILED',
      'DENIED:MFA_STEP_UP_REPLAY',
    ]);
  });

  it('DENIED audit failures never turn a denial into an approval', async () => {
    const broken = new AuditedSecurity();
    vi.spyOn(broken, 'auditStepUpEvent').mockRejectedValue(new Error('sink down'));
    const local = new StepUpService(broken as never, 60_000, () => 1_000_000);
    await expect(local.challenge(CTX, OP, '000000', 'denied-audit', BODY)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(local.consume(undefined, CTX, OP, 'denied-audit-consume', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_REQUIRED',
    );
  });

  it('a missing audit sink is treated as unavailable and fails closed', async () => {
    const noSink = { verifyMfaFactor: async () => true };
    const local = new StepUpService(noSink as never, 60_000, () => 1_000_000);
    await expect(local.challenge(CTX, OP, '123456', 'no-sink', BODY)).rejects.toSatisfy(
      (err: unknown) => errorCode(err) === 'MFA_STEP_UP_AUDIT_FAILED',
    );
  });
});

describe('AUDIT-5.1 full operation-target binding', () => {
  const T: StepUpTarget = {
    operation: OP,
    handler: 'PlatformRefundController.decision',
    method: 'POST',
    route: '/platform/refunds/:id/decision',
    path: { id: '01JREFUND00000000000000001' },
    query: { source: 'platform' },
    resourceId: '01JREFUND00000000000000001',
  };

  // Tickets live in a service instance's memory: challenge and consume MUST
  // share the same instance. Return both from the helper.
  const issue = async (target: StepUpTarget = T, requireTarget = true) => {
    const instance = service().svc;
    const result = await instance.challenge(CTX, OP, '123456', 't-issue', BODY, target, requireTarget);
    return { instance, token: result.token };
  };

  it('canonical target hash is key-order independent but field-sensitive', () => {
    expect(
      canonicalStepUpTarget({ ...T, path: { b: '2', a: '1' }, query: { z: '9', a: '1' } }),
    ).toBe(
      canonicalStepUpTarget({ ...T, path: { a: '1', b: '2' }, query: { a: '1', z: '9' } }),
    );
    expect(canonicalStepUpTarget({ ...T, handler: 'Other.handler' })).not.toBe(
      canonicalStepUpTarget(T),
    );
  });

  it('parseStepUpTarget rejects malformed input and accepts a valid declaration', () => {
    expect(parseStepUpTarget(undefined, OP)).toBeUndefined();
    expect(parseStepUpTarget({ handler: 'X.y' }, OP)).toBe(STEP_UP_TARGET_INVALID);
    expect(parseStepUpTarget({ handler: 'X.y', method: 'POST', route: '/r', path: { id: 5 } }, OP)).toBe(STEP_UP_TARGET_INVALID);
    const parsed = parseStepUpTarget(
      { handler: 'X.y', method: 'post', route: '/r/:id', path: { id: 'I' }, resourceId: 'I' },
      OP,
    );
    expect(parsed).toMatchObject({ handler: 'X.y', method: 'POST', route: '/r/:id', resourceId: 'I' });
  });

  it('different handler for the SAME operation cannot consume the ticket', async () => {
    const { instance, token } = await issue();
    await expect(
      instance.consume(token, CTX, OP, 't-handler', BODY, {
        ...T,
        handler: 'PlatformRefundController.submit',
      }),
    ).rejects.toSatisfy((e: unknown) => errorCode(e) === 'MFA_STEP_UP_TARGET_MISMATCH');
  });

  it('swapped path / query / method / route / resourceId are all rejected', async () => {
    const swaps: Array<[string, StepUpTarget]> = [
      ['path', { ...T, path: { id: 'ANOTHER-REFUND' } }],
      ['query', { ...T, query: { source: 'merchant' } }],
      ['method', { ...T, method: 'DELETE' }],
      ['route', { ...T, route: '/platform/refunds/:id/submit' }],
      ['resourceId', { ...T, resourceId: 'OTHER-RESOURCE' }],
    ];
    for (const [label, target] of swaps) {
      const { instance, token } = await issue();
      await expect(
        instance.consume(token, CTX, OP, `t-swap-${label}`, BODY, target),
      ).rejects.toSatisfy((e: unknown) => errorCode(e) === 'MFA_STEP_UP_TARGET_MISMATCH');
    }
  });

  it('consume without a target rejects a target-bound ticket', async () => {
    const { instance, token } = await issue();
    await expect(
      instance.consume(token, CTX, OP, 't-no-target', BODY),
    ).rejects.toSatisfy((e: unknown) => errorCode(e) === 'MFA_STEP_UP_TARGET_REQUIRED');
  });

  it('an exact matching target consumes successfully', async () => {
    const { instance, token } = await issue();
    await expect(
      instance.consume(token, CTX, OP, 't-ok', BODY, T),
    ).resolves.toMatchObject({ operation: OP });
  });

  it('challenge with requireTarget but no target fails closed', async () => {
    await expect(
      service().svc.challenge(CTX, OP, '123456', 't-required', BODY, undefined, true),
    ).rejects.toSatisfy((e: unknown) => errorCode(e) === 'MFA_STEP_UP_TARGET_REQUIRED');
  });

  it('target operation must match the requested operation', async () => {
    await expect(
      service().svc.challenge(CTX, OP, '123456', 't-op', BODY, {
        ...T,
        operation: 'account_closure',
      }),
    ).rejects.toSatisfy((e: unknown) => errorCode(e) === 'MFA_STEP_UP_TARGET_MISMATCH');
  });
});
