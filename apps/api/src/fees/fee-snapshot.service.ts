/** Phase33 C — compute + append-only record orchestration (observation only). */
import { Inject, Injectable } from '@nestjs/common';
import { computeFee } from './fee-policy';
import type {
  FeeComputationInput,
  FeeComputationOutcome,
  FeePolicy,
  FeeSnapshot,
} from './fee-policy.types';
import {
  FEE_SNAPSHOT_REPOSITORY_PORT,
  type FeeSnapshotQuery,
  type FeeSnapshotRepositoryPort,
} from './fee-snapshot.port';

@Injectable()
export class FeeSnapshotService {
  constructor(
    @Inject(FEE_SNAPSHOT_REPOSITORY_PORT) private readonly repository: FeeSnapshotRepositoryPort,
  ) {}

  /** Compute a snapshot then append it. A failed simulation is never persisted. */
  async computeAndRecord(
    policy: FeePolicy,
    input: FeeComputationInput,
    tenantId: string | null,
  ): Promise<FeeComputationOutcome> {
    const outcome = computeFee(policy, input);
    if (!outcome.ok) return outcome;
    await this.repository.save({ tenantId, snapshot: outcome.snapshot });
    return outcome;
  }

  async getBySnapshotKey(
    snapshotKey: string,
    tenantId: string | null,
  ): Promise<FeeSnapshot | null> {
    return this.repository.getBySnapshotKey(snapshotKey, tenantId);
  }

  async list(query: FeeSnapshotQuery): Promise<readonly FeeSnapshot[]> {
    return this.repository.list(query);
  }
}
