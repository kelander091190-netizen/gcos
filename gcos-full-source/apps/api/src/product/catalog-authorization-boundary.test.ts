import { describe, expect, it } from 'vitest';
import {
  CatalogAuthorizationBoundary,
  evaluateCatalogAuthorization,
  isCatalogAuthorizationFeature,
  type CatalogAuthorizationFeature,
} from './catalog-authorization-boundary';

/**
 * CAT-006/007/008: the internal authorization boundary must deny every
 * feature until founder authorization is recorded out of band. No test may
 * observe `allowed: true`, an enablement path, or any funds/inventory effect.
 */
describe('CAT-006/007/008 catalog authorization boundary', () => {
  const features: CatalogAuthorizationFeature[] = [
    'COMMISSION_BUNDLE',
    'STOCK_PURCHASE_LIMIT',
    'DISCOUNT_COUPON',
  ];

  it('keeps all three blocked features fail-closed', () => {
    for (const feature of features) {
      const decision = evaluateCatalogAuthorization(feature);
      expect(decision.allowed).toBe(false);
      expect(decision.feature).toBe(feature);
      expect(decision.factMode).toBe('INTERNAL_SIMULATION');
    }
  });

  it('marks CAT-006/007 as BLOCKED_AUTH and CAT-008 as DEPRECATED', () => {
    expect(evaluateCatalogAuthorization('COMMISSION_BUNDLE').status).toBe('BLOCKED_AUTH');
    expect(evaluateCatalogAuthorization('STOCK_PURCHASE_LIMIT').status).toBe('BLOCKED_AUTH');
    const coupon = evaluateCatalogAuthorization('DISCOUNT_COUPON');
    expect(coupon.status).toBe('DEPRECATED');
    expect(coupon.code).toBe('FEATURE_DEPRECATED');
  });

  it('denies unknown features by default', () => {
    expect(isCatalogAuthorizationFeature('UNKNOWN' as never)).toBe(false);
    const decision = evaluateCatalogAuthorization('UNKNOWN' as never);
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('FEATURE_UNKNOWN');
  });

  it('never exposes an enablement path through the injectable boundary', () => {
    const boundary = new CatalogAuthorizationBoundary();
    for (const feature of features) {
      expect(boundary.evaluate(feature).allowed).toBe(false);
      expect(() => boundary.assertEnabled(feature)).toThrow(/CATALOG_AUTHORIZATION_DENIED/);
    }
    expect(Object.keys(boundary)).toEqual([]);
  });
});
