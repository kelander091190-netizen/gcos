import { describe, expect, it } from 'vitest';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import {
  MfaEnforcementInterceptor,
  MFA_STEP_UP,
  type MfaEnforcementAuditEvent,
} from './mfa-enforcement.interceptor';
import { readMfaEnforcementMode } from './mfa-enforcement-mode';
import type { MfaScope } from './mfa-policy';

type Req = Record<string, unknown> & {
  headers: Record<string, unknown>;
  body?: Record<string, unknown>;
};

function ctx(req: Req, opts: { handler?: string; stepUp?: string } = {}): ExecutionContext {
  const handler = opts.handler ?? 'protectedAction';
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({ name: handler }),
    getClass: () => ({ name: 'TestController' }),
    getType: () => 'http',
  } as unknown as ExecutionContext;
}

const reflector = new Reflector();

function makeInterceptor(
  mode: 'off' | 'shadow' | 'enforce',
  behavior: {
    enrolled?: Set<string>;
    validCodes?: Set<string>;
    events?: MfaEnforcementAuditEvent[];
  } = {},
): { interceptor: MfaEnforcementInterceptor; denied: string[] } {
  const enrolled = behavior.enrolled ?? new Set<string>();
  const validCodes = behavior.validCodes ?? new Set<string>();
  const denied: string[] = [];
  const policy = {
    requiresMfa: (scope: MfaScope, role: string) =>
      scope === 'PLATFORM'
        ? [
            'PLATFORM_OWNER',
            'PLATFORM_ADMIN',
            'PLATFORM_FINANCE',
            'PLATFORM_POLICY_APPROVER',
          ].includes(role)
        : ['MERCHANT_OWNER', 'MERCHANT_ADMIN'].includes(role),
    hasEnabledMfa: async (userId: string) => enrolled.has(userId),
    assertEnrollment: async (scope: MfaScope, role: string, userId: string) => {
      const forced =
        scope === 'PLATFORM'
          ? [
              'PLATFORM_OWNER',
              'PLATFORM_ADMIN',
              'PLATFORM_FINANCE',
              'PLATFORM_POLICY_APPROVER',
            ].includes(role)
          : ['MERCHANT_OWNER', 'MERCHANT_ADMIN'].includes(role);
      if (forced && !enrolled.has(userId)) {
        denied.push(`enroll:${scope}:${role}:${userId}`);
        throw new ForbiddenException('MFA_ENROLLMENT_REQUIRED');
      }
    },
    assertStepUp: async (userId: string, code: string | undefined, operation: string) => {
      if (!code || !validCodes.has(code)) {
        denied.push(`stepup:${operation}:${userId}:${code ?? 'none'}`);
        throw new ForbiddenException('MFA_STEP_UP_REQUIRED');
      }
    },
  };
  const interceptor = new MfaEnforcementInterceptor(reflector, policy as never, {
    mode,
    onAuditEvent: (e) => behavior.events?.push(e),
  });
  return { interceptor, denied };
}

function authedReq(role: string, userId = 'u1'): Req {
  return {
    headers: {},
    auth: { userId, tenantId: 't1', role, sessionId: 's1' },
    requestId: 'req-1',
  };
}
function platformReq(role: string, userId = 'p1'): Req {
  return {
    headers: {},
    platform: { userId, role, email: 'a@b.c', displayName: 'A', permissions: [], sessionId: 's1' },
    requestId: 'req-1',
  };
}

describe('Phase 6 D-4 MFA enforcement mode', () => {
  it('maps deployment env to enforce/shadow and fails closed on invalid override', () => {
    expect(readMfaEnforcementMode({ NODE_ENV: 'production' })).toBe('enforce');
    expect(readMfaEnforcementMode({ NODE_ENV: 'preproduction' })).toBe('enforce');
    expect(readMfaEnforcementMode({ NODE_ENV: 'development' })).toBe('shadow');
    expect(readMfaEnforcementMode({ NODE_ENV: 'test' })).toBe('shadow');
    expect(
      readMfaEnforcementMode({ MFA_ENFORCEMENT_MODE: 'enforce', NODE_ENV: 'development' }),
    ).toBe('enforce');
    expect(() => readMfaEnforcementMode({ MFA_ENFORCEMENT_MODE: 'bogus' })).toThrow(
      'MFA_ENFORCEMENT_MODE_INVALID',
    );
  });
});

