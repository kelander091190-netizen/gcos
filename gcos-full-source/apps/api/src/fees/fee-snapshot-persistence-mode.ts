/**
 * Rollout mode for the FeeSnapshot persistence slice.
 *
 * - memory   : InMemoryFeeSnapshotAdapter is the sole authority (default).
 * - postgres : Migration 0052 `public.fee_snapshot` table is the sole
 *              authority; invalid config fails closed at module construction.
 *
 * This is a per-slice switch. It does NOT change SUBSCRIPTION_PERSISTENCE_MODE
 * or any other existing mode, and it never performs a dual write. `memory` is
 * the default so an unconfigured environment cannot accidentally depend on
 * 0052. Postgres is opt-in only via an explicit env value; enabling it does NOT
 * register any ledger migration or authorize real money movement — fee
 * snapshots remain OBSERVATION_ONLY / INTERNAL_SIMULATION with no charging.
 */
export const FEE_SNAPSHOT_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type FeeSnapshotPersistenceMode = (typeof FEE_SNAPSHOT_PERSISTENCE_MODES)[number];

export const FEE_SNAPSHOT_PERSISTENCE_MODE_ENV = 'FEE_SNAPSHOT_PERSISTENCE_MODE';

export function readFeeSnapshotPersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): FeeSnapshotPersistenceMode {
  const raw = (env[FEE_SNAPSHOT_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((FEE_SNAPSHOT_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as FeeSnapshotPersistenceMode;
  }
  throw new Error('FEE_SNAPSHOT_PERSISTENCE_MODE_INVALID');
}
