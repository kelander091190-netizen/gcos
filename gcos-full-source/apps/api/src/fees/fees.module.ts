/**
 * Phase33 integration (team-lead): fee domain module.
 *
 * Fee calculation is INTERNAL_SIMULATION / OBSERVATION_ONLY — it never
 * charges, never moves money and never proves GCOS collected a fee. The
 * repository defaults to InMemory; the Postgres adapter (0052 table) is opt-in
 * only via FEE_SNAPSHOT_PERSISTENCE_MODE=postgres with an explicit online
 * cutover authorization. Fail-closed: no silent dual write and no runtime
 * fallback between adapters.
 */
import { Module } from '@nestjs/common';
import { FEE_SNAPSHOT_REPOSITORY_PORT } from './fee-snapshot.port';
import { InMemoryFeeSnapshotAdapter } from './in-memory-fee-snapshot.adapter';
import { PostgresFeeSnapshotAdapter } from './postgres-fee-snapshot.adapter';
import { readFeeSnapshotPersistenceMode } from './fee-snapshot-persistence-mode';
import { FeeSnapshotService } from './fee-snapshot.service';

/**
 * Persistence selection is a single fail-closed env switch
 * (FEE_SNAPSHOT_PERSISTENCE_MODE=memory|postgres). The two adapters are never
 * wired together as an authority pair: there is no dual write and no silent
 * fallback. `memory` is the default so an unconfigured environment cannot
 * depend on 0052. Invalid mode throws at module construction.
 */
@Module({
  providers: [
    InMemoryFeeSnapshotAdapter,
    PostgresFeeSnapshotAdapter,
    {
      provide: FEE_SNAPSHOT_REPOSITORY_PORT,
      inject: [InMemoryFeeSnapshotAdapter, PostgresFeeSnapshotAdapter],
      useFactory: (
        memory: InMemoryFeeSnapshotAdapter,
        postgres: PostgresFeeSnapshotAdapter,
      ) => (readFeeSnapshotPersistenceMode() === 'postgres' ? postgres : memory),
    },
    FeeSnapshotService,
  ],
  exports: [FeeSnapshotService, FEE_SNAPSHOT_REPOSITORY_PORT],
})
export class FeesModule {}
