/** Port for append-only fee snapshots. Persistence is OBSERVATION_ONLY. */
import type { FeeSnapshot } from './fee-policy.types';

export const FEE_SNAPSHOT_REPOSITORY_PORT = 'FEE_SNAPSHOT_REPOSITORY_PORT';

export interface FeeSnapshotSaveInput {
  /** Must equal snapshot.snapshotKey; callers cannot forge another tenant. */
  readonly tenantId: string | null;
  readonly snapshot: FeeSnapshot;
}

export interface FeeSnapshotQuery {
  readonly tenantId: string | null;
  readonly orderId: string | null;
  readonly currency: string | null;
  readonly limit: number;
}

export interface FeeSnapshotRepositoryPort {
  /** Append a snapshot. Replays of the same snapshotKey are a no-op (idempotent). */
  save(
    input: FeeSnapshotSaveInput,
  ): Promise<{ readonly snapshot: FeeSnapshot; readonly duplicate: boolean }>;
  /** Exact lookup by idempotency key; null when absent. */
  getBySnapshotKey(snapshotKey: string, tenantId: string | null): Promise<FeeSnapshot | null>;
  /** Read-only list with server-supplied tenant scoping. */
  list(query: FeeSnapshotQuery): Promise<readonly FeeSnapshot[]>;
}
