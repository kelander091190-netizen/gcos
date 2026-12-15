import { describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { simulateFee } from './fee-simulation';
import {
  applyUnsubscribe,
  canNotify,
  type NotificationPreference,
} from './notification-preferences';
import { buildExportScope } from './tenant-lifecycle';
import { TenantLifecycleController } from './tenant-lifecycle.controller';
import { OrderAcceptanceController } from './order-acceptance.controller';
import {
  InMemoryNotificationPreferenceStore,
  NotificationPreferencesController,
} from './notification-preferences.controller';

/**
 * Contract tests for the four wired HTTP surfaces. After the fail-closed audit
 * remediation, TEN-007 / ORD-007 / NOT-003 must NOT emit trusted ELIGIBLE/ACCEPT
 * or claim persistence. These tests call the controller methods directly and
 * assert the actual response envelope (`ok().data`), so a regression that
 * reintroduces client-truth or fake recording is caught here.
 */
const req = (tenantId = 'T1') =>
  ({ auth: { tenantId, userId: 'U1' }, requestId: 'req-test' }) as unknown as Request;
const res = () => ({ cookie: () => undefined }) as unknown as Response;

function unwrap(result: { data?: unknown }): Record<string, unknown> {
  return result.data as Record<string, unknown>;
}

describe('FEE-007 fee simulation domain (unchanged)', () => {
  it('never produces monetary effect', () => {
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

  it('rejects invalid currency', () => {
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
});

describe('TEN-007 fail-closed controller contract', () => {
  const controller = new TenantLifecycleController();

  it('closure-eligibility is UNVERIFIED and never ELIGIBLE_FOR_REQUEST', async () => {
    const data = unwrap(await controller.closureEligibility(req(), res()));
    expect(data.code).toBe('UNVERIFIED');
    expect(data.eligible).toBe(false);
    expect(data.deletionPerformed).toBe(false);
    expect(data.authoritative).toBe(false);
    expect(data.reason).toBe('NO_AUTHORITATIVE_SOURCE');
    expect(data.checks).toEqual({
      legalHold: 'UNVERIFIED',
      openOrders: 'UNVERIFIED',
      pendingRefunds: 'UNVERIFIED',
      unsettledFinancialRecords: 'UNVERIFIED',
      activeEntitlements: 'UNVERIFIED',
      requiredEvidenceComplete: 'UNVERIFIED',
    });
    expect(data.errors).toBeDefined();
    expect(data.code).not.toBe('ELIGIBLE_FOR_REQUEST');
  });

  it('export-request is NOT_IMPLEMENTED and claims no persistence', async () => {
    const data = unwrap(
      await controller.exportRequest({ reason: 'baseline export' } as never, req()),
    );
    expect(data.status).toBe('NOT_IMPLEMENTED');
    expect(data.persisted).toBe(false);
    expect(data.authoritative).toBe(false);
    expect(data.reason).toBe('NO_APPROVED_PERSISTENCE_PATH');
    expect(data.requestReference).toBeUndefined();
  });

  it('closure-request is NOT_IMPLEMENTED and performs no deletion', async () => {
    const data = unwrap(
      await controller.closureRequest({ reason: 'baseline closure' } as never, req()),
    );
    expect(data.status).toBe('NOT_IMPLEMENTED');
    expect(data.persisted).toBe(false);
    expect(data.deletionPerformed).toBe(false);
    expect(data.reason).toBe('NO_APPROVED_PERSISTENCE_PATH');
    expect(data.requestReference).toBeUndefined();
  });

  it('domain export scope stays redacted (domain fn unchanged)', () => {
    const scope = buildExportScope('T1', ['ORDERS', 'AUDIT'], null);
    expect(scope?.redactInternalIds).toBe(true);
    expect(buildExportScope('T1', ['ORDERS', 'UNKNOWN'], null)).toBeNull();
  });
});

describe('ORD-007 fail-closed controller contract', () => {
  const controller = new OrderAcceptanceController();

  it('evaluate is UNVERIFIED and never ACCEPT, regardless of orderNo', async () => {
    const data = unwrap(await controller.evaluate('ORDER-1', req()));
    expect(data.code).toBe('UNVERIFIED');
    expect(data.accepted).toBe(false);
    expect(data.stateChanged).toBe(false);
    expect(data.authoritative).toBe(false);
    expect(data.fulfilmentExit).toBe('fact.to');
    expect(data.reason).toBe('NO_AUTHORITATIVE_ORDER_SOURCE');
    expect(data.code).not.toBe('ACCEPT');
  });
});

describe('NOT-003 persistence disclosure + domain contracts', () => {
  const controller = new NotificationPreferencesController(
    new InMemoryNotificationPreferenceStore(),
  );

  it('list declares process-local volatile non-intercepting state', async () => {
    const data = unwrap(await controller.list(req()));
    expect(data.persistence).toBe('IN_MEMORY_PROCESS_LOCAL');
    expect(data.persisted).toBe(false);
    expect(data.volatile).toBe(true);
    expect(data.restartLoss).toBe(true);
    expect(data.deliveryInterception).toBe('NOT_WIRED');
    expect(data.authoritative).toBe(false);
  });

  it('domain refuses SECURITY unsubscribe and honours normal unsubscribe', () => {
    const security: NotificationPreference = {
      principalId: 'T1',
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
    const order: NotificationPreference = { ...security, category: 'ORDER' };
    const at = new Date().toISOString();
    expect(applyUnsubscribe(order, at)?.unsubscribedAt).toBe(at);
  });
});
