import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  HIGH_RISK_OPERATION_POLICIES,
  highRiskPolicyFor,
} from '../auth/high-risk-operation.registry';
import { HIGH_RISK_OPERATIONS } from '../auth/mfa-policy';
import { readMfaEnforcementMode } from '../auth/mfa-enforcement-mode';

const root = path.resolve(process.cwd(), '../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('merchant_review_decision consistency across registry / policy / controller', () => {
  it('declares the operation once and consistently in policy and registry', () => {
    expect(HIGH_RISK_OPERATIONS.filter((op) => op === 'merchant_review_decision')).toHaveLength(1);
    const policy = highRiskPolicyFor('merchant_review_decision');
    expect(policy.requiredPermission).toBe('platform:merchant:suspend');
    expect(policy.scope).toBe('PLATFORM');
    expect(policy.tenantScope).toBe('CROSS_TENANT');
    expect(
      HIGH_RISK_OPERATION_POLICIES.filter((p) => p.operation === 'merchant_review_decision'),
    ).toHaveLength(1);
    expect(policy.bindings[0]).toMatchObject({
      file: 'platform/platform-operations.controller.ts',
      method: 'decideMerchantReview',
      status: 'ENFORCED',
    });
  });

  it('the controller carries the same step-up decorator and permission bit', () => {
    const controller = read('apps/api/src/platform/platform-operations.controller.ts');
    expect(controller).toContain(
      "@RequireHighRiskStepUp('merchant_review_decision')",
    );
    const block = controller.slice(
      controller.indexOf("@RequireHighRiskStepUp('merchant_review_decision')"),
      controller.indexOf('decideMerchantReview('),
    );
    expect(block).toContain("@RequirePlatform('platform:merchant:suspend')");
  });

  it('MFA commercial enforcement stays shadow by default (never auto-enforce)', () => {
    // No explicit MFA_ENFORCEMENT_MODE + internal/development env => shadow.
    expect(readMfaEnforcementMode({ NODE_ENV: 'development' })).toBe('shadow');
    expect(readMfaEnforcementMode({})).toBe('shadow');
    // The high-risk ticket gate is deliberately independent of that mode, but
    // the commercial MFA gate must not silently switch to enforce internally.
    const source = read('apps/api/src/auth/mfa-enforcement-mode.ts');
    expect(source).toContain("return deployment === 'production' || deployment === 'preproduction' ? 'enforce' : 'shadow'");
  });
});
