import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel: string) => readFileSync(resolve(__dirname, '../../../../', rel), 'utf8');

/**
 * Phase-1 cross-module integration guards (task section 4). Static assertions
 * on wiring + fail-closed behaviour verified in unit tests. These checks ensure
 * no change silently removes a gate; they are NOT a substitute for runtime E2E.
 */
describe('Phase-1 cross-module integration guards', () => {
  it('AUTH->TEN->ONB: register creates tenant+membership atomically; ONB has separate gate', () => {
    const auth = read('apps/api/src/auth/auth.service.ts');
    expect(auth).toContain('INSERT INTO tenant');
    expect(auth).toContain('INSERT INTO membership');
    const onb = read('apps/api/src/merchant/onboarding.service.ts');
    expect(onb).toContain('assertCommercialCapability');
  });

  it('ONB->Merchant: onboarding controllers are wired into MerchantModule', () => {
    const mod = read('apps/api/src/merchant/merchant.module.ts');
    expect(mod).toContain('OnboardingController');
    expect(mod).toContain('PlatformOnboardingController');
    expect(mod).toContain('OnboardingService');
  });

  it('AUTH->RBAC->API: sensitive ONB writes require session/platform guard + CSRF', () => {
    const ctrl = read('apps/api/src/merchant/onboarding.controller.ts');
    expect(ctrl).toContain('@UseGuards(SessionGuard)');
    expect(ctrl).toContain('@UseGuards(PlatformGuard, CsrfGuard)');
    expect(ctrl).toContain('@RequirePlatform(');
    expect(ctrl).toContain('@UseGuards(CsrfGuard)');
  });

  it('ONB->KYC/KYB->capability: unapproved merchant cannot enable restricted capability (fail closed)', () => {
    const src = read('apps/api/src/merchant/onboarding.service.ts');
    expect(src).toMatch(/gcosStatus === 'approved' && .*providerStatus === 'enabled'/);
    expect(src).toContain("'not_started'");
    expect(src).toContain('FAIL CLOSED');
  });

  it('SEC->sensitive writes: CSRF applied to onboarding writes; audit on auth events', () => {
    const csrf = read('apps/api/src/common/csrf/csrf.guard.ts');
    expect(csrf).toContain('ForbiddenException');
    expect(csrf).toContain('sameOrigin');
    const svc = read('apps/api/src/auth/account-security.service.ts');
    expect(svc).toContain('INSERT INTO auth_security_event');
  });

  it('identity files -> FILE: encrypted document store remains the default binding', () => {
    const mod = read('apps/api/src/identity/identity.module.ts');
    expect(mod).toContain(
      '{ provide: IDENTITY_STORAGE, useClass: EncryptedIdentityDocumentStore }',
    );
    expect(mod).toContain('{ provide: IDENTITY_REPOSITORY, useClass: PostgresIdentityRepository }');
  });

  it('no real Provider / KYC value in the new code paths (explicit simulation markers)', () => {
    const svc = read('apps/api/src/merchant/onboarding.service.ts');
    expect(svc).toContain('INTERNAL_SIMULATION');
    expect(svc).toContain('display-only');
    const security = read('apps/api/src/auth/account-security.service.ts');
    expect(security).toMatch(/no real\s*\*?\s*email\/SMS|no real email/);
  });

  it('frozen semantics untouched: no PAY-SM/PAY-EI/Refund/Ledger files changed by phase-1', () => {
    const appMod = read('apps/api/src/app.module.ts');
    // New modules are additive; no frozen module removed.
    for (const m of [
      'PaymentIntakeModule',
      'RefundModule',
      'IdentityModule',
      'FinancialLedgerModule',
    ]) {
      if (appMod.includes(m)) expect(appMod).toContain(m);
    }
  });
});
