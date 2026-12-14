/** Work package D — composition root for observation-only ledger recovery. */
import { Module } from '@nestjs/common';
import { FinancialLedgerModule } from '../financial-ledger.module';
import { FINANCIAL_LEDGER_RECOVERY_WORKER } from '../financial-ledger.tokens';
import type { LedgerRecoveryWorker } from '../workers/ledger-recovery.worker';
import { LedgerRecoveryRunner } from './ledger-recovery-runner';
import { FINANCIAL_RECOVERY_RUNNER } from './observation.tokens';

@Module({
  imports: [FinancialLedgerModule],
  providers: [
    {
      provide: FINANCIAL_RECOVERY_RUNNER,
      inject: [FINANCIAL_LEDGER_RECOVERY_WORKER],
      useFactory: (worker: LedgerRecoveryWorker) => new LedgerRecoveryRunner(worker),
    },
  ],
  exports: [FINANCIAL_RECOVERY_RUNNER],
})
export class FinancialRecoveryModule {}
