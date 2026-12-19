/** Work package D — observation-only composition root; no ledger writes. */
import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../../db/database.module';
import { PlatformGuard } from '../../platform/platform.guard';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { ReconciliationService } from '../services/reconciliation.service';
import { FinancialObservationController } from './financial-observation.controller';
import { ReconciliationDifferencesController } from './reconciliation-differences.controller';
import { ReconciliationDifferenceService } from './reconciliation-difference.service';
import { FinancialObservationReadService } from './financial-observation-read.service';
import { InMemoryFinancialObservationAdapter } from './in-memory-financial-observation.adapter';
import { PostgresReconciliationReadAdapter } from './postgres-reconciliation-read.adapter';
import { PostgresReconciliationWriteAdapter } from './postgres-reconciliation-write.adapter';
import {
  FINANCIAL_OBSERVATION_PORT,
  FINANCIAL_RECONCILIATION_READ_PORT,
} from './observation.tokens';
import {
  ESCALATION_STORE,
  InMemoryEscalationStore,
  PostgresEscalationStore,
  ReconciliationCaseCommandService,
} from './reconciliation-case-commands';
import { ReconciliationCaseCommandsController } from './reconciliation-case-commands.controller';

/**
 * Phase-2 P1: the reconciliation read port is backed by the 0024
 * reconciliation_case table (fail-closed if unreadable), and ReconciliationService
 * is wired to the SECURITY DEFINER open-case function via its write adapter.
 * Financial OBSERVATION rows remain in-memory (source-kind labelled), because
 * no external provider/settlement feed exists in INTERNAL_SIMULATION.
 */
@Module({
  controllers: [
    FinancialObservationController,
    ReconciliationDifferencesController,
    ReconciliationCaseCommandsController,
  ],
  providers: [
    PlatformGuard,
    CommercialPlatformGuard,
    { provide: FINANCIAL_OBSERVATION_PORT, useClass: InMemoryFinancialObservationAdapter },
    {
      provide: FINANCIAL_RECONCILIATION_READ_PORT,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresReconciliationReadAdapter(pool),
    },
    {
      provide: PostgresReconciliationWriteAdapter,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresReconciliationWriteAdapter(pool),
    },
    {
      provide: ReconciliationService,
      inject: [PostgresReconciliationWriteAdapter],
      useFactory: (write: PostgresReconciliationWriteAdapter) => new ReconciliationService(write),
    },
    ReconciliationDifferenceService,
    FinancialObservationReadService,
    InMemoryEscalationStore,
    {
      provide: ESCALATION_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresEscalationStore(pool),
    },
    ReconciliationCaseCommandService,
  ],
  exports: [
    FinancialObservationReadService,
    ReconciliationService,
    ReconciliationDifferenceService,
    ReconciliationCaseCommandService,
  ],
})
export class FinancialObservationModule {}
