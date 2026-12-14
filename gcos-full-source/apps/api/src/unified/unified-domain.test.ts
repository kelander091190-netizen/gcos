import { describe, expect, it } from 'vitest';
import {
  evaluateEntitlement,
  previewPlanChange,
  transitionSubscription,
  type PlanSnapshot,
  type Subscription,
} from './subscription';
import {
  InMemoryUsageRepository,
  createUsageMeteringService,
  type UsageEvent,
} from './usage-metering';
import { simulateFee } from './fee-simulation';
import { createIncident, transitionIncident } from './incident';
import { computeSlaStatus, planSlaEscalation } from './sla';
import {
  assertNoEmailOnlyMerge,
  evaluateBuyerIdentityClaim,
  type BuyerClaimAnchor,
} from './buyer-identity-claim';
import { evaluateAutoAcceptance, type AcceptanceInput } from './order-acceptance';
import { reconcileThreeWay } from './reconciliation';
import {
  applyUnsubscribe,
  canNotify,
  type NotificationPreference,
} from './notification-preferences';
import { buildExportScope, evaluateTenantClosure } from './tenant-lifecycle';

const plan: PlanSnapshot = {
  planId: 'CORE',
  version: '1',
  features: ['STORE_BUILDER'],
  entitlements: ['W3_PUBLISH'],
  usageLimits: { FILE_STORAGE_MB: 100 },
  allowPause: true,
  allowDowngrade: false,
};

const subscription: Subscription = {
  id: 'SUB_1',
  tenantId: 'TENANT_1',
  plan,
  state: 'ACTIVE',
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  expiresAt: '2027-12-01T00:00:00.000Z',
  history: [],
};

function usageEvent(eventId: string, quantity: number): UsageEvent {
  return {
    eventId,
    tenantId: 'TENANT_1',
    metric: 'FILE_STORAGE_MB',
    quantity,
    occurredAt: '2026-12-09T10:00:00.000Z',
  };
}

describe('subscription and entitlement domain', () => {
  it('transitions active subscription to paused and rejects terminal transitions', () => {
    const paused = transitionSubscription(subscription, 'PAUSE', '2026-12-09T10:00:00.000Z');
    expect(paused?.state).toBe('PAUSED');
    expect(paused?.history).toHaveLength(1);
    expect(transitionSubscription(subscription, 'EXPIRE', 'bad-time')).toBeNull();
    const canceled = transitionSubscription(subscription, 'CANCEL', '2026-12-09T10:00:00.000Z');
    expect(
      canceled ? transitionSubscription(canceled, 'RESUME', '2026-12-10T00:00:00.000Z') : null,
    ).toBeNull();
  });

  it('checks entitlement by state, effective time, expiry and feature set', () => {
    expect(evaluateEntitlement(subscription, 'W3_PUBLISH', '2026-12-09T00:00:00.000Z')).toEqual({
      allowed: true,
      code: 'ALLOWED',
      mode: 'INTERNAL_SIMULATION',
    });
    expect(
      evaluateEntitlement(
        { ...subscription, state: 'PAUSED' },
        'W3_PUBLISH',
        '2026-12-09T00:00:00.000Z',
      ).code,
    ).toBe('INACTIVE_SUBSCRIPTION');
    expect(evaluateEntitlement(subscription, 'UNKNOWN', '2026-12-09T00:00:00.000Z').code).toBe(
      'NOT_ENTITLED',
    );
    expect(evaluateEntitlement(subscription, 'W3_PUBLISH', '2026-11-30T00:00:00.000Z').code).toBe(
      'NOT_EFFECTIVE',
    );
  });

  it('previews plan changes without inventing price or mutating history', () => {
    const target: PlanSnapshot = { ...plan, version: '2', entitlements: [] };
    expect(previewPlanChange(subscription, plan, 'UPGRADE').code).toBe('SAME_VERSION');
    expect(previewPlanChange(subscription, target, 'DOWNGRADE').code).toBe('DOWNGRADE_NOT_ALLOWED');
    expect(previewPlanChange(subscription, target, 'UPGRADE').lostEntitlements).toContain(
      'W3_PUBLISH',
    );
    expect(subscription.history).toHaveLength(0);
  });
});

