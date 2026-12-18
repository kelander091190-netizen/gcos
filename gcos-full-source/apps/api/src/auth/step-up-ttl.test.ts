import { afterEach, describe, expect, it, vi } from 'vitest';
import { STEP_UP_TTL_ENV_KEY, StepUpService, resolveStepUpTtlMs } from './step-up.service';
import type { StepUpContext } from './step-up.service';
import type { HighRiskOperation } from './mfa-policy';

const KEY = STEP_UP_TTL_ENV_KEY;
const original = process.env[KEY];
afterEach(() => {
  if (original === undefined) delete process.env[KEY];
  else process.env[KEY] = original;
});

const CTX: StepUpContext = {
  scope: 'MERCHANT',
  userId: '01J0000000000000000000000U',
  role: 'MERCHANT_OWNER',
  sessionKey: 'session-key-1',
  tenantId: '01J0000000000000000000000T',
};
const OP: HighRiskOperation = 'provider_account_upsert';
const BODY = { accountRef: 'acct-1' };

function service(clock: () => number, injected?: number): StepUpService {
  const security = {
    verifyMfaFactor: vi.fn(async () => true),
    auditStepUpEvent: vi.fn(async () => undefined),
  };
  return new StepUpService(security as never, injected, clock);
}

function errorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  try {
    const parsed = JSON.parse(err.message) as { error?: { code?: string } };
    return parsed.error?.code ?? null;
  } catch {
    return null;
  }
}

describe('resolveStepUpTtlMs', () => {
  it('defaults to 5 minutes when env is absent', () => {
    delete process.env[KEY];
    expect(resolveStepUpTtlMs()).toBe(300_000);
  });

  it('reads a positive integer from GCOS_STEP_UP_TTL_MS', () => {
    process.env[KEY] = '1';
    expect(resolveStepUpTtlMs()).toBe(1);
    process.env[KEY] = ' 250 ';
    expect(resolveStepUpTtlMs()).toBe(250);
  });

  it('falls back for zero, negative, decimal and garbage values', () => {
    for (const value of ['0', '-5', '1.5', 'abc', '']) {
      process.env[KEY] = value;
      expect(resolveStepUpTtlMs(), value).toBe(300_000);
    }
  });

  it('explicit DI override wins over the environment', () => {
    process.env[KEY] = '1';
    expect(resolveStepUpTtlMs(process.env, 60_000)).toBe(60_000);
  });
});

describe('StepUpService env TTL is effective', () => {
  it('expires a ticket immediately with GCOS_STEP_UP_TTL_MS=1', async () => {
    process.env[KEY] = '1';
    let now = 1_000;
    const svc = service(() => now);
    const issued = await svc.challenge(CTX, OP, '000000', undefined, BODY);
    expect(issued.expiresAt).toBe(new Date(1_001).toISOString());
    now += 2;
    let failure: unknown;
    try {
      await svc.consume(issued.token, CTX, OP, 'req-expired', BODY);
    } catch (err) {
      failure = err;
    }
    expect(errorCode(failure)).toBe('MFA_STEP_UP_EXPIRED');
  });

  it('a ticket issued with env TTL=1 is still valid within its lifetime', async () => {
    process.env[KEY] = '1';
    const now = 5_000;
    const svc = service(() => now);
    const issued = await svc.challenge(CTX, OP, '000000', undefined, BODY);
    await expect(svc.consume(issued.token, CTX, OP, 'req-valid', BODY)).resolves.toMatchObject({
      operation: OP,
    });
  });

  it('DI override 60000ms wins even when the env says 1ms', async () => {
    process.env[KEY] = '1';
    const now = 9_000;
    const svc = service(() => now, 60_000);
    const issued = await svc.challenge(CTX, OP, '000000', undefined, BODY);
    expect(issued.expiresAt).toBe(new Date(69_000).toISOString());
  });
});
