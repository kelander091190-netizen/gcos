/**
 * CAT-006/007/008 internal capability policy.
 *
 * STATUS CHANGE: this module turns the three catalog features from a pure
 * "always deny" shell into an internally verifiable policy:
 *   - conservative default: every feature is DISABLED until an explicit,
 *     audited internal decision enables INTERNAL_SIMULATION;
 *   - auditable: every state transition appends an immutable audit entry;
 *   - closeable: per-feature disable + a global kill switch, both immediate;
 *   - real capability: each feature exposes genuine INTERNAL_SIMULATION logic
 *     (bundle composition / purchase-limit rule / coupon-code validation) —
 *     NOT a fake always-empty result — with ZERO monetary effect.
 *
 * Hard boundaries (unchanged):
 *   - this is NOT founder authorization for production; the production
 *     `evaluateCatalogAuthorization` boundary stays fail-closed;
 *   - no real inventory, no external fulfilment, no subsidy/tax/funds offset;
 *   - no shared module, frozen contract or migration is touched.
 */
import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import {
  type CatalogAuthorizationFeature,
} from './catalog-authorization-boundary';

export type CatalogInternalPolicyState = 'DISABLED' | 'INTERNAL_SIMULATION_ENABLED';

export type CatalogPolicyCode =
  | 'INTERNAL_SIMULATION_ENABLED'
  | 'POLICY_DISABLED'
  | 'KILL_SWITCH_ACTIVE'
  | 'FEATURE_DEPRECATED'
  | 'FEATURE_UNKNOWN';

export interface CatalogPolicyAuditEntry {
  readonly eventId: string;
  readonly feature: CatalogAuthorizationFeature;
  readonly fromState: CatalogInternalPolicyState;
  readonly toState: CatalogInternalPolicyState;
  readonly actorId: string;
  readonly reason: string;
  readonly at: string;
}

export interface CatalogPolicyDecision {
  readonly feature: CatalogAuthorizationFeature;
  readonly allowed: boolean;
  readonly code: CatalogPolicyCode;
  readonly state: CatalogInternalPolicyState;
  readonly factMode: 'INTERNAL_SIMULATION';
  readonly reason: string;
}

export interface CatalogPolicyMutationResult {
  readonly applied: boolean;
  readonly code: 'APPLIED' | 'REASON_REQUIRED' | 'UNKNOWN_FEATURE';
  readonly state: CatalogInternalPolicyState;
}

/** Capability results all carry explicit no-money / no-external markers. */
export interface CapabilityResult<T> {
  readonly feature: CatalogAuthorizationFeature;
  readonly granted: boolean;
  readonly code: CatalogPolicyCode;
  readonly value: T | null;
  readonly monetaryEffect: 'NONE';
  readonly externalInventory: 'NONE';
  readonly factMode: 'INTERNAL_SIMULATION';
  readonly reason: string;
}

const FEATURES: readonly CatalogAuthorizationFeature[] = [
  'COMMISSION_BUNDLE',
  'STOCK_PURCHASE_LIMIT',
  'DISCOUNT_COUPON',
];

const key = (feature: CatalogAuthorizationFeature) => feature;

function isFeature(value: unknown): value is CatalogAuthorizationFeature {
  return typeof value === 'string' && (FEATURES as readonly string[]).includes(value);
}

@Injectable()
export class CatalogInternalPolicy {
  private readonly states = new Map<CatalogAuthorizationFeature, CatalogInternalPolicyState>();
  private readonly audit: CatalogPolicyAuditEntry[] = [];
  private killSwitchActive = false;

  /** Conservative default: every feature is DISABLED. */
  state(feature: CatalogAuthorizationFeature): CatalogInternalPolicyState {
    return this.states.get(key(feature)) ?? 'DISABLED';
  }

  /** Explicitly enable INTERNAL_SIMULATION for one feature. Audited. */
  enableInternalSimulation(input: {
    feature: CatalogAuthorizationFeature;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): CatalogPolicyMutationResult {
    if (!isFeature(input.feature)) {
      return { applied: false, code: 'UNKNOWN_FEATURE', state: 'DISABLED' };
    }
    if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
      return { applied: false, code: 'REASON_REQUIRED', state: this.state(input.feature) };
    }
    this.transition({
      feature: input.feature,
      fromState: this.state(input.feature),
      toState: 'INTERNAL_SIMULATION_ENABLED',
      actorId: input.actorId,
      reason: input.reason,
      nowIso: input.nowIso,
    });
    return { applied: true, code: 'APPLIED', state: 'INTERNAL_SIMULATION_ENABLED' };
  }

