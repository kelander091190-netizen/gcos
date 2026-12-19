import { describe, expect, it } from 'vitest';
import {
  ProviderOnboardingAuthorization,
  type OnboardingAuthorizationState,
} from './provider-onboarding-authorization';
import { MOCK_PROVIDER_ID } from './mock-sandbox-capability.model';

/**
 * PAY-013 STATUS CHANGE evidence: from a BLOCKED_AUTH stub that always denies
 * to an explicit, auditable, real-capability authorization policy.
 * Real provider ids and LIVE stay fail-closed in every case.
 */
const ACTOR = '01J00000000000000000000001';
const NOW = '2026-12-19T00:00:00.000Z';

describe('PAY-013 provider onboarding authorization policy', () => {
  it('defaults to PENDING and denies everything before any decision', () => {
    const policy = new ProviderOnboardingAuthorization();
    const state: OnboardingAuthorizationState = policy.state(MOCK_PROVIDER_ID, 'SANDBOX');
    expect(state).toBe('PENDING_FOUNDER_AUTHORIZATION');
    expect(policy.evaluate({ providerId: MOCK_PROVIDER_ID, environment: 'SANDBOX', capability: 'PAYMENT' })).toMatchObject({
      allowed: false,
      code: 'PENDING_FOUNDER_AUTHORIZATION',
    });
  });

  it('grants a REAL internal-sandbox capability only for MOCK_ONLY/SANDBOX', () => {
    const policy = new ProviderOnboardingAuthorization();
    const grant = policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'internal integration acceptance',
      nowIso: NOW,
    });
    expect(grant).toMatchObject({ applied: true, code: 'AUTHORIZED' });

    // This is a REAL capability: after authorization the decision flips.
    const decision = policy.evaluate({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      capability: 'PAYMENT',
    });
    expect(decision).toMatchObject({
      allowed: true,
      code: 'AUTHORIZED_INTERNAL_SANDBOX',
      factMode: 'INTERNAL_SIMULATION',
    });
    expect(decision.reason).toMatch(/no real funds/i);
  });

  it('keeps real providers fail-closed even if authorization is attempted', () => {
    const policy = new ProviderOnboardingAuthorization();
    const attempt = policy.authorizeInternalSandbox({
      providerId: 'airwallex',
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'attempt real provider',
    });
    expect(attempt).toMatchObject({ applied: false, code: 'REAL_PROVIDER_FORBIDDEN' });
    expect(policy.evaluate({ providerId: 'airwallex', environment: 'SANDBOX', capability: 'PAYMENT' })).toMatchObject({
      allowed: false,
      code: 'PENDING_FOUNDER_AUTHORIZATION',
    });
  });

  it('hard-blocks LIVE environment and refuses LIVE authorization', () => {
    const policy = new ProviderOnboardingAuthorization();
    expect(policy.state(MOCK_PROVIDER_ID, 'LIVE')).toBe('LIVE_BLOCKED');
    expect(policy.evaluate({ providerId: MOCK_PROVIDER_ID, environment: 'LIVE', capability: 'PAYMENT' })).toMatchObject({
      allowed: false,
      code: 'LIVE_BLOCKED',
    });
    expect(policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'LIVE',
      actorId: ACTOR,
      reason: 'try live',
    })).toMatchObject({ applied: false, code: 'LIVE_FORBIDDEN' });
  });

  it('does not let authorization override a capability that is not eligible', () => {
    const policy = new ProviderOnboardingAuthorization();
    policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'internal acceptance',
    });
    // REFUND is DISABLED in the mock/sandbox model; PAYOUT unsupported.
    expect(policy.evaluate({ providerId: MOCK_PROVIDER_ID, environment: 'SANDBOX', capability: 'REFUND' })).toMatchObject({
      allowed: false,
      code: 'CAPABILITY_NOT_ELIGIBLE',
    });
  });

  it('is closeable: revoke immediately flips the decision back to deny', () => {
    const policy = new ProviderOnboardingAuthorization();
    policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'internal acceptance',
    });
    expect(policy.evaluate({ providerId: MOCK_PROVIDER_ID, environment: 'SANDBOX', capability: 'PAYMENT' }).allowed).toBe(true);

    const revoke = policy.revoke({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'incident containment',
    });
    expect(revoke).toMatchObject({ applied: true, state: 'REVOKED' });
    expect(policy.evaluate({ providerId: MOCK_PROVIDER_ID, environment: 'SANDBOX', capability: 'PAYMENT' })).toMatchObject({
      allowed: false,
      code: 'REVOKED',
    });
  });

  it('is auditable: every transition is appended and immutable via the view', () => {
    const policy = new ProviderOnboardingAuthorization();
    policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'first grant',
      nowIso: NOW,
    });
    policy.revoke({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'second revoke',
      nowIso: NOW,
    });
    const trail = policy.auditTrail();
    expect(trail).toHaveLength(2);
    expect(trail[0]).toMatchObject({ fromState: 'PENDING_FOUNDER_AUTHORIZATION', toState: 'INTERNAL_SANDBOX_AUTHORIZED', actorId: ACTOR });
    expect(trail[1]).toMatchObject({ fromState: 'INTERNAL_SANDBOX_AUTHORIZED', toState: 'REVOKED' });
    // Mutating the returned copy must not change the internal audit log.
    (trail[0] as { reason: string }).reason = 'tampered';
    expect(policy.auditTrail()[0].reason).toBe('first grant');
  });

  it('requires a reason for authorization', () => {
    const policy = new ProviderOnboardingAuthorization();
    expect(policy.authorizeInternalSandbox({
      providerId: MOCK_PROVIDER_ID,
      environment: 'SANDBOX',
      actorId: ACTOR,
      reason: 'x',
    })).toMatchObject({ applied: false, code: 'REASON_REQUIRED' });
  });
});