describe('Phase 6 D-4 MFA enrollment gate', () => {
  it('enforce: blocks forced merchant/platform roles without enrollment', async () => {
    const { interceptor } = makeInterceptor('enforce');
    for (const req of [
      authedReq('MERCHANT_OWNER'),
      authedReq('MERCHANT_ADMIN'),
      platformReq('PLATFORM_OWNER'),
      platformReq('PLATFORM_ADMIN'),
      platformReq('PLATFORM_FINANCE'),
      platformReq('PLATFORM_POLICY_APPROVER'),
    ]) {
      await expect(
        interceptor.intercept(ctx(req), { handle: () => of('ok') } as never),
      ).rejects.toThrow();
    }
  });

  it('enforce: allows enrolled forced roles and non-forced roles', async () => {
    const { interceptor } = makeInterceptor('enforce', { enrolled: new Set(['u1', 'p1']) });
    for (const req of [authedReq('MERCHANT_OWNER'), platformReq('PLATFORM_ADMIN')]) {
      await expect(
        interceptor.intercept(ctx(req), { handle: () => of('ok') } as never),
      ).resolves.toBeDefined();
    }
    for (const req of [
      authedReq('MERCHANT_VIEWER'),
      authedReq('MERCHANT_SUPPORT'),
      platformReq('PLATFORM_SUPPORT'),
      platformReq('PLATFORM_VIEWER'),
    ]) {
      await expect(
        interceptor.intercept(ctx(req), { handle: () => of('ok') } as never),
      ).resolves.toBeDefined();
    }
  });

  it('enforce: safe handlers remain reachable (no permanent lockout)', async () => {
    const { interceptor } = makeInterceptor('enforce');
    for (const handler of [
      'beginMfa',
      'confirmMfa',
      'beginPlatformMfa',
      'confirmPlatformMfa',
      'login',
      'logout',
      'me',
      'requestPasswordReset',
      'confirmPasswordReset',
      'revokeAll',
    ]) {
      await expect(
        interceptor.intercept(ctx(authedReq('MERCHANT_OWNER'), { handler }), {
          handle: () => of('ok'),
        } as never),
      ).resolves.toBeDefined();
    }
  });

  it('shadow: evaluates + audits denial but does not block; off: no evaluation', async () => {
    const events: MfaEnforcementAuditEvent[] = [];
    const { interceptor, denied } = makeInterceptor('shadow', { events });
    await expect(
      interceptor.intercept(ctx(authedReq('MERCHANT_OWNER')), { handle: () => of('ok') } as never),
    ).resolves.toBeDefined();
    expect(denied).toHaveLength(1);
    expect(events[0]?.decision).toBe('SHADOW_DENIED');

    const off = makeInterceptor('off');
    await expect(
      off.interceptor.intercept(ctx(authedReq('MERCHANT_OWNER')), {
        handle: () => of('ok'),
      } as never),
    ).resolves.toBeDefined();
    expect(off.denied).toHaveLength(0);
  });

  it('buyer/guest requests (no auth/platform context) are outside the gate', async () => {
    const { interceptor } = makeInterceptor('enforce');
    const req: Req = { headers: {}, requestId: 'req-guest' };
    await expect(
      interceptor.intercept(ctx(req), { handle: () => of('ok') } as never),
    ).resolves.toBeDefined();
  });
});

describe('Phase 6 D-4 MFA step-up', () => {
  function stepUpCtx(code: string | undefined, via: 'header' | 'body' | 'none' = 'header') {
    const req: Req = {
      headers: {},
      auth: { userId: 'u1', tenantId: 't1', role: 'MERCHANT_OWNER', sessionId: 's1' },
      requestId: 'req-1',
    };
    req.headers = {};
    if (code && via === 'header') req.headers['x-mfa-code'] = code;
    if (code && via === 'body') req.body = { mfaCode: code };
    // Reflector metadata is read via get(); create a context whose handler
    // carries the decorator metadata.
    const handler = function protectedAction() {
      return;
    };
    Reflect.defineMetadata(MFA_STEP_UP, 'account_closure', handler);
    return {
      context: {
        switchToHttp: () => ({ getRequest: () => req }),
        getHandler: () => handler,
        getClass: () => ({ name: 'LifecycleController' }),
        getType: () => 'http',
      } as unknown as ExecutionContext,
    };
  }

  it('enforce: requires a valid step-up code on decorated handlers', async () => {
    const { interceptor } = makeInterceptor('enforce', {
      enrolled: new Set(['u1']),
      validCodes: new Set(['123456']),
    });
    await expect(
      interceptor.intercept(stepUpCtx(undefined).context, { handle: () => of('ok') } as never),
    ).rejects.toThrow();
    await expect(
      interceptor.intercept(stepUpCtx('000000').context, { handle: () => of('ok') } as never),
    ).rejects.toThrow();
    await expect(
      interceptor.intercept(stepUpCtx('123456').context, { handle: () => of('ok') } as never),
    ).resolves.toBeDefined();
    await expect(
      interceptor.intercept(stepUpCtx('123456', 'body').context, {
        handle: () => of('ok'),
      } as never),
    ).resolves.toBeDefined();
  });

  it('shadow: step-up denial is audited but not blocking', async () => {
    const events: MfaEnforcementAuditEvent[] = [];
    const { interceptor } = makeInterceptor('shadow', { enrolled: new Set(['u1']), events });
    await expect(
      interceptor.intercept(stepUpCtx(undefined).context, { handle: () => of('ok') } as never),
    ).resolves.toBeDefined();
    expect(events.some((e) => e.decision === 'STEP_UP_SHADOW_DENIED')).toBe(true);
  });
});
