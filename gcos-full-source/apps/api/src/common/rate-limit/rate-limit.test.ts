import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RateLimitGuard } from './rate-limit.guard';
import {
  buildRateLimitKeys,
  resolveClientIp,
  trustProxySetting,
  type RateLimitRule,
} from './rate-limit-rule';
import {
  InMemoryRateLimitStore,
  type RateLimitDecision,
  type RateLimitStore,
} from './rate-limit-store';
import { RedisRateLimitStore, type RedisEvalClient } from './redis-rate-limit.store';

const TEST_SECRET = 'vitest-only-rate-limit-hmac-key-32bytes';
const ENV: NodeJS.ProcessEnv = {
  RATE_LIMIT_KEY_SECRET: TEST_SECRET,
  TRUST_PROXY: 'false',
};

const RULE: RateLimitRule = {
  name: 'auth-login',
  limit: 2,
  windowMs: 15 * 60 * 1000,
  dimensions: ['ip', 'principal', 'endpoint'],
  failClosed: true,
};

function makeRequest(overrides: Partial<Request> = {}): Request {
  return {
    ip: '10.0.0.1',
    socket: { remoteAddress: '10.0.0.1' } as unknown as Request['socket'],
    headers: {},
    params: {},
    body: {},
    requestId: 'req-test',
    ...overrides,
  } as unknown as Request;
}

function makeContext(
  req: Request,
  response: { setHeader?: (name: string, value: string) => unknown } = {},
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => response,
    }),
    getHandler: () => ({ name: 'handler' }),
    getClass: () => ({ name: 'Controller' }),
    getType: () => 'http',
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => ({}) as never,
    switchToWs: () => ({}) as never,
  } as unknown as ExecutionContext;
}

function makeGuard(store: RateLimitStore, rule: RateLimitRule | null = RULE): RateLimitGuard {
  const reflector = {
    getAllAndOverride: () => rule ?? undefined,
  } as unknown as Reflector;
  return new RateLimitGuard(reflector, store);
}

describe('rate-limit ip resolution', () => {
  const req = makeRequest({
    headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.2' },
  });

  it('does not trust proxy headers by default', () => {
    expect(trustProxySetting({})).toBe(false);
    expect(resolveClientIp(req, {})).toBe('10.0.0.1');
  });

  it.each(['', 'false', '0', 'OFF', ' perhaps ', '-1', '1.5'])(
    'treats TRUST_PROXY=%s as disabled',
    (raw) => {
      expect(trustProxySetting({ TRUST_PROXY: raw })).toBe(false);
      expect(resolveClientIp(req, { TRUST_PROXY: raw })).toBe('10.0.0.1');
    },
  );

  it.each(['true', 'on', '1'])('accepts TRUST_PROXY=%s as exactly one trusted hop', (raw) => {
    expect(trustProxySetting({ TRUST_PROXY: raw })).toBe(1);
    expect(resolveClientIp(req, { TRUST_PROXY: raw })).toBe('203.0.113.9');
  });

  it('ignores a spoofed leftmost XFF entry (single trusted hop)', () => {
    const spoofed = makeRequest({
      headers: { 'x-forwarded-for': '198.51.100.66, 203.0.113.9, 10.0.0.2' },
    });
    expect(resolveClientIp(spoofed, { TRUST_PROXY: '1' })).toBe('203.0.113.9');
  });

  it('uses rightmost-minus-trusted-hops for numeric hop counts', () => {
    const multi = makeRequest({
      headers: { 'x-forwarded-for': '198.51.100.66, 203.0.113.9, 10.0.0.2, 10.0.0.3' },
    });
    expect(trustProxySetting({ TRUST_PROXY: '2' })).toBe(2);
    expect(resolveClientIp(multi, { TRUST_PROXY: '2' })).toBe('203.0.113.9');
  });

  it('falls back to the directly connected peer for a short XFF chain', () => {
    const short = makeRequest({
      ip: '10.9.9.9',
      socket: { remoteAddress: '10.9.9.9' } as unknown as Request['socket'],
      headers: { 'x-forwarded-for': '198.51.100.66' },
    });
    expect(resolveClientIp(short, { TRUST_PROXY: '2' })).toBe('10.9.9.9');
  });
});

