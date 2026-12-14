import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { PostgresLedgerStore } from './adapters/postgres-ledger.store';
import { QuoteEvidenceProvider } from './adapters/quote-evidence.provider';
import { OrderSettlementLedgerAdapter } from './adapters/order-settlement-ledger.adapter';
import { FinancialLedgerPostingService } from './services/financial-ledger-posting.service';
import { LedgerRecoveryWorker } from './workers/ledger-recovery.worker';
import {
  FINANCIAL_LEDGER_POSTING,
  FINANCIAL_LEDGER_QUOTE_EVIDENCE,
  FINANCIAL_LEDGER_RECOVERY_WORKER,
  FINANCIAL_LEDGER_STORE,
  FINANCIAL_ORDER_SETTLEMENT,
} from './financial-ledger.tokens';

@Module({
  providers: [
    {
      provide: FINANCIAL_LEDGER_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresLedgerStore(pool),
    },
    {
      provide: FINANCIAL_LEDGER_POSTING,
      inject: [FINANCIAL_LEDGER_STORE],
      useFactory: (store: PostgresLedgerStore) => new FinancialLedgerPostingService(store),
    },
    {
      provide: FINANCIAL_LEDGER_QUOTE_EVIDENCE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new QuoteEvidenceProvider(pool),
    },
    {
      provide: FINANCIAL_ORDER_SETTLEMENT,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new OrderSettlementLedgerAdapter(pool),
    },
    {
      provide: FINANCIAL_LEDGER_RECOVERY_WORKER,
      useFactory: () => new LedgerRecoveryWorker('gcos-financial-recovery'),
    },
  ],
  exports: [
    FINANCIAL_LEDGER_STORE,
    FINANCIAL_LEDGER_POSTING,
    FINANCIAL_LEDGER_QUOTE_EVIDENCE,
    FINANCIAL_LEDGER_RECOVERY_WORKER,
    FINANCIAL_ORDER_SETTLEMENT,
  ],
})
export class FinancialLedgerModule {}
