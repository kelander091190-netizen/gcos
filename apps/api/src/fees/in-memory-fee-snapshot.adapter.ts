import type { FeeSnapshot } from './fee-policy.types';
import type {
  FeeSnapshotQuery,
  FeeSnapshotRepositoryPort,
  FeeSnapshotSaveInput,
} from './fee-snapshot.port';

interface StoredRow {
  readonly tenantId: string | null;
  readonly orderId: string | null;
  readonly snapshot: FeeSnapshot;
}

/**
 * In-memory adapter for INTERNAL_SIMULATION. Frozen snapshots are stored by
 * reference (they are already immutable); no recomputation or mutation occurs.
 */
export class InMemoryFeeSnapshotAdapter implements FeeSnapshotRepositoryPort {
  private readonly rows: StoredRow[] = [];

  async save(
    input: FeeSnapshotSaveInput,
  ): Promise<{ readonly snapshot: FeeSnapshot; readonly duplicate: boolean }> {
    const existing = this.rows.find(
      (row) =>
        row.snapshot.snapshotKey === input.snapshot.snapshotKey && row.tenantId === input.tenantId,
    );
    if (existing) return { snapshot: Object.freeze({ ...existing.snapshot }), duplicate: true };
    const stored: StoredRow = {
      tenantId: input.tenantId,
      orderId: null,
      snapshot: Object.freeze({ ...input.snapshot }),
    };
    this.rows.push(stored);
    return { snapshot: Object.freeze({ ...stored.snapshot }), duplicate: false };
  }

  async getBySnapshotKey(
    snapshotKey: string,
    tenantId: string | null,
  ): Promise<FeeSnapshot | null> {
    const row = this.rows.find(
      (item) => item.snapshot.snapshotKey === snapshotKey && item.tenantId === tenantId,
    );
    return row ? Object.freeze({ ...row.snapshot }) : null;
  }

  async list(query: FeeSnapshotQuery): Promise<readonly FeeSnapshot[]> {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit)));
    return this.rows
      .filter(
        (row) =>
          row.tenantId === query.tenantId &&
          (query.orderId === null || row.orderId === query.orderId) &&
          (query.currency === null || row.snapshot.currency === query.currency),
      )
      .slice(0, limit)
      .map((row) => Object.freeze({ ...row.snapshot }));
  }

  /** Test-only introspection: no mutation method is exposed on the port. */
  size(): number {
    return this.rows.length;
  }
}
