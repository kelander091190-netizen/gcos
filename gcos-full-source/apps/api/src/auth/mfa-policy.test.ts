import { describe, expect, it } from 'vitest';
import { MfaPolicyService, HIGH_RISK_OPERATIONS } from './mfa-policy';

class FakeSecurity {
  enabled = new Set<string>();
  validCodes = new Set<string>(['123456', 'REC-CODE']);
  attempts: string[] = [];
  async hasEnabledMfa(userId: string) {
    return this.enabled.has(userId);
  }
  async verifyMfaFactor(_userId: string, code: string) {
    this.attempts.push(code);
    return this.validCodes.has(code);
  }
}

describe('Phase 6 D-4 MFA policy', () => {
  const security = new FakeSecurity();
  const policy = new MfaPolicyService(security as never);

  it('forces only real high-privilege DB roles (Phase17 P1 / RISK-03)', () => {
    // Real platform_role_name enum (0007:30): OWNER/ADMIN/SUPPORT/VIEWER
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_OWNER')).toBe(true);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_ADMIN')).toBe(true);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_SUPPORT')).toBe(false);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_VIEWER')).toBe(false);
    // Real membership_role enum (0001:51): OWNER/STAFF/FINANCE
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_OWNER')).toBe(true);
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_STAFF')).toBe(false);
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_FINANCE')).toBe(false);
    // Non-existent legacy roles must never be treated as forced (role空档 closure).
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_FINANCE')).toBe(false);
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_ADMIN')).toBe(false);
  });

  it('denies forced roles without enrollment and allows enrolled roles', async () => {
    await expect(
      policy.assertEnrollment('MERCHANT', 'MERCHANT_OWNER', 'u1', 'r1'),
    ).rejects.toThrow();
    security.enabled.add('u1');
    await expect(
      policy.assertEnrollment('MERCHANT', 'MERCHANT_OWNER', 'u1', 'r2'),
    ).resolves.toBeUndefined();
  });

  it('requires step-up for high-risk operations and rejects invalid codes', async () => {
    expect(HIGH_RISK_OPERATIONS).toContain('account_closure');
    await expect(policy.assertStepUp('u1', undefined, 'account_closure', 'r3')).rejects.toThrow();
    await expect(policy.assertStepUp('u1', '999999', 'account_closure', 'r4')).rejects.toThrow();
    await expect(
      policy.assertStepUp('u1', '123456', 'account_closure', 'r5'),
    ).resolves.toBeUndefined();
  });
});
