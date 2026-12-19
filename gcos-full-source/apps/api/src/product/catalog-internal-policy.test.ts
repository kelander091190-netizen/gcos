import { describe, expect, it } from 'vitest';
import { CatalogInternalPolicy } from './catalog-internal-policy';
import { evaluateCatalogAuthorization } from './catalog-authorization-boundary';

/**
 * CAT-006/007/008 STATUS CHANGE evidence: from a pure always-deny shell to a
 * conservative, auditable, closeable policy whose internal capabilities are
 * REAL (they compute something) yet carry zero monetary/inventory effect.
 */
const ACTOR = '01J00000000000000000000001';
const NOW = '2026-12-19T00:00:00.000Z';

function enabledPolicy(): CatalogInternalPolicy {
  const policy = new CatalogInternalPolicy();
  for (const feature of ['COMMISSION_BUNDLE', 'STOCK_PURCHASE_LIMIT', 'DISCOUNT_COUPON'] as const) {
    policy.enableInternalSimulation({ feature, actorId: ACTOR, reason: 'internal acceptance', nowIso: NOW });
  }
  return policy;
}

describe('CAT internal policy — conservative default', () => {
  it('every feature is DISABLED until an explicit decision', () => {
    const policy = new CatalogInternalPolicy();
    for (const feature of ['COMMISSION_BUNDLE', 'STOCK_PURCHASE_LIMIT', 'DISCOUNT_COUPON'] as const) {
      expect(policy.state(feature)).toBe('DISABLED');
      expect(policy.evaluate(feature)).toMatchObject({ allowed: false, code: 'POLICY_DISABLED' });
    }
  });

  it('the production founder boundary stays fail-closed regardless of internal policy', () => {
    const policy = enabledPolicy();
    // Internal simulation enablement does NOT change the production boundary.
    expect(policy.evaluate('COMMISSION_BUNDLE').allowed).toBe(true);
    expect(evaluateCatalogAuthorization('COMMISSION_BUNDLE').allowed).toBe(false);
    expect(evaluateCatalogAuthorization('STOCK_PURCHASE_LIMIT').allowed).toBe(false);
    expect(evaluateCatalogAuthorization('DISCOUNT_COUPON').allowed).toBe(false);
  });

  it('rejects unknown features and requires a reason for mutation', () => {
    const policy = new CatalogInternalPolicy();
    expect(policy.evaluate('UNKNOWN' as never)).toMatchObject({ allowed: false, code: 'FEATURE_UNKNOWN' });
    expect(policy.enableInternalSimulation({
      feature: 'COMMISSION_BUNDLE', actorId: ACTOR, reason: 'x',
    })).toMatchObject({ applied: false, code: 'REASON_REQUIRED' });
  });
});

describe('CAT-006 real internal capability — bundle composition', () => {
  it('denies when policy is disabled', () => {
    const result = new CatalogInternalPolicy().composeBundle({ baseSku: 'BASE-1', addOnSkus: ['A', 'B'] });
    expect(result).toMatchObject({ granted: false, value: null, monetaryEffect: 'NONE' });
  });

  it('computes a real composition with dedupe, but zero money/fulfilment', () => {
    const result = enabledPolicy().composeBundle({
      baseSku: 'BASE-1',
      addOnSkus: ['ADD-1', 'ADD-2', 'ADD-1', 'bad sku!'],
    });
    expect(result).toMatchObject({
      granted: true,
      code: 'INTERNAL_SIMULATION_ENABLED',
      monetaryEffect: 'NONE',
      externalInventory: 'NONE',
      factMode: 'INTERNAL_SIMULATION',
    });
    expect(result.value).toMatchObject({ baseSku: 'BASE-1', itemCount: 3 });
    expect((result.value as unknown as { addOnSkus: string[] }).addOnSkus).toEqual(['ADD-1', 'ADD-2']);
  });
});

describe('CAT-007 real internal capability — purchase-limit rule', () => {
  it('evaluates a genuine rule with no external inventory', () => {
    const policy = enabledPolicy();
    const allowed = policy.evaluatePurchaseLimit({ requestedQuantity: 2, maxPerOrder: 5 });
    const denied = policy.evaluatePurchaseLimit({ requestedQuantity: 9, maxPerOrder: 5 });
    expect(allowed).toMatchObject({ granted: true, monetaryEffect: 'NONE', externalInventory: 'NONE' });
    expect(allowed.value).toEqual({ allowed: true, remaining: 3 });
    expect(denied.value).toEqual({ allowed: false, remaining: 0 });
  });

  it('fail-closes invalid input', () => {
    const result = enabledPolicy().evaluatePurchaseLimit({ requestedQuantity: -1, maxPerOrder: 5 });
    expect(result.granted).toBe(false);
    expect(result.value).toBeNull();
  });
});

describe('CAT-008 real internal capability — coupon-code validation (no subsidy)', () => {
  it('validates codes against an internal allowlist with ZERO discount', () => {
    const policy = enabledPolicy();
    const valid = policy.validateCoupon({ code: 'SAVE2026', allowedCodes: ['save2026', 'OTHER'] });
    const invalid = policy.validateCoupon({ code: 'NOPE', allowedCodes: ['SAVE2026'] });
    expect(valid).toMatchObject({ granted: true, monetaryEffect: 'NONE', factMode: 'INTERNAL_SIMULATION' });
    expect(valid.value).toEqual({ valid: true, discountMinor: 0 });
    expect(invalid.value).toEqual({ valid: false, discountMinor: 0 });
  });
});

describe('CAT policy auditability and closeability', () => {
  it('records every transition in an append-only audit trail', () => {
    const policy = enabledPolicy();
    const trail = policy.auditTrail();
    expect(trail).toHaveLength(3);
    expect(trail[0]).toMatchObject({ feature: 'COMMISSION_BUNDLE', fromState: 'DISABLED', toState: 'INTERNAL_SIMULATION_ENABLED', actorId: ACTOR });
    (trail[0] as { reason: string }).reason = 'tampered';
    expect(policy.auditTrail()[0].reason).toBe('internal acceptance');
  });

  it('engages a global kill switch that closes all features immediately', () => {
    const policy = enabledPolicy();
    expect(policy.evaluate('COMMISSION_BUNDLE').allowed).toBe(true);
    policy.engageKillSwitch({ actorId: ACTOR, reason: 'incident', nowIso: NOW });
    expect(policy.isKillSwitchActive()).toBe(true);
    for (const feature of ['COMMISSION_BUNDLE', 'STOCK_PURCHASE_LIMIT', 'DISCOUNT_COUPON'] as const) {
      expect(policy.evaluate(feature)).toMatchObject({ allowed: false, code: 'KILL_SWITCH_ACTIVE', state: 'DISABLED' });
    }
    // Releasing the switch does NOT auto-enable anything — still conservative.
    policy.releaseKillSwitch({ actorId: ACTOR, reason: 'resolved', nowIso: NOW });
    expect(policy.evaluate('COMMISSION_BUNDLE')).toMatchObject({ allowed: false, code: 'POLICY_DISABLED' });
  });

  it('per-feature disable is immediate', () => {
    const policy = enabledPolicy();
    policy.disable({ feature: 'STOCK_PURCHASE_LIMIT', actorId: ACTOR, reason: 'rollback', nowIso: NOW });
    expect(policy.evaluate('STOCK_PURCHASE_LIMIT')).toMatchObject({ allowed: false, code: 'POLICY_DISABLED' });
    expect(policy.evaluate('COMMISSION_BUNDLE').allowed).toBe(true);
  });
});