describe('rate-limit key construction', () => {
  it('creates one independent bucket per dimension and never exposes raw identifiers', () => {
    const req = makeRequest({
      headers: { 'x-forwarded-for': '203.0.113.9' },
      body: { email: 'User@Example.COM', storeSlug: 'secret-store' },
      params: { orderNo: 'GC-20261201-ABCDEF12' },
    });
    const buckets = buildRateLimitKeys(req, RULE, ENV);
    expect(buckets.map((b) => b.dimension)).toEqual(['ip', 'principal', 'endpoint']);
    expect(buckets.every((b) => b.limit === RULE.limit)).toBe(true);
    const serialized = JSON.stringify(buckets);
    for (const raw of [
      '10.0.0.1',
      '203.0.113.9',
      'User@Example.COM',
      'user@example.com',
      'GC-20261201-ABCDEF12',
      'secret-store',
    ]) {
      expect(serialized).not.toContain(raw);
    }
  });

  it('uses an HMAC secret so equal identifiers with different secrets yield different keys', () => {
    const req = makeRequest({ body: { email: 'user@example.com' } });
    const a = buildRateLimitKeys(req, RULE, { RATE_LIMIT_KEY_SECRET: 'a'.repeat(32) })[0].key;
    const b = buildRateLimitKeys(req, RULE, { RATE_LIMIT_KEY_SECRET: 'b'.repeat(32) })[0].key;
    expect(a).not.toBe(b);
  });

  it('fails closed at key construction when the HMAC secret is missing', () => {
    expect(() => buildRateLimitKeys(makeRequest(), RULE, {})).toThrow(
      'RATE_LIMIT_KEY_SECRET_REQUIRED',
    );
  });

  it('respects an explicitly configured per-dimension limit', () => {
    const rule: RateLimitRule = {
      ...RULE,
      dimensionLimits: { ip: 60 },
    };
    const buckets = buildRateLimitKeys(makeRequest(), rule, ENV);
    expect(buckets.find((b) => b.dimension === 'ip')?.limit).toBe(60);
    expect(buckets.find((b) => b.dimension === 'principal')?.limit).toBe(2);
  });
});

