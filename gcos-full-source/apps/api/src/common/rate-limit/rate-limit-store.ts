export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision>;
}

interface Bucket {
  count: number;
  expiresAt: number;
}

/** Deterministic in-process store for offline unit tests ONLY. */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly now: () => number = Date.now) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const current = this.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.expiresAt <= current) {
      this.buckets.set(key, { count: 1, expiresAt: current + windowMs });
      return { allowed: 1 <= limit, remaining: Math.max(0, limit - 1), retryAfterMs: windowMs };
    }
    existing.count += 1;
    const retryAfterMs = Math.max(0, existing.expiresAt - current);
    return {
      allowed: existing.count <= limit,
      remaining: Math.max(0, limit - existing.count),
      retryAfterMs,
    };
  }
}