describe('usage metering domain', () => {
  it('records idempotently and reports quota states', async () => {
    const service = createUsageMeteringService(new InMemoryUsageRepository());
    expect((await service.record(usageEvent('EVT_1', 90))).status).toBe('RECORDED');
    expect((await service.record(usageEvent('EVT_1', 90))).status).toBe('DUPLICATE_IGNORED');
    const quota = await service.quota(
      'TENANT_1',
      'FILE_STORAGE_MB',
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
      100,
    );
    expect(quota.state).toBe('WARNING');
    expect(quota.used).toBe(90);
  });

  it('rejects invalid events and builds unpriced bills', async () => {
    const service = createUsageMeteringService(new InMemoryUsageRepository());
    const invalid = await service.record({
      ...usageEvent('EVT_BAD', 1),
      quantity: 0,
    });
    expect(invalid.status).toBe('REJECTED');
    await service.record(usageEvent('EVT_2', 10));
    const bill = await service.buildBill(
      'TENANT_1',
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
      ['FILE_STORAGE_MB'],
    );
    expect(bill.unitsByMetric.FILE_STORAGE_MB).toBe(10);
    expect(bill.chargeStatus).toBe('NOT_PRICED');
    expect(bill.monetaryEffect).toBe('NONE');
  });
});

describe('fee simulation domain', () => {
  it('calculates merchant-borne fees as internal simulation only', () => {
    const outcome = simulateFee({
      orderAmountMinor: 10_000,
      currency: 'USD',
      platformFeeBps: 500,
      planFeeMinor: 100,
      refundScenario: 'NONE',
      feeBearer: 'MERCHANT',
      ruleVersion: 'RULE-1',
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.platformFeeMinor).toBe(500);
    expect(outcome.result.merchantNetMinor).toBe(9_400);
    expect(outcome.result.mode).toBe('INTERNAL_SIMULATION');
    expect(outcome.result.monetaryEffect).toBe('NONE');
  });

  it('rejects invalid currency, fee and refund parameters', () => {
    const base = {
      orderAmountMinor: 1_000,
      currency: 'USD',
      platformFeeBps: 100,
      planFeeMinor: 0,
      refundScenario: 'NONE' as const,
      feeBearer: 'BUYER' as const,
      ruleVersion: 'RULE-1',
    };
    expect(simulateFee({ ...base, currency: 'usd' }).ok).toBe(false);
    expect(simulateFee({ ...base, platformFeeBps: 10_001 }).ok).toBe(false);
    expect(simulateFee({ ...base, refundScenario: 'PARTIAL', refundAmountMinor: 2_000 }).ok).toBe(
      false,
    );
  });
});

describe('incident and SLA domain', () => {
  it('keeps incident lifecycle append-only and ordered', () => {
    const incident = createIncident({
      id: 'INC_1',
      title: 'Checkout degraded',
      severity: 'SEV1',
      at: '2026-12-09T10:00:00.000Z',
      actor: 'ops-1',
    });
    expect(incident?.state).toBe('DETECTED');
    const ack = incident
      ? transitionIncident(incident, 'ACKNOWLEDGED', 'ops-1', '2026-12-09T10:05:00.000Z', 'ACK')
      : null;
    expect(ack?.ownerId).toBe('ops-1');
    expect(
      ack ? transitionIncident(ack, 'CLOSED', 'ops-1', '2026-12-09T10:06:00.000Z', 'SKIP') : null,
    ).toBeNull();
  });

  it('computes SLA breach and escalation', () => {
    const incident = createIncident({
      id: 'INC_2',
      title: 'Queue stalled',
      severity: 'SEV1',
      at: '2026-12-09T10:00:00.000Z',
      actor: 'system',
    });
    expect(incident).not.toBeNull();
    const status = incident ? computeSlaStatus(incident, '2026-12-09T10:30:00.000Z') : null;
    expect(status?.state).toBe('RESPONSE_BREACHED');
    expect(status ? planSlaEscalation(status) : 'NONE').toBe('L1_RESPONSE');
  });
});

describe('buyer identity claim domain', () => {
  const anchors: readonly BuyerClaimAnchor[] = [
    {
      publicOrderNumber: 'GC-PUBLIC-1',
      emailDigest: 'digest-1',
      status: 'ACTIVE',
      tenantId: 'TENANT_PRIVATE',
      internalOrderId: 'ORDER_PRIVATE',
    },
  ];

  it('requires verified contact and explicit claim even with matching email digest', () => {
    const base = {
      anonymousBuyerRef: 'ANON_1',
      publicOrderNumber: 'GC-PUBLIC-1',
      emailDigest: 'digest-1',
    };
    expect(
      evaluateBuyerIdentityClaim(
        { ...base, emailVerified: true, claimChallengeAccepted: false },
        anchors,
      ).code,
    ).toBe('EXPLICIT_CLAIM_REQUIRED');
    expect(
      evaluateBuyerIdentityClaim(
        { ...base, emailVerified: false, claimChallengeAccepted: true },
        anchors,
      ).code,
    ).toBe('CONTACT_NOT_VERIFIED');
    expect(
      evaluateBuyerIdentityClaim(
        { ...base, emailVerified: true, claimChallengeAccepted: true },
        anchors,
      ).code,
    ).toBe('ELIGIBLE');
  });

  it('never merges by email string alone', () => {
    expect(assertNoEmailOnlyMerge(true, false)).toBe('REJECT_EMAIL_ONLY_MERGE');
    expect(assertNoEmailOnlyMerge(true, true)).toBe('ALLOW');
  });
});

describe('order acceptance domain', () => {
  const base: AcceptanceInput = {
    orderState: 'FULFILLED',
    hasOpenDispute: false,
    hasPendingRefund: false,
    deliveryConfirmedAt: '2026-12-01T00:00:00.000Z',
    lastFulfilledAt: '2026-12-01T00:00:00.000Z',
    autoAcceptDays: 7,
    now: '2026-12-09T00:00:00.000Z',
  };

  it('accepts only after the auto-accept window and protects disputes/refunds', () => {
    expect(evaluateAutoAcceptance(base).code).toBe('ACCEPT');
    expect(evaluateAutoAcceptance({ ...base, now: '2026-12-05T00:00:00.000Z' }).code).toBe(
      'WAIT_FOR_AUTO_ACCEPT_WINDOW',
    );
    expect(evaluateAutoAcceptance({ ...base, hasOpenDispute: true }).code).toBe(
      'PROTECTED_BY_DISPUTE',
    );
    expect(evaluateAutoAcceptance({ ...base, hasPendingRefund: true }).code).toBe(
      'PROTECTED_BY_REFUND',
    );
    expect(evaluateAutoAcceptance({ ...base, orderState: 'PAID' }).code).toBe(
      'INVALID_STATE_TRANSITION',
    );
  });
});

describe('reconciliation domain', () => {
  it('detects differences without applying corrections', () => {
    const order = { orderId: 'O_1', amountMinor: 1_000, currency: 'USD', state: 'PAID' };
    const payment = {
      paymentId: 'P_1',
      orderId: 'O_1',
      amountMinor: 1_000,
      currency: 'USD',
      state: 'CAPTURED',
    };
    const ledger = {
      ledgerId: 'L_1',
      orderId: 'O_1',
      amountMinor: 1_000,
      currency: 'USD',
      direction: 'CREDIT' as const,
    };
    expect(reconcileThreeWay(order, [payment], [ledger]).consistent).toBe(true);
    const mismatch = reconcileThreeWay(order, [{ ...payment, amountMinor: 900 }], [ledger]);
    expect(mismatch.code).toBe('AMOUNT_MISMATCH');
    expect(mismatch.correctionApplied).toBe(false);
  });
});

describe('notification preference domain', () => {
  const pref: NotificationPreference = {
    principalId: 'USER_1',
    category: 'MARKETING',
    channel: 'EMAIL',
    enabled: true,
    unsubscribedAt: null,
  };

  it('honours unsubscribe and keeps security notices on internal channel', () => {
    expect(canNotify(pref, 'MARKETING', 'EMAIL').allowed).toBe(true);
    const off = applyUnsubscribe(pref, '2026-12-09T10:00:00.000Z');
    expect(off?.unsubscribedAt).toBe('2026-12-09T10:00:00.000Z');
    expect(off ? canNotify(off, 'MARKETING', 'EMAIL').code : 'DISABLED').toBe('UNSUBSCRIBED');
    const security: NotificationPreference = { ...pref, category: 'SECURITY', channel: 'SMS' };
    expect(canNotify(security, 'SECURITY', 'SMS').code).toBe('SECURITY_CHANNEL_REQUIRED');
    expect(applyUnsubscribe(security, '2026-12-09T10:00:00.000Z')).toBeNull();
  });
});

describe('tenant lifecycle domain', () => {
  it('blocks closure under legal hold or open business and builds scoped exports', () => {
    expect(
      evaluateTenantClosure({
        tenantId: 'TENANT_1',
        legalHold: true,
        openOrders: 0,
        pendingRefunds: 0,
        unsettledFinancialRecords: 0,
        activeEntitlements: 0,
        requiredEvidenceComplete: true,
      }).code,
    ).toBe('LEGAL_HOLD');
    expect(
      evaluateTenantClosure({
        tenantId: 'TENANT_1',
        legalHold: false,
        openOrders: 1,
        pendingRefunds: 0,
        unsettledFinancialRecords: 0,
        activeEntitlements: 0,
        requiredEvidenceComplete: true,
      }).code,
    ).toBe('OPEN_BUSINESS');
    expect(buildExportScope('TENANT_1', ['ORDERS', 'AUDIT'], null)?.redactInternalIds).toBe(true);
    expect(buildExportScope('TENANT_1', ['SECRETS'], null)).toBeNull();
  });
});
