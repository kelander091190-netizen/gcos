import { describe, it, expect } from 'vitest';
import { PlatformAuthController } from './platform-auth.controller';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_RULE_KEY } from '../common/rate-limit/rate-limit-rule';

const GUARDS_METADATA = '__guards__';

function method(name: string): object {
  return (PlatformAuthController.prototype as unknown as Record<string, object>)[name];
}

describe('Platform MFA factor-verification endpoints are rate limited', () => {
  for (const name of ['confirmPlatformMfa', 'challengeStepUp']) {
    it(`${name} has RateLimitGuard and a fail-closed rule`, () => {
      const target = method(name);
      const guards = (Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as unknown[];
      expect(guards).toContain(RateLimitGuard);

      const rule = Reflect.getMetadata(RATE_LIMIT_RULE_KEY, target) as
        | { name: string; limit: number; windowMs: number; failClosed: boolean }
        | undefined;
      expect(rule).toMatchObject({
        name: expect.stringContaining('platform-mfa'),
        limit: expect.any(Number),
        windowMs: expect.any(Number),
        failClosed: true,
      });
    });
  }
});