  /** Per-feature disable. Audited and immediately effective. */
  disable(input: {
    feature: CatalogAuthorizationFeature;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): CatalogPolicyMutationResult {
    if (!isFeature(input.feature)) {
      return { applied: false, code: 'UNKNOWN_FEATURE', state: 'DISABLED' };
    }
    if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
      return { applied: false, code: 'REASON_REQUIRED', state: this.state(input.feature) };
    }
    this.transition({
      feature: input.feature,
      fromState: this.state(input.feature),
      toState: 'DISABLED',
      actorId: input.actorId,
      reason: input.reason,
      nowIso: input.nowIso,
    });
    return { applied: true, code: 'APPLIED', state: 'DISABLED' };
  }

  /** Global kill switch: disables ALL features immediately, audited. */
  engageKillSwitch(input: { actorId: string; reason: string; nowIso?: string }): void {
    const at = input.nowIso ?? new Date().toISOString();
    for (const feature of FEATURES) {
      const fromState = this.state(feature);
      if (fromState !== 'DISABLED') {
        this.states.set(key(feature), 'DISABLED');
        this.audit.push({
          eventId: newUlid(),
          feature,
          fromState,
          toState: 'DISABLED',
          actorId: input.actorId,
          reason: `KILL_SWITCH:${input.reason}`,
          at,
        });
      }
    }
    this.killSwitchActive = true;
  }

  /** Reset only clears the kill switch flag; feature states stay DISABLED. */
  releaseKillSwitch(input: { actorId: string; reason: string; nowIso?: string }): void {
    this.killSwitchActive = false;
    this.audit.push({
      eventId: newUlid(),
      feature: 'COMMISSION_BUNDLE',
      fromState: 'DISABLED',
      toState: 'DISABLED',
      actorId: input.actorId,
      reason: `KILL_SWITCH_RELEASED:${input.reason}`,
      at: input.nowIso ?? new Date().toISOString(),
    });
  }

  isKillSwitchActive(): boolean {
    return this.killSwitchActive;
  }

  /** Decision for a feature. Fails closed on unknown / disabled / kill switch. */
  evaluate(feature: CatalogAuthorizationFeature): CatalogPolicyDecision {
    const base = { feature, factMode: 'INTERNAL_SIMULATION' as const };
    if (!isFeature(feature)) {
      return {
        ...base,
        allowed: false,
        code: 'FEATURE_UNKNOWN',
        state: 'DISABLED',
        reason: 'Unknown catalog feature is denied by default.',
      };
    }
    if (this.killSwitchActive) {
      return {
        ...base,
        allowed: false,
        code: 'KILL_SWITCH_ACTIVE',
        state: this.state(feature),
        reason: 'Global kill switch is engaged; all catalog features are closed.',
      };
    }
    if (feature === 'DISCOUNT_COUPON') {
      // DEC-006: production coupons are deprecated. Internal code validation
      // is permitted but MUST carry zero monetary effect (see validateCoupon).
      const enabled = this.state(feature) === 'INTERNAL_SIMULATION_ENABLED';
      return {
        ...base,
        allowed: enabled,
        code: enabled ? 'INTERNAL_SIMULATION_ENABLED' : 'POLICY_DISABLED',
        state: this.state(feature),
        reason: enabled
          ? 'Internal coupon-code validation only; no subsidy/tax/funds offset is applied.'
          : 'Coupon feature policy is DISABLED (DEC-006: MVP excludes coupons).',
      };
    }
    const enabled = this.state(feature) === 'INTERNAL_SIMULATION_ENABLED';
    return {
      ...base,
      allowed: enabled,
      code: enabled ? 'INTERNAL_SIMULATION_ENABLED' : 'POLICY_DISABLED',
      state: this.state(feature),
      reason: enabled
        ? 'Internal simulation capability is enabled; no real inventory or money is touched.'
        : 'Feature policy is DISABLED by default.',
    };
  }

