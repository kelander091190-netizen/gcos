export const LIFECYCLE_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type LifecyclePersistenceMode = (typeof LIFECYCLE_PERSISTENCE_MODES)[number];
export const LIFECYCLE_PERSISTENCE_MODE_ENV = 'ACCOUNT_LIFECYCLE_PERSISTENCE_MODE';

/**
 * Rollout mode for account lifecycle persistence.
 * - memory   : legacy in-memory authority (Phase 6 behaviour, default).
 * - postgres : 0032 account_lifecycle tables are the sole authority; fail-closed.
 *
 * Unknown values fail closed. There is intentionally NO shadow/dual-write mode
 * for lifecycle: a split authority over legal-hold state is not acceptable.
 */
export function readLifecyclePersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): LifecyclePersistenceMode {
  const raw = (env[LIFECYCLE_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((LIFECYCLE_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as LifecyclePersistenceMode;
  }
  throw new Error('LIFECYCLE_PERSISTENCE_MODE_INVALID');
}
