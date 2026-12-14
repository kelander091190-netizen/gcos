/**
 * Phase33 integration (team-lead): fee domain module.
 *
 * Fee calculation is INTERNAL_SIMULATION / OBSERVATION_ONLY — it never
 * charges, never moves money and never proves GCOS collected a fee. The
 * repository defaults to InMemory; the Postgres adapter (0052 table) is left
 * un-wired until an explicit online cutover authorization. Fail-closed: no
 * silent dual write and no runtime fallback between adapters.
 */
import { Module } from '@nestjs/common';
import { FEE_SNAPSHOT_REPOSITORY_PORT } from './fee-snapshot.port';
import { InMemoryFeeSnapshotAdapter } from './in-memory-fee-snapshot.adapter';
import { FeeSnapshotService } from './fee-snapshot.service';

@Module({
  providers: [
    InMemoryFeeSnapshotAdapter,
    {
      provide: FEE_SNAPSHOT_REPOSITORY_PORT,
      useExisting: InMemoryFeeSnapshotAdapter,
    },
    FeeSnapshotService,
  ],
  exports: [FeeSnapshotService, FEE_SNAPSHOT_REPOSITORY_PORT],
})
export class FeesModule {}
