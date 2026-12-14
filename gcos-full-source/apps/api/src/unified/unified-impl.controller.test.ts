import { describe, expect, it } from 'vitest';
import { simulateFee } from './fee-simulation';
import { evaluateAutoAcceptance } from './order-acceptance';
import {
  applyUnsubscribe,
  canNotify,
  type NotificationPreference,
} from './notification-preferences';
import {
  buildExportScope,
  evaluateTenantClosure,
} from './tenant-lifecycle';

/**
 * Contract tests for the four newly wired HTTP surfaces. These exercise the
 * exact domain functions the controllers call, so an API regression that
 * changes inputs/outputs is caught here before it reaches a browser.
 */
describe('newly wired controller domain contracts', () => {
  it('FEE-007 fee simulation never produces monetary effect', () => {
    const outcome = simulateFee({
      orderAmountMinor: 10_000,
      currency: 'CNY',
      platformFeeBps: 500,
      planFeeMinor: 0,
      refundScenario: 'NONE',
      feeBearer: 'MERCHANT',
      ruleVersion: 'v1',
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.mode).toBe('INTERNAL_SIMULATION');
      expect(outcome.result.monetaryEffect).toBe('NONE');
    }
  });

  it('FEE-007 rejects invalid currency without touching a ledger', () => {
    const outcome = simulateFee({
      orderAmountMinor: 100,
      currency: 'cny',
      platformFeeBps: 100,
      planFeeMinor: 0,
      refundScenario: 'NONE',
      feeBearer: 'BUYER',
      ruleVersion: 'v1',
    });
    expect(outcome.ok).toBe(false);
  });

  it('ORD-007 acceptance is read-only and protects disputes', () => {
    const decision = evaluateAutoAcceptance({
      orderState: 'FULFILLED',
      hasOpenDispute: true,
      hasPendingRefund: false,
      deliveryConfirmedAt: new Date().toISOString(),
      lastFulfilledAt: new Date().toISOString(),
      autoAcceptDays: 0,
      now: new Date().toISOString(),
    });
    expect(decision).toEqual({ code: 'PROTECTED_BY_DISPUTE', accepted: false });
  });

  it('ORD-007 accepts only after the auto-accept window', () => {
    const past = new Date(Date.now() - 5 * 86_400_000).toISOString();
    expect(
      evaluateAutoAcceptance({
        orderState: 'FULFILLED',
        hasOpenDispute: false,
        hasPendingRefund: false,
        deliveryConfirmedAt: past,
        lastFulfilledAt: past,
        autoAcceptDays: 1,
        now: new Date().toISOString(),
      }),
    ).toEqual({ code: 'ACCEPT', accepted: true });
  });

  it('NOT-003 security notices cannot be unsubscribed', () => {
    const security: NotificationPreference = {
      principalId: 't',
      category: 'SECURITY',
      channel: 'EMAIL',
      enabled: true,
      unsubscribedAt: null,
    };
    expect(applyUnsubscribe(security, new Date().toISOString())).toBeNull();
    expect(canNotify(security, 'SECURITY', 'EMAIL')).toEqual({
      code: 'SECURITY_CHANNEL_REQUIRED',
      allowed: false,
    });
  });

  it('NOT-003 unsubscribe sets enabled=false and timestamp', () => {
    const order: NotificationPreference = {
      principalId: 't',
      category: 'ORDER',
      channel: 'EMAIL',
      enabled: true,
      unsubscribedAt: null,
    };
    const at = new Date().toISOString();
    const next = applyUnsubscribe(order, at);
    expect(next?.enabled).toBe(false);
    expect(next?.unsubscribedAt).toBe(at);
  });

  it('TEN-007 closure never deletes and blocks legal hold', () => {
    const blocked = evaluateTenantClosure({
      tenantId: 't',
      legalHold: true,
      openOrders: 0,
      pendingRefunds: 0,
      unsettledFinancialRecords: 0,
      activeEntitlements: 0,
      requiredEvidenceComplete: true,
    });
    expect(blocked.code).toBe('LEGAL_HOLD');
    expect(blocked.deletionPerformed).toBe(false);
    expect(
      evaluateTenantClosure({
        tenantId: 't',
        legalHold: false,
        openOrders: 0,
        pendingRefunds: 0,
        unsettledFinancialRecords: 0,
        activeEntitlements: 0,
        requiredEvidenceComplete: true,
      }).code,
    ).toBe('ELIGIBLE_FOR_REQUEST');
  });

  it('TEN-007 export scope is redacted and rejects unknown scopes', () => {
    const scope = buildExportScope('t', ['ORDERS', 'AUDIT'], null);
    expect(scope?.redactInternalIds).toBe(true);
    expect(scope?.scopes).toEqual(['ORDERS', 'AUDIT']);
    expect(buildExportScope('t', ['ORDERS', 'UNKNOWN'], null)).toBeNull();
  });
});
