import type { RateLimitDecision, RateLimitStore } from './rate-limit-store';

/** Minimal surface used from ioredis; no connection is created by this module. */
export interface RedisEvalClient {
  eval(
    script: string,
    numKeys: number,
    key: string,
    windowMs: number,
    limit: number,
  ): Promise<unknown>;
}

const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = ARGV[1]
end
return { current, ttl }
`;

/**
 * Redis-backed atomic sliding-window counter using an existing ioredis client.
 * INCR + PEXPIRE happen inside one Lua script, so concurrent callers cannot
 * create a key that never expires.
 */
export class RedisRateLimitStore implements RateLimitStore {
  constructor(private readonly redis: RedisEvalClient) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const result = await this.redis.eval(CONSUME_SCRIPT, 1, key, windowMs, limit);
    if (!Array.isArray(result) || result.length < 2) {
      throw new Error('RATE_LIMIT_STORE_INVALID_RESPONSE');
    }
    const count = Number(result[0]);
    const ttl = Number(result[1]);
    if (!Number.isFinite(count) || !Number.isFinite(ttl)) {
      throw new Error('RATE_LIMIT_STORE_INVALID_RESPONSE');
    }
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterMs: Math.max(0, ttl),
    };
  }
}
