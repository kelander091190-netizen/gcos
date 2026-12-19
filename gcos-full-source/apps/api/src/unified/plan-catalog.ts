import type { PlanSnapshot } from './subscription';

/**
 * P0-01 — SERVER-AUTHORITATIVE SaaS plan catalogue.
 *
 * The subscription domain already has a `PlanSnapshot` value type but no
 * authoritative source: the merchant DTO carried features/entitlements/
 * usageLimits and `SubscriptionService.planFrom()` copied them verbatim. That
 * let a merchant grant itself any entitlement or quota.
 *
 * This module is the single source of truth for *what a plan means*. It is a
 * pure, deterministic, in-process catalogue (INTERNAL_SIMULATION: no pricing,
 * no money, no external provider). Client requests may only carry a planId and
 * a planVersion; every plan field is derived here at runtime.
 *
 * Design constraints honoured:
 *  - No parallel subscription system: this only supplies PlanSnapshot values
 *    to the existing SubscriptionService / domain functions.
 *  - No product-catalog duplication: `apps/api/src/product` is the merchant
 *    *goods* catalogue (SKUs, stock, categories), a different aggregate.
 *  - Snapshots are deep-copied on resolution so no caller can mutate the
 *    catalogue; historic subscriptions keep their own persisted snapshot.
 */

export type PlanStatus = 'ACTIVE' | 'DISABLED';

export interface PlanDefinition {
  readonly planId: string;
  readonly version: string;
  readonly name: string;
  readonly status: PlanStatus;
  readonly effectiveAt: string;
  readonly features: readonly string[];
  readonly entitlements: readonly string[];
  readonly usageLimits: Readonly<Record<string, number>>;
  readonly allowPause: boolean;
  readonly allowDowngrade: boolean;
}

/**
 * Immutable catalogue entries. Values are pinned to the existing domain test
 * fixtures so the pre-existing subscription lifecycle / PG16 tests keep their
 * documented semantics while becoming server-authoritative. `growth@v1` is a
 * genuinely larger tier used by the E2E upgrade acceptance.
 */
const DEFINITIONS: readonly PlanDefinition[] = Object.freeze([
  Object.freeze({
    planId: 'starter',
    version: 'v1',
    name: 'Starter',
    status: 'ACTIVE',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    features: Object.freeze(['storefront', 'analytics']),
    entitlements: Object.freeze(['export_csv']),
    usageLimits: Object.freeze({
      api_calls: 1000,
      storage_mb: 100,
      file_storage_mb: 100,
      FILE_STORAGE_MB: 100,
    }),
    allowPause: true,
    allowDowngrade: false,
  }),
  Object.freeze({
    planId: 'starter',
    version: 'v0',
    name: 'Starter (legacy)',
    status: 'ACTIVE',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    features: Object.freeze(['storefront']),
    entitlements: Object.freeze([]),
    usageLimits: Object.freeze({ api_calls: 100 }),
    allowPause: true,
    allowDowngrade: false,
  }),
  Object.freeze({
    planId: 'core',
    version: 'v1',
    name: 'Core',
    status: 'ACTIVE',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    features: Object.freeze(['STORE_BUILDER']),
    entitlements: Object.freeze(['W3_PUBLISH', 'ADVANCED_REPORTS']),
    usageLimits: Object.freeze({ file_storage_mb: 100, FILE_STORAGE_MB: 100, API_CALLS: 1000 }),
    allowPause: true,
    allowDowngrade: true,
  }),
  // Downgrade target pinned to the existing lifecycle test contract: fewer
  // entitlements and a lower FILE_STORAGE_MB so the over-limit hint is real.
  Object.freeze({
    planId: 'core',
    version: 'v2',
    name: 'Core v2',
    status: 'ACTIVE',
    effectiveAt: '2026-02-01T00:00:00.000Z',
    features: Object.freeze(['STORE_BUILDER']),
    entitlements: Object.freeze([]),
    usageLimits: Object.freeze({ file_storage_mb: 50, FILE_STORAGE_MB: 50, API_CALLS: 1000 }),
    allowPause: true,
    allowDowngrade: true,
  }),
  Object.freeze({
    planId: 'u-pg-suite',
    version: 'v1',
    name: 'PG Integration Suite',
    status: 'ACTIVE',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    features: Object.freeze(['storefront', 'analytics']),
    entitlements: Object.freeze(['export_csv']),
    usageLimits: Object.freeze({ api_calls: 500 }),
    allowPause: true,
    allowDowngrade: false,
  }),
  // Higher tier for E2E upgrade acceptance; larger quota, more entitlements.
  Object.freeze({
    planId: 'growth',
    version: 'v1',
    name: 'Growth',
    status: 'ACTIVE',
    effectiveAt: '2026-03-01T00:00:00.000Z',
    features: Object.freeze(['STORE_BUILDER', 'ADVANCED_ANALYTICS']),
    entitlements: Object.freeze(['W3_PUBLISH', 'ADVANCED_REPORTS', 'PRIORITY_SUPPORT']),
    usageLimits: Object.freeze({
      file_storage_mb: 500,
      FILE_STORAGE_MB: 500,
      API_CALLS: 5000,
      video_publish: 2,
      post_publish: 2,
    }),
    allowPause: true,
    allowDowngrade: true,
  }),
  // Disabled plan: must be rejected for new subscriptions (P0-01 acceptance).
  Object.freeze({
    planId: 'legacy',
    version: 'v1',
    name: 'Legacy (retired)',
    status: 'DISABLED',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    features: Object.freeze(['storefront']),
    entitlements: Object.freeze([]),
    usageLimits: Object.freeze({ api_calls: 100 }),
    allowPause: false,
    allowDowngrade: false,
  }),
]);

