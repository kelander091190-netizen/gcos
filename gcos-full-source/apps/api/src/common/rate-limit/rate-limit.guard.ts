import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { apiError } from '../api-error';
import {
  buildRateLimitKeys,
  contextToRequest,
  RATE_LIMIT_RULE_KEY,
  type RateLimitRule,
} from './rate-limit-rule';
import { RATE_LIMIT_STORE, type RateLimitDecision, type RateLimitStore } from './rate-limit-tokens';

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<RateLimitRule | undefined>(RATE_LIMIT_RULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rule) return true;

    const req = contextToRequest(context);
    let buckets;
    try {
      // Any failure here (for example a missing HMAC secret) must fail closed.
      buckets = buildRateLimitKeys(req, rule);
    } catch {
      this.logger.error(`Rate-limit key construction failed for endpoint ${rule.name}`);
      if (rule.failClosed) {
        throw new ServiceUnavailableException('RATE_LIMIT_UNAVAILABLE');
      }
      return true;
    }

    let limited: RateLimitDecision | undefined;
    try {
      // Consume ALL independent buckets even after one is exhausted, so an
      // attacker cannot keep other dimensions artificially cold.
      for (const bucket of buckets) {
        const decision = await this.store.consume(bucket.key, bucket.limit, bucket.windowMs);
        if (!decision.allowed && limited === undefined) {
          limited = decision;
        }
      }
    } catch {
      // Never log raw request data or store errors that may contain secrets.
      this.logger.error(`Rate-limit store unavailable for endpoint ${rule.name}`);
      if (rule.failClosed) {
        throw new ServiceUnavailableException('RATE_LIMIT_UNAVAILABLE');
      }
      return true;
    }

    if (limited === undefined) return true;

    const retryAfter = Math.max(1, Math.ceil(limited.retryAfterMs / 1000));
    const res = context.switchToHttp().getResponse<{
      setHeader?: (name: string, value: string | number) => unknown;
    }>();
    res.setHeader?.('Retry-After', String(retryAfter));
    throw new HttpException(
      JSON.stringify(
        apiError('AUTH_RATE_LIMITED', 'Too many requests', req.requestId ?? 'unknown'),
      ),
      429,
    );
  }
}
