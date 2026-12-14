import { SetMetadata, type ExecutionContext } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { Request } from 'express';
import { normalizeEmail } from '../../auth/crypto';

export const RATE_LIMIT_RULE_KEY = 'gcos:rate-limit-rule';
export const RATE_LIMIT_KEY_SECRET_ENV_KEY = 'RATE_LIMIT_KEY_SECRET';

export type RateLimitDimension = 'ip' | 'principal' | 'endpoint' | 'business';

export interface RateLimitRule {
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
  readonly dimensions: readonly RateLimitDimension[];
  /** Auth/payment endpoints fail closed when the shared store is unavailable. */
  readonly failClosed: boolean;
  /**
   * Optional per-dimension thresholds. Defaults to `limit`. This exists so a
   * high-NAT deployment can tune the IP bucket without weakening the other
   * dimensions; no threshold is changed implicitly.
   */
  readonly dimensionLimits?: Partial<Record<RateLimitDimension, number>>;
}

export interface RateLimitBucket {
  readonly dimension: RateLimitDimension;
  readonly key: string;
  readonly limit: number;
  readonly windowMs: number;
}

export function RateLimit(rule: RateLimitRule): MethodDecorator {
  return SetMetadata(RATE_LIMIT_RULE_KEY, rule);
}

/**
 * HMAC secret for rate-limit keys. Missing/short secrets fail closed at startup
 * instead of falling back to an unsalted or process-local digest.
 */
export function requireRateLimitKeySecret(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env[RATE_LIMIT_KEY_SECRET_ENV_KEY];
  if (typeof raw !== 'string' || raw.trim().length < 16) {
    throw new Error('RATE_LIMIT_KEY_SECRET_REQUIRED');
  }
  return raw;
}

export function trustProxySetting(env: NodeJS.ProcessEnv = process.env): false | number {
  const raw = typeof env.TRUST_PROXY === 'string' ? env.TRUST_PROXY.trim().toLowerCase() : '';
  if (raw === '' || raw === 'false' || raw === '0' || raw === 'off') return false;
  // `true` means exactly one trusted edge proxy, never "trust every hop".
  if (raw === 'true' || raw === 'on') return 1;
  const hops = Number(raw);
  return Number.isInteger(hops) && hops > 0 ? hops : false;
}

/**
 * Resolve the client IP from the right, skipping exactly the configured number
 * of trusted proxy hops. A spoofed leftmost X-Forwarded-For entry is therefore
 * ignored. When trust is disabled, only Express's socket-derived `req.ip` is
 * used. No raw IP is placed into a Redis key by this function.
 */
export function resolveClientIp(
  req: Request,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const hops = trustProxySetting(env);
  if (hops === false) {
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const chain = typeof raw === 'string'
    ? raw.split(',').map((part) => part.trim()).filter((part) => part.length > 0)
    : [];
  const clientIndex = chain.length - hops - 1;
  if (clientIndex >= 0 && chain[clientIndex]) {
    return chain[clientIndex];
  }
  // A short/malformed chain must not fall back to a potentially spoofed
  // proxy-derived req.ip; the directly connected peer is the safe choice.
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function digest(value: string, env: NodeJS.ProcessEnv): string {
  return createHmac('sha256', requireRateLimitKeySecret(env)).update(value).digest('hex');
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function businessValue(req: Request): string {
  const params = (req.params ?? {}) as Record<string, unknown>;
  const body = (req.body ?? {}) as Record<string, unknown>;
  return (
    readString(params.orderNo) ??
    readString(params.slug) ??
    readString(body.storeSlug) ??
    readString(body.productId) ??
    'unspecified'
  );
}

function principalValue(req: Request): string | undefined {
  const body = (req.body ?? {}) as Record<string, unknown>;
  // Guards run before ValidationPipe, so read the raw body defensively.
  // Access tokens are deliberately NOT used as a dimension.
  const email = readString(body.email) ?? readString(body.buyerEmail);
  return email ? normalizeEmail(email) : undefined;
}

function resolveDimensionLimit(rule: RateLimitRule, dimension: RateLimitDimension): number {
  const raw = rule.dimensionLimits?.[dimension] ?? rule.limit;
  if (!Number.isInteger(raw) || raw <= 0) {
    throw new Error(`RATE_LIMIT_INVALID_DIMENSION_LIMIT:${dimension}`);
  }
  return raw;
}

/**
 * Build one independent bucket per dimension. The guard consumes every bucket
 * and rejects the request if ANY bucket is exhausted (OR semantics). This
 * prevents rotating one dimension (email, slug, orderNo) from resetting the
 * counters of the other dimensions.
 */
export function buildRateLimitKeys(
  req: Request,
  rule: RateLimitRule,
  env: NodeJS.ProcessEnv = process.env,
): RateLimitBucket[] {
  const buckets: RateLimitBucket[] = [];
  const seen = new Set<string>();

  const add = (dimension: RateLimitDimension, value: string): void => {
    const key = `rl:${rule.name}:${dimension}:${digest(value, env)}`;
    if (seen.has(key)) return;
    seen.add(key);
    buckets.push({
      dimension,
      key,
      limit: resolveDimensionLimit(rule, dimension),
      windowMs: rule.windowMs,
    });
  };

  for (const dimension of rule.dimensions) {
    switch (dimension) {
      case 'ip':
        add('ip', resolveClientIp(req, env));
        break;
      case 'principal':
        add('principal', principalValue(req) ?? 'missing');
        break;
      case 'endpoint':
        add('endpoint', rule.name);
        break;
      case 'business':
        add('business', businessValue(req));
        break;
    }
  }
  return buckets;
}

export function contextToRequest(context: ExecutionContext): Request {
  return context.switchToHttp().getRequest<Request>();
}
