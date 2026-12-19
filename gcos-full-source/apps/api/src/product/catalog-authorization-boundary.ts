/**
 * CAT-006/007/008 founder-authorization boundary (internal implementation).
 *
 * PRD 0.3 downgraded CAT-006/007 from P1 to P0.5 and DEC-006 explicitly
 * excludes coupons from the MVP. Those items remain BLOCKED_AUTH. This module
 * provides the single internal boundary every future implementation must call
 * before it may enable one of these features. It deliberately contains NO
 * enablement path, NO real inventory, NO subsidy/tax/funds offset and NO
 * external fulfilment: an unauthorized feature is always denied, fail-closed.
 *
 * Nothing here changes PRD status or marks a blocked item as DONE.
 */
import { Injectable } from '@nestjs/common';

export type CatalogAuthorizationFeature =
  | 'COMMISSION_BUNDLE' // CAT-006 委托套餐与加购项
  | 'STOCK_PURCHASE_LIMIT' // CAT-007 库存与购买限制
  | 'DISCOUNT_COUPON'; // CAT-008 折扣与优惠码

export type CatalogAuthorizationCode =
  | 'AUTHORIZATION_REQUIRED'
  | 'FEATURE_DEPRECATED'
  | 'FEATURE_UNKNOWN';

export interface CatalogAuthorizationDecision {
  readonly feature: CatalogAuthorizationFeature;
  readonly allowed: false;
  readonly code: CatalogAuthorizationCode;
  readonly status: 'BLOCKED_AUTH' | 'DEPRECATED';
  readonly reason: string;
  readonly factMode: 'INTERNAL_SIMULATION';
}

interface FeatureRule {
  readonly code: CatalogAuthorizationCode;
  readonly status: 'BLOCKED_AUTH' | 'DEPRECATED';
  readonly reason: string;
}

const RULES: Readonly<Record<CatalogAuthorizationFeature, FeatureRule>> = {
  COMMISSION_BUNDLE: {
    code: 'AUTHORIZATION_REQUIRED',
    status: 'BLOCKED_AUTH',
    reason:
      'PRD 0.3 downgraded CAT-006 from P1 to P0.5; founder authorization is required before commissioned bundles/add-ons may be enabled.',
  },
  STOCK_PURCHASE_LIMIT: {
    code: 'AUTHORIZATION_REQUIRED',
    status: 'BLOCKED_AUTH',
    reason:
      'PRD 0.3 downgraded CAT-007 from P1 to P0.5; no external inventory connection or funds-semantics change is authorized.',
  },
  DISCOUNT_COUPON: {
    code: 'FEATURE_DEPRECATED',
    status: 'DEPRECATED',
    reason:
      'DEC-006 excludes coupons from the MVP; no real subsidy, tax or funds offset is authorized.',
  },
};

export function isCatalogAuthorizationFeature(value: unknown): value is CatalogAuthorizationFeature {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RULES, value);
}

/** Pure, fail-closed decision. No caller may obtain `allowed: true` from here. */
export function evaluateCatalogAuthorization(
  feature: CatalogAuthorizationFeature,
): CatalogAuthorizationDecision {
  const rule = isCatalogAuthorizationFeature(feature)
    ? RULES[feature]
    : {
        code: 'FEATURE_UNKNOWN' as const,
        status: 'BLOCKED_AUTH' as const,
        reason: 'Unknown catalog feature is denied by default.',
      };
  return {
    feature,
    allowed: false,
    code: rule.code,
    status: rule.status,
    reason: rule.reason,
    factMode: 'INTERNAL_SIMULATION',
  };
}

/**
 * Injectable boundary. Future feature code must call `assertEnabled` and will
 * receive a hard denial until the founder authorization decision is recorded
 * OUT OF BAND and this rule set is explicitly updated by an authorized change.
 */
@Injectable()
export class CatalogAuthorizationBoundary {
  evaluate(feature: CatalogAuthorizationFeature): CatalogAuthorizationDecision {
    return evaluateCatalogAuthorization(feature);
  }

  assertEnabled(feature: CatalogAuthorizationFeature): never {
    const decision = this.evaluate(feature);
    throw new Error(`CATALOG_AUTHORIZATION_DENIED:${decision.code}:${feature}`);
  }
}
