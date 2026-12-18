import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import {
  MfaEnforcementInterceptor,
  RequireHighRiskStepUp,
} from './mfa-enforcement.interceptor';
import {
  canonicalStepUpBinding,
  StepUpService,
  type StepUpAuditEvent,
  type StepUpContext,
} from './step-up.service';

/** Security fake that also captures the real audit-sink callback contract. */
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
const OP = 'merchant_review_decision' as const;

function errorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  try {
    const parsed = JSON.parse(err.message) as { error?: { code?: string } };
    return parsed.error?.code ?? null;
  } catch {
    return null;
  }
}

function service(security = new AuditedSecurity()) {
  return { svc: new StepUpService(security as never, 60_000, () => 1_000_000), security };
}

describe('STEP_UP-002 critical request-body binding', () => {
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
    ).toBe(canonicalStepUpBinding({ decision: 'APPROVE', reasonCode: 'R1' }));
  });

  it('a ticket bound to critical body params consumes with identical body', async () => {
    const { svc } = service();
    const bound = { decision: 'APPROVE', reasonCode: 'R1' };
    const issued = await svc.challenge(CTX, OP, '123456', 'bind-ok', bound);
    expect(() =>
      // Full operation body adds control fields; binding must still match.
      svc.consume(
        issued.token,
        CTX,
        OP,
        'bind-ok-consume',
        { ...bound, stepUpToken: issued.token, confirmPassword: 'secret' },
      ),
    ).not.toThrow();
  });

  it('changing a bound body param FAILS with MFA_STEP_UP_BINDING_MISMATCH', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'bind-bad', {
      decision: 'APPROVE',
      amount: 100,
    });
    let failure: unknown;
    try {
      svc.consume(issued.token, CTX, OP, 'bind-bad-consume', {
        decision: 'APPROVE',
        amount: 1_000_000, // attacker inflates amount after MFA approval
      });
    } catch (err) {
      failure = err;
    }
    expect(failure).toBeInstanceOf(ForbiddenException);
    expect(errorCode(failure)).toBe('MFA_STEP_UP_BINDING_MISMATCH');
  });

  it('legacy unbound tickets remain compatible (no binding enforced)', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'unbound');
    expect(() => svc.consume(issued.token, CTX, OP, 'unbound-consume', { anything: true })).not.toThrow();
  });

  it('interceptor forwards the actual body: matching body passes, tampered body fails', async () => {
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

    // Identical critical body passes through the gate.
    await expect(
      interceptor
        .intercept(context(bound), { handle: () => of('ok') })
        .then((o) => firstValueFrom(o)),
    ).resolves.toBe('ok');
  });

  it('interceptor rejects a body tampered after ticket issuance', async () => {
    const merchantCtx: StepUpContext = {
      scope: 'MERCHANT',
      userId: '01J0000000000000000000003',
      role: 'MERCHANT_OWNER',
      sessionKey: 'merchant-session-2',
      tenantId: '01J0000000000000000000004',
    };
    const { svc } = service();
    const issued = await svc.challenge(merchantCtx, 'bulk_export', '123456', 'int-tamper', {
      decision: 'APPROVE',
      amount: 100,
    });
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
    const tamperedBody = { decision: 'APPROVE', amount: 999_999 };
    const context: ExecutionContext = {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-step-up-token': issued.token },
          body: { ...tamperedBody, stepUpToken: issued.token },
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
      getHandler: () => handler,
      getClass: () => ({ name: 'TestController' }),
      getType: () => 'http',
    } as unknown as ExecutionContext;
    await expect(
      interceptor.intercept(context, { handle: () => of('ok') }).then((o) => firstValueFrom(o)),
    ).rejects.toThrow('MFA_STEP_UP_BINDING_MISMATCH');
  });
});

describe('STEP_UP-002 atomic single-use consume', () => {
  it('allows exactly one of many simultaneous consume attempts', async () => {
    const { svc } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'race');
    const codes: (string | null)[] = [];
    const attempts = Array.from({ length: 25 }, (_, i) =>
      Promise.resolve().then(() => {
        try {
          svc.consume(issued.token, CTX, OP, `race-${i}`);
          codes.push('OK');
        } catch (err) {
          codes.push(errorCode(err));
        }
      }),
    );
    await Promise.all(attempts);
    expect(codes.filter((c) => c === 'OK')).toHaveLength(1);
    expect(codes.filter((c) => c === 'MFA_STEP_UP_REPLAY')).toHaveLength(24);
    expect(svc.pendingCount()).toBe(0);
  });
});

describe('STEP_UP-002 issuance/consumption audit completeness', () => {
  it('records ISSUED and CONSUMED success events with binding status', async () => {
    const { svc, security } = service();
    const issued = await svc.challenge(CTX, OP, '123456', 'audit-ok', { decision: 'APPROVE' });
    svc.consume(issued.token, CTX, OP, 'audit-ok-consume', { decision: 'APPROVE' });
    expect(security.events.map((e) => `${e.eventType}:${e.result}:${e.binding}`)).toEqual([
      'MFA_STEP_UP_TICKET_ISSUED:SUCCESS:BOUND',
      'MFA_STEP_UP_TICKET_CONSUMED:SUCCESS:BOUND',
    ]);
    expect(security.events[0]).toMatchObject({ operation: OP, userId: CTX.userId });
  });

  it('records DENIED events for failed issuance and rejected consumption', async () => {
    const { svc, security } = service();
    await expect(svc.challenge(CTX, OP, '000000', 'audit-fail')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const issued = await svc.challenge(CTX, OP, '123456', 'audit-ok-2');
    expect(() => svc.consume(issued.token, CTX, 'bulk_export', 'audit-mismatch')).toThrow();
    const denied = security.events.filter((e) => e.result === 'DENIED');
    expect(denied.map((e) => e.reason)).toEqual(
      expect.arrayContaining(['MFA_STEP_UP_FAILED', 'MFA_STEP_UP_CONTEXT_MISMATCH']),
    );
  });

  it('audit sink callback failures never change the security decision', async () => {
    const broken = new AuditedSecurity();
    const spy = vi.spyOn(broken, 'auditStepUpEvent').mockRejectedValue(new Error('sink down'));
    const local = new StepUpService(broken as never, 60_000, () => 1_000_000);
    const issued = await local.challenge(CTX, OP, '123456', 'sink-down');
    expect(() => local.consume(issued.token, CTX, OP, 'sink-down-consume')).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });
});
