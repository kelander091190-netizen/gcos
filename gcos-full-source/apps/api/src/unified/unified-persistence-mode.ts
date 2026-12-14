/**
 * Rollout mode for the subscription / usage / incident persistence slice.
 *
 * - memory   : in-process repositories are the sole authority (default).
 * - postgres : Migration 0044 tables are the sole authority; invalid config
 *              fails closed at module construction time.
 *
 * This is a per-slice switch. It does NOT change OPS_PERSISTENCE_MODE,
 * ACCOUNT_LIFECYCLE_PERSISTENCE_MODE, FULFILLMENT_PERSISTENCE_MODE or any other
 * existing mode, and it never performs a dual write.
 */
export const UNIFIED_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type UnifiedPersistenceMode = (typeof UNIFIED_PERSISTENCE_MODES)[number];

export const UNIFIED_PERSISTENCE_MODE_ENV = 'SUBSCRIPTION_PERSISTENCE_MODE';

export function readUnifiedPersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): UnifiedPersistenceMode {
  const raw = (env[UNIFIED_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((UNIFIED_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as UnifiedPersistenceMode;
  }
  throw new Error('SUBSCRIPTION_PERSISTENCE_MODE_INVALID');
}