describe('RateLimitGuard independent buckets', () => {
  it('allows requests below every bucket limit', async () => {
    const guard = makeGuard(new InMemoryRateLimitStore());
    const req = makeRequest({ body: { email: 'user@example.com' } });
    expect(await guard.canActivate(makeContext(req))).toBe(true);
    expect(await guard.canActivate(makeContext(req))).toBe(true);
  });

  it('consumes every independent bucket on each request', async () => {
    const keys: string[] = [];
    const store: RateLimitStore = {
      consume: async (key) => {
        keys.push(key);
        return { allowed: true, remaining: 1, retryAfterMs: 1000 };
      },
    };
    await makeGuard(store).canActivate(
      makeContext(makeRequest({ body: { email: 'u@example.com' } })),
    );
    expect(keys).toHaveLength(3);
    expect(keys.some((k) => k.includes(':ip:'))).toBe(true);
    expect(keys.some((k) => k.includes(':principal:'))).toBe(true);
    expect(keys.some((k) => k.includes(':endpoint:'))).toBe(true);
    expect(keys.every((k) => !k.includes('u@example.com'))).toBe(true);
  });

  it('returns 429 when rotating principal cannot reset the IP bucket', async () => {
    const rule: RateLimitRule = { ...RULE, dimensions: ['ip', 'principal'] };
    const guard = makeGuard(new InMemoryRateLimitStore(), rule);
    for (let i = 0; i < 2; i += 1) {
      const req = makeRequest({ body: { email: `user${i}@example.com` } });
      expect(await guard.canActivate(makeContext(req))).toBe(true);
    }
    const rotating = makeRequest({ body: { email: 'rotation@example.com' } });
    const error = await guard.canActivate(makeContext(rotating)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('returns 429 when rotating business values cannot reset the IP bucket', async () => {
    const rule: RateLimitRule = {
      ...RULE,
      name: 'public-order-create',
      dimensions: ['ip', 'business'],
    };
    const guard = makeGuard(new InMemoryRateLimitStore(), rule);
    for (let i = 0; i < 2; i += 1) {
      const req = makeRequest({ body: { storeSlug: `store-${i}` } });
      expect(await guard.canActivate(makeContext(req))).toBe(true);
    }
    const rotating = makeRequest({ body: { storeSlug: 'store-rotation' } });
    await expect(guard.canActivate(makeContext(rotating))).rejects.toBeInstanceOf(HttpException);
  });

  it('returns 429 with AUTH_RATE_LIMITED and Retry-After when exhausted', async () => {
    const guard = makeGuard(new InMemoryRateLimitStore());
    const req = makeRequest({ body: { email: 'user@example.com' } });
    const setHeader = vi.fn();
    const context = makeContext(req, { setHeader });
    await guard.canActivate(context);
    await guard.canActivate(context);
    const error = await guard.canActivate(context).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(429);
    expect(JSON.parse(exception.message as string).error.code).toBe('AUTH_RATE_LIMITED');
    expect(setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
    expect(JSON.stringify(exception.getResponse())).not.toContain('user@example.com');
  });

  it('fails closed when a protected endpoint store is unavailable', async () => {
    const broken: RateLimitStore = {
      consume: async () => {
        throw new Error('store down');
      },
    };
    const error = await makeGuard(broken)
      .canActivate(makeContext(makeRequest()))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
  });

  it('fails closed when the HMAC secret is unavailable', async () => {
    const original = process.env.RATE_LIMIT_KEY_SECRET;
    delete process.env.RATE_LIMIT_KEY_SECRET;
    try {
      const guard = makeGuard(new InMemoryRateLimitStore());
      await expect(guard.canActivate(makeContext(makeRequest()))).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    } finally {
      if (original === undefined) delete process.env.RATE_LIMIT_KEY_SECRET;
      else process.env.RATE_LIMIT_KEY_SECRET = original;
    }
  });

  it('does not execute rules for unprotected endpoints', async () => {
    const store: RateLimitStore = {
      consume: async () => {
        throw new Error('must not be called');
      },
    };
    expect(await makeGuard(store, null).canActivate(makeContext(makeRequest()))).toBe(true);
  });
});

describe('RedisRateLimitStore failure path', () => {
  it('uses one atomic eval script and does not expose raw key material', async () => {
    const calls: Array<{ script: string; key: string; windowMs: number; limit: number }> = [];
    const redis: RedisEvalClient = {
      eval: async (script, _numKeys, key, windowMs, limit) => {
        calls.push({ script, key, windowMs, limit });
        return [1, 900000];
      },
    };
    const store = new RedisRateLimitStore(redis);
    const decision: RateLimitDecision = await store.consume('rl:auth-login:ip:abc', 5, 900000);
    expect(decision).toEqual({ allowed: true, remaining: 4, retryAfterMs: 900000 });
    expect(calls).toHaveLength(1);
    expect(calls[0].script).toContain("redis.call('INCR'");
    expect(calls[0].script).toContain("redis.call('PEXPIRE'");
    expect(calls[0].key).toBe('rl:auth-login:ip:abc');
  });

  it('rejects malformed store responses', async () => {
    const redis: RedisEvalClient = { eval: async () => 'unexpected' };
    await expect(new RedisRateLimitStore(redis).consume('k', 5, 1000)).rejects.toThrow(
      'RATE_LIMIT_STORE_INVALID_RESPONSE',
    );
  });

  it('propagates a rejected eval through the guard as fail-closed', async () => {
    const redis: RedisEvalClient = {
      eval: async () => {
        throw new Error('ECONNREFUSED');
      },
    };
    const guard = makeGuard(new RedisRateLimitStore(redis));
    await expect(guard.canActivate(makeContext(makeRequest()))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
