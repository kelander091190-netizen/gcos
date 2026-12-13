import { describe, expect, it } from 'vitest';
import {
  SUBSCRIPTION_EVENTS,
  SUBSCRIPTION_STATES,
  applyPlanChange,
  applyRenewal,
  evaluateEntitlement,
  previewPlanChange,
  transitionSubscription,
  type PlanSnapshot,
  type Subscription,
} from './subscription';
import { InMemorySubscriptionRepository } from './subscription.repository';
import { SubscriptionService } from './subscription.service';

const basePlan: PlanSnapshot = {
  planId: 'core',
  version: 'v1',
  features: ['STORE_BUILDER'],
  entitlements: ['W3_PUBLISH', 'ADVANCED_REPORTS'],
  usageLimits: { FILE_STORAGE_MB: 100, API_CALLS: 1000 },
  allowPause: true,
  allowDowngrade: true,
};

const AT = '2026-12-21T00:00:00.000Z';
const NEXT_END = '2027-01-31T23:59:59.000Z';

function renewing(): Subscription {
  return {
    id: 'SUB_D1',
    tenantId: 'TENANT_D1',
    plan: basePlan,
    state: 'RENEWING',
    effectiveFrom: '2026-12-01T00:00:00.000Z',
    expiresAt: '2026-12-31T23:59:59.000Z',
    history: [
      {
        at: '2026-12-20T00:00:00.000Z',
        event: 'RENEW_START',
        from: 'ACTIVE',
        to: 'RENEWING',
      },
    ],
  };
}

function active(): Subscription {
  return {
    ...renewing(),
    state: 'ACTIVE',
    history: [],
  };
}

const renewalBase = {
  event: 'RENEW_SUCCEEDED' as const,
  billingPeriodKey: '2027-01',
  at: AT,
  nextExpiresAt: NEXT_END,
};