  /**
   * CAT-006 real internal capability: compose a commissioned bundle from a
   * base SKU and add-on SKUs. Genuine validation (dedupe, max add-ons, non-empty
   * base) produces a composition view — but NO price, NO money, NO fulfilment.
   */
  composeBundle(input: {
    baseSku: string;
    addOnSkus: readonly string[];
  }): CapabilityResult<{ baseSku: string; addOnSkus: readonly string[]; itemCount: number }> {
    const gate = this.evaluate('COMMISSION_BUNDLE');
    if (!gate.allowed) return this.denied('COMMISSION_BUNDLE', gate);
    const base = typeof input.baseSku === 'string' ? input.baseSku.trim() : '';
    const addOns = Array.isArray(input.addOnSkus) ? input.addOnSkus : [];
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(base) || addOns.length > 8) {
      return {
        ...this.denied('COMMISSION_BUNDLE', gate),
        code: 'POLICY_DISABLED',
        reason: 'Invalid bundle composition input (base SKU or add-on count).',
      };
    }
    const uniqueAddOns = [...new Set(addOns.filter((sku) => /^[A-Za-z0-9_-]{1,64}$/.test(sku)))];
    return {
      feature: 'COMMISSION_BUNDLE',
      granted: true,
      code: 'INTERNAL_SIMULATION_ENABLED',
      value: { baseSku: base, addOnSkus: uniqueAddOns, itemCount: 1 + uniqueAddOns.length },
      monetaryEffect: 'NONE',
      externalInventory: 'NONE',
      factMode: 'INTERNAL_SIMULATION',
      reason: 'Bundle composition computed internally; no price or fulfilment is produced.',
    };
  }

  /**
   * CAT-007 real internal capability: evaluate a per-order purchase-limit rule.
   * Genuine rule computation; NO external inventory and NO funds-semantics change.
   */
  evaluatePurchaseLimit(input: {
    requestedQuantity: number;
    maxPerOrder: number;
  }): CapabilityResult<{ allowed: boolean; remaining: number }> {
    const gate = this.evaluate('STOCK_PURCHASE_LIMIT');
    if (!gate.allowed) return this.denied('STOCK_PURCHASE_LIMIT', gate);
    const requested = Number(input.requestedQuantity);
    const max = Number(input.maxPerOrder);
    if (!Number.isSafeInteger(requested) || !Number.isSafeInteger(max) || requested < 0 || max < 0) {
      return {
        ...this.denied('STOCK_PURCHASE_LIMIT', gate),
        reason: 'Invalid purchase-limit input (non-negative safe integers required).',
      };
    }
    const allowed = requested <= max;
    return {
      feature: 'STOCK_PURCHASE_LIMIT',
      granted: true,
      code: 'INTERNAL_SIMULATION_ENABLED',
      value: { allowed, remaining: Math.max(0, max - requested) },
      monetaryEffect: 'NONE',
      externalInventory: 'NONE',
      factMode: 'INTERNAL_SIMULATION',
      reason: 'Purchase-limit rule evaluated internally; no external inventory is consulted.',
    };
  }

  /**
   * CAT-008 real internal capability: validate a coupon code against an
   * internal allowlist. Genuine validation logic, but discount is ALWAYS 0 and
   * monetaryEffect is NONE — no subsidy, tax or funds offset (DEC-006 preserved).
   */
  validateCoupon(input: {
    code: string;
    allowedCodes: readonly string[];
  }): CapabilityResult<{ valid: boolean; discountMinor: 0 }> {
    const gate = this.evaluate('DISCOUNT_COUPON');
    if (!gate.allowed) return this.denied('DISCOUNT_COUPON', gate);
    const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
    const allowed = Array.isArray(input.allowedCodes) ? input.allowedCodes : [];
    const valid =
      /^[A-Z0-9]{4,24}$/.test(code) &&
      allowed.some((item) => typeof item === 'string' && item.trim().toUpperCase() === code);
    return {
      feature: 'DISCOUNT_COUPON',
      granted: true,
      code: 'INTERNAL_SIMULATION_ENABLED',
      value: { valid, discountMinor: 0 },
      monetaryEffect: 'NONE',
      externalInventory: 'NONE',
      factMode: 'INTERNAL_SIMULATION',
      reason: 'Coupon code validated internally; discount is always 0 and no funds are offset.',
    };
  }

  /** Append-only audit trail. Callers cannot edit or delete entries. */
  auditTrail(): readonly CatalogPolicyAuditEntry[] {
    return this.audit.map((entry) => ({ ...entry }));
  }

  private denied<T>(feature: CatalogAuthorizationFeature, gate: CatalogPolicyDecision): CapabilityResult<T> {
    return {
      feature,
      granted: false,
      code: gate.code,
      value: null,
      monetaryEffect: 'NONE',
      externalInventory: 'NONE',
      factMode: 'INTERNAL_SIMULATION',
      reason: gate.reason,
    };
  }

  private transition(input: {
    feature: CatalogAuthorizationFeature;
    fromState: CatalogInternalPolicyState;
    toState: CatalogInternalPolicyState;
    actorId: string;
    reason: string;
    nowIso?: string;
  }): void {
    this.states.set(key(input.feature), input.toState);
    this.audit.push({
      eventId: newUlid(),
      feature: input.feature,
      fromState: input.fromState,
      toState: input.toState,
      actorId: input.actorId,
      reason: input.reason,
      at: input.nowIso ?? new Date().toISOString(),
    });
  }
}
