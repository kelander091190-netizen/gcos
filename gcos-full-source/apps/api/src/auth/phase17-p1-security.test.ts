import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MfaPolicyService } from './mfa-policy';
import { MerchantProviderAccountService } from '../providers/merchant-provider-account.service';

const root = path.resolve(__dirname, '../../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

class FakeSecurity {
  async hasEnabledMfa() {
    return true;
  }
  async verifyMfaFactor() {
    return true;
  }
}

describe('Phase 17 P1 / RISK-03: MFA forced roles match real DB enums', () => {
  const policy = new MfaPolicyService(new FakeSecurity() as never);
  it('uses only roles present in membership_role / platform_role_name', () => {
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_OWNER')).toBe(true);
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_STAFF')).toBe(false);
    expect(policy.requiresMfa('MERCHANT', 'MERCHANT_FINANCE')).toBe(false);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_OWNER')).toBe(true);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_ADMIN')).toBe(true);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_SUPPORT')).toBe(false);
    expect(policy.requiresMfa('PLATFORM', 'PLATFORM_VIEWER')).toBe(false);
  });
  it('source no longer references non-existent legacy roles', () => {
    const src = read('apps/api/src/auth/mfa-policy.ts');
    expect(src).not.toContain("'MERCHANT_ADMIN'");
    expect(src).not.toContain("'PLATFORM_FINANCE'");
    expect(src).not.toContain("'PLATFORM_POLICY_APPROVER'");
  });
});

describe('Phase 17 P1 / RISK-05: Provider authoritative state is server-controlled', () => {
  it('overwrites client-supplied verification/payment/payout status with fail-closed defaults', async () => {
    const stored: Record<string, unknown> = {};
    const store = {
      upsertMerchantAccount: async (input: Record<string, unknown>) => {
        Object.assign(stored, input);
        return input;
      },
    };
    const registry = {
      getAdapter: () => ({ getCapabilities: () => ({}) }),
      resolveForCapability: async () => {
        throw new Error('not configured');
      },
    };
    const svc = new MerchantProviderAccountService(store as never, registry as never);
    await svc.upsertAccount({
      tenantId: 'tenant-1',
      actorId: 'actor-1',
      providerId: 'airwallex',
      providerAccountId: 'acct-1',
      gcosMerchantId: 'merchant-1',
      legalEntityType: 'MAINLAND_CHINA_COMPANY',
      countryCode: 'CN',
      // Malicious client attempts to self-declare verified/active:
      verificationStatus: 'VERIFIED',
      paymentActivationStatus: 'ACTIVE',
      payoutEligibilityStatus: 'ELIGIBLE',
      onboardingStatus: 'COMPLETED',
      providerLastVerifiedAt: '2026-01-01T00:00:00Z',
    } as never);
    expect(stored.verificationStatus).toBe('UNKNOWN');
    expect(stored.paymentActivationStatus).toBe('NOT_CONFIGURED');
    expect(stored.payoutEligibilityStatus).toBe('NOT_CONFIGURED');
    expect(stored.onboardingStatus).toBe('PENDING_PROVIDER_CONFIRMATION');
    expect(stored.providerLastVerifiedAt).toBeNull();
    expect(stored.providerStatusSource).toBe('PROVIDER_SUBMISSION_UNVERIFIED');
  });

  it('provider account write routes are OWNER-only', () => {
    const ctrl = read('apps/api/src/providers/merchant-provider-account.controller.ts');
    const ownerOnly = (ctrl.match(/@MerchantOwnerOnly\(\)/g) ?? []).length;
    expect(ownerOnly).toBeGreaterThanOrEqual(2);
    expect(ctrl).toContain('@UseGuards(MerchantRoleGuard)');
  });
});

describe('Phase 17 P1 / RISK-06 + RISK-08: permission bits and tenant scope', () => {
  it('onboarding routes use permission bits that exist in the frozen DB matrix', () => {
    const ctrl = read('apps/api/src/merchant/onboarding.controller.ts');
    expect(ctrl).toContain("@RequirePlatform('platform:merchant:suspend')");
    expect(ctrl).toContain("@RequirePlatform('platform:audit:read')");
    expect(ctrl).not.toContain("@RequirePlatform('platform:merchant:review')");
    expect(ctrl).not.toContain("@RequirePlatform('platform:provider:status')");
    const dbMatrix = read('infrastructure/db/0007_platform_admin.sql');
    expect(dbMatrix).toContain("'platform:merchant:suspend'");
    expect(dbMatrix).toContain("'platform:audit:read'");
  });

  it('platform refund list rejects tenantId outside visible merchant scope', () => {
    const ctrl = read('apps/api/src/refund/platform-refund.controller.ts');
    expect(ctrl).toContain('REFUND_FORBIDDEN');
    expect(ctrl).toContain('visibleTenantIds.includes(tenantId)');
  });

  it('step-up is attached to a real handler', () => {
    const ctrl = read('apps/api/src/identity/account-lifecycle.controller.ts');
    expect(ctrl).toContain("@RequireMfaStepUp('legal_hold_release')");
  });
});