describe('Phase33 subscription lifecycle extension', () => {
  it('keeps the original five states and five events while adding new ones', () => {
    for (const state of ['TRIALING', 'ACTIVE', 'PAUSED', 'EXPIRED', 'CANCELED'] as const) {
      expect(SUBSCRIPTION_STATES).toContain(state);
    }
    for (const state of ['RENEWING', 'PAST_DUE', 'GRACE_PERIOD'] as const) {
      expect(SUBSCRIPTION_STATES).toContain(state);
    }
    for (const event of ['ACTIVATE', 'PAUSE', 'RESUME', 'CANCEL', 'EXPIRE'] as const) {
      expect(SUBSCRIPTION_EVENTS).toContain(event);
    }
    for (const event of [
      'RENEW_START',
      'RENEW_SUCCEEDED',
      'RENEW_FAILED',
      'ENTER_GRACE',
      'SUSPEND',
      'RESUME_FROM_GRACE',
      'UPGRADE',
      'DOWNGRADE',
    ] as const) {
      expect(SUBSCRIPTION_EVENTS).toContain(event);
    }
  });

  it('1. applies a normal renewal once and grants the next period', () => {
    const out = applyRenewal({ ...renewalBase, subscription: renewing(), eventKey: 'EVT_1' });
    expect(out.status).toBe('APPLIED');
    expect(out.code).toBe('RENEWAL_APPLIED');
    expect(out.subscription.state).toBe('ACTIVE');
    expect(out.subscription.billingPeriodKey).toBe('2027-01');
    expect(out.subscription.expiresAt).toBe(NEXT_END);
    expect(out.subscription.history).toHaveLength(2);
    expect(out.subscription.history[1]).toEqual({
      at: AT,
      event: 'RENEW_SUCCEEDED',
      from: 'RENEWING',
      to: 'ACTIVE',
    });
    expect(out.subscription.appliedRenewalKeys).toEqual(['EVT_1']);
    expect(out.mode).toBe('INTERNAL_SIMULATION');
    expect(evaluateEntitlement(out.subscription, 'W3_PUBLISH', AT).allowed).toBe(true);
  });

  it('2. ignores a redelivered RENEW_SUCCEEDED event without re-granting', () => {
    const first = applyRenewal({ ...renewalBase, subscription: renewing(), eventKey: 'EVT_2' });
    const duplicate = applyRenewal({
      ...renewalBase,
      subscription: first.subscription,
      eventKey: 'EVT_2',
      at: '2026-12-21T03:00:00.000Z',
    });
    expect(duplicate.status).toBe('DUPLICATE_IGNORED');
    expect(duplicate.code).toBe('DUPLICATE_EVENT');
    expect(duplicate.subscription).toBe(first.subscription);
    expect(duplicate.subscription.history).toHaveLength(2);
    expect(duplicate.subscription.expiresAt).toBe(NEXT_END);
  });

  it('3. ignores a different event key for the same billing period', () => {
    const first = applyRenewal({ ...renewalBase, subscription: renewing(), eventKey: 'EVT_3A' });
    const samePeriod = applyRenewal({
      ...renewalBase,
      subscription: first.subscription,
      eventKey: 'EVT_3B',
    });
    expect(samePeriod.status).toBe('DUPLICATE_IGNORED');
    expect(samePeriod.code).toBe('DUPLICATE_PERIOD');
    expect(samePeriod.subscription.history).toHaveLength(2);

    const stale = applyRenewal({
      ...renewalBase,
      subscription: first.subscription,
      eventKey: 'EVT_3C',
      billingPeriodKey: '2026-12',
    });
    expect(stale.code).toBe('STALE_PERIOD');

    const invalid = applyRenewal({
      ...renewalBase,
      subscription: renewing(),
      eventKey: '',
    });
    expect(invalid.code).toBe('INVALID_INPUT');
  });

  it('4. moves RENEWING to PAST_DUE on renewal failure and denies access', () => {
    const failed = applyRenewal({
      subscription: renewing(),
      event: 'RENEW_FAILED',
      eventKey: 'EVT_FAIL',
      billingPeriodKey: '2027-01',
      at: AT,
    });
    expect(failed.status).toBe('APPLIED');
    expect(failed.subscription.state).toBe('PAST_DUE');
    expect(failed.subscription.history).toHaveLength(2);
    expect(evaluateEntitlement(failed.subscription, 'W3_PUBLISH', AT).code).toBe('PAST_DUE');

    const duplicateFail = applyRenewal({
      subscription: failed.subscription,
      event: 'RENEW_FAILED',
      eventKey: 'EVT_FAIL',
      billingPeriodKey: '2027-01',
      at: '2026-12-21T01:00:00.000Z',
    });
    expect(duplicateFail.code).toBe('DUPLICATE_EVENT');
    expect(duplicateFail.subscription.history).toHaveLength(2);
  });

  it('5. enters grace period with temporary backend-authoritative access', () => {
    const failed = applyRenewal({
      subscription: renewing(),
      event: 'RENEW_FAILED',
      eventKey: 'EVT_FAIL_5',
      billingPeriodKey: '2027-01',
      at: AT,
    });
    const grace = transitionSubscription(
      failed.subscription,
      'ENTER_GRACE',
      '2026-12-22T00:00:00.000Z',
    );
    expect(grace?.state).toBe('GRACE_PERIOD');
    expect(grace?.history).toHaveLength(3);
    const decision = evaluateEntitlement(grace!, 'W3_PUBLISH', '2026-12-22T00:00:00.000Z');
    expect(decision.allowed).toBe(true);
    expect(decision.accessSource).toBe('GRACE_PERIOD');
  });

  it('6. resumes from grace and suspends access via SUSPEND', () => {
    const failed = applyRenewal({
      subscription: renewing(),
      event: 'RENEW_FAILED',
      eventKey: 'EVT_FAIL_6',
      billingPeriodKey: '2027-01',
      at: AT,
    });
    const grace = transitionSubscription(
      failed.subscription,
      'ENTER_GRACE',
      '2026-12-22T00:00:00.000Z',
    )!;
    const resumed = transitionSubscription(grace, 'RESUME_FROM_GRACE', '2026-12-23T00:00:00.000Z');
    expect(resumed?.state).toBe('ACTIVE');
    expect(
      evaluateEntitlement(resumed!, 'W3_PUBLISH', '2026-12-23T00:00:00.000Z').accessSource,
    ).toBeUndefined();

    const suspended = transitionSubscription(grace, 'SUSPEND', '2026-12-23T00:00:00.000Z');
    expect(suspended?.state).toBe('PAUSED');
    expect(evaluateEntitlement(suspended!, 'W3_PUBLISH', '2026-12-23T00:00:00.000Z').code).toBe(
      'INACTIVE_SUBSCRIPTION',
    );
    expect(suspended?.history).toHaveLength(grace.history.length + 1);
  });

  it('rejects illegal jumps and renewal events from a non-renewing state', () => {
    const current = active();
    expect(transitionSubscription(current, 'RESUME_FROM_GRACE', AT)).toBeNull();
    expect(transitionSubscription(current, 'ENTER_GRACE', AT)).toBeNull();
    expect(
      applyRenewal({ ...renewalBase, subscription: current, eventKey: 'EVT_ILLEGAL' }).code,
    ).toBe('ILLEGAL_TRANSITION');
    const expired = transitionSubscription(current, 'EXPIRE', AT);
    expect(transitionSubscription(expired!, 'RESUME', AT)).toBeNull();
  });

  it('computes upgrade/downgrade entitlement diff and over-limit hints', () => {
    const smaller: PlanSnapshot = {
      ...basePlan,
      version: 'v2',
      features: ['STORE_BUILDER'],
      entitlements: [],
      usageLimits: { FILE_STORAGE_MB: 50, API_CALLS: 1000 },
    };
    const down = previewPlanChange(active(), smaller, 'DOWNGRADE');
    expect(down.allowed).toBe(true);
    expect(down.lostEntitlements).toEqual(['W3_PUBLISH', 'ADVANCED_REPORTS']);
    expect(down.overLimitMetrics).toEqual(['FILE_STORAGE_MB']);
    expect(down.mode).toBe('INTERNAL_SIMULATION');

    const bigger: PlanSnapshot = {
      ...basePlan,
      version: 'v3',
      entitlements: ['W3_PUBLISH', 'ADVANCED_REPORTS', 'SEO_TOOLS'],
      usageLimits: { FILE_STORAGE_MB: 500, API_CALLS: 1000 },
    };
    const up = previewPlanChange(active(), bigger, 'UPGRADE');
    expect(up.gainedEntitlements).toEqual(['SEO_TOOLS']);
    expect(up.overLimitMetrics).toEqual([]);
  });

  it('revokes lost entitlements on downgrade (backend final judgment)', () => {
    const smaller: PlanSnapshot = {
      ...basePlan,
      version: 'v2',
      features: ['STORE_BUILDER'],
      entitlements: [],
      usageLimits: { FILE_STORAGE_MB: 50, API_CALLS: 1000 },
    };
    const out = applyPlanChange(active(), smaller, 'DOWNGRADE', AT);
    expect(out.status).toBe('APPLIED');
    expect(out.subscription.plan.version).toBe('v2');
    expect(out.subscription.history[0].event).toBe('DOWNGRADE');
    expect(evaluateEntitlement(out.subscription, 'W3_PUBLISH', AT).code).toBe('NOT_ENTITLED');
    expect(evaluateEntitlement(out.subscription, 'STORE_BUILDER', AT).allowed).toBe(true);

    const blocked = applyPlanChange(
      { ...active(), plan: { ...basePlan, allowDowngrade: false } },
      smaller,
      'DOWNGRADE',
      AT,
    );
    expect(blocked.status).toBe('REJECTED');
    expect(blocked.preview.code).toBe('DOWNGRADE_NOT_ALLOWED');
  });

  it('persists renewal idempotency and revoke through the service without duplicate audit rows', async () => {
    const repository = new InMemorySubscriptionRepository();
    const service = new SubscriptionService(repository);
    await service.createTrial(
      'TENANT_D1',
      'ACTOR_1',
      {
        planId: 'core',
        planVersion: 'v1',
        features: [...basePlan.features],
        entitlements: [...basePlan.entitlements],
        usageLimits: { ...basePlan.usageLimits },
        allowPause: true,
        allowDowngrade: true,
        trialDays: 30,
      },
      '2026-12-01T00:00:00.000Z',
    );
    await service.transition(
      'TENANT_D1',
      'ACTOR_1',
      { event: 'ACTIVATE' },
      '2026-12-02T00:00:00.000Z',
    );
    await service.transition(
      'TENANT_D1',
      'ACTOR_1',
      { event: 'RENEW_START' },
      '2026-12-20T00:00:00.000Z',
    );

    const dto = {
      event: 'RENEW_SUCCEEDED' as const,
      eventKey: 'EVT_SERVICE_1',
      billingPeriodKey: '2027-01',
      nextExpiresAt: NEXT_END,
    };
    const first = await service.renew('TENANT_D1', 'ACTOR_1', dto, AT);
    expect(first.result.status).toBe('APPLIED');
    expect(first.simulation.mode).toBe('INTERNAL_SIMULATION');
    const afterFirst = await service.events('TENANT_D1');

    const duplicate = await service.renew('TENANT_D1', 'ACTOR_1', dto, '2026-12-21T04:00:00.000Z');
    expect(duplicate.result.code).toBe('DUPLICATE_EVENT');
    expect(await service.events('TENANT_D1')).toHaveLength(afterFirst.length);

    const changed = await service.changePlan(
      'TENANT_D1',
      'ACTOR_1',
      {
        targetPlanId: 'core',
        targetVersion: 'v2',
        features: ['STORE_BUILDER'],
        entitlements: [],
        usageLimits: { FILE_STORAGE_MB: 50, API_CALLS: 1000 },
        allowPause: true,
        allowDowngrade: true,
        direction: 'DOWNGRADE',
      },
      '2026-12-22T00:00:00.000Z',
    );
    expect(changed.result.status).toBe('APPLIED');
    expect(changed.result.preview.overLimitMetrics).toContain('FILE_STORAGE_MB');
    const decision = await service.entitlement(
      'TENANT_D1',
      'W3_PUBLISH',
      '2026-12-22T00:00:00.000Z',
    );
    expect(decision.decision.code).toBe('NOT_ENTITLED');
  });
});