const BY_KEY = new Map<string, PlanDefinition>(
  DEFINITIONS.map((definition) => [`${definition.planId}@${definition.version}`, definition]),
);

export type PlanCatalogCode = 'PLAN_FOUND' | 'PLAN_NOT_FOUND' | 'PLAN_NOT_SELLABLE';

export interface PlanResolution {
  readonly code: PlanCatalogCode;
  readonly definition: PlanDefinition | null;
}

/** Read-only lookup by exact planId + version. Never throws; caller decides. */
export function resolvePlan(planId: string, version: string): PlanResolution {
  const definition = BY_KEY.get(`${planId}@${version}`) ?? null;
  if (!definition) return { code: 'PLAN_NOT_FOUND', definition: null };
  if (definition.status !== 'ACTIVE') {
    return { code: 'PLAN_NOT_SELLABLE', definition: null };
  }
  return { code: 'PLAN_FOUND', definition };
}

/**
 * Materialise the authoritative snapshot from a catalogue definition.
 * A fresh deep copy is returned every call so a persisted subscription can
 * never alias / mutate the catalogue entry.
 */
export function planSnapshot(definition: PlanDefinition): PlanSnapshot {
  return {
    planId: definition.planId,
    version: definition.version,
    features: [...definition.features],
    entitlements: [...definition.entitlements],
    usageLimits: { ...definition.usageLimits },
    allowPause: definition.allowPause,
    allowDowngrade: definition.allowDowngrade,
  };
}

/** Version ordering for UPGRADE / DOWNGRADE direction hints (same planId only). */
export function comparePlanVersion(left: string, right: string): number {
  const parse = (version: string): number[] => {
    const match = /^v([0-9]+(?:\.[0-9]+){0,3})$/.exec(version);
    if (!match) return [];
    return match[1].split('.').map((part) => Number(part));
  };
  const a = parse(left);
  const b = parse(right);
  if (a.length === 0 || b.length === 0) return 0;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

/** Exposed for diagnostics/E2E only; returns frozen definitions (do not mutate). */
export function listPlanCatalog(): readonly PlanDefinition[] {
  return DEFINITIONS;
}
