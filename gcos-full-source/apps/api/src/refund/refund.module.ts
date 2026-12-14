import { Module } from '@nestjs/common';
import { BuyerModule } from '../buyer/buyer.module';
import { FinancialLedgerModule } from '../financial-ledger/financial-ledger.module';
import { OrderBindingModule } from '../order-binding/order-binding.module';
import { OrderBindingService } from '../order-binding/order-binding.service';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { PlatformGuard } from '../platform/platform.guard';
import { PlatformModule } from '../platform/platform.module';
import { FINANCIAL_LEDGER_POSTING } from '../financial-ledger/financial-ledger.tokens';
import type { LedgerPostingPort } from '../financial-ledger/ports/ledger-posting.port';
import { MockRefundAdapter } from './adapters/mock-refund.adapter';
import { FailClosedUnknownRecoveryEvidenceAdapter } from './adapters/fail-closed-unknown-recovery-evidence.adapter';
import { OrderBindingUnknownRecoveryAdapter } from './adapters/order-binding-unknown-recovery.adapter';
import { PostgresEntitlementRevocationAdapter } from './adapters/postgres-entitlement-revocation.adapter';
import { PostgresRefundRepository } from './adapters/postgres-refund.repository';
import type {
  EntitlementRevocationPort,
  MockRefundPort,
  RefundLedgerPort,
  RefundRepositoryPort,
  UnknownRecoveryBindingPort,
  UnknownRecoveryEvidencePort,
} from './refund.ports';
import { RefundBuyerController } from './refund-buyer.controller';
import { PlatformRefundController } from './platform-refund.controller';
import { RefundService } from './refund.service';
import { RefundLedgerIntegrationService } from './services/refund-ledger-integration.service';
import {
  REFUND_ENTITLEMENT_REVOCATION,
  REFUND_LEDGER,
  REFUND_MOCK_ADAPTER,
  REFUND_REPOSITORY,
  REFUND_UNKNOWN_RECOVERY_BINDING,
  REFUND_UNKNOWN_RECOVERY_EVIDENCE,
} from './refund.tokens';

/**
 * R2 production wiring. Refund persistence and entitlement revocation use the
 * PostgreSQL adapters backed by Migration 0025 controlled DEFINER functions.
 * Mock provider and R1 business semantics are unchanged; no controller in this
 * module touches PAY-SM or PAY-EI.
 */
@Module({
  imports: [BuyerModule, FinancialLedgerModule, OrderBindingModule, PlatformModule],
  controllers: [RefundBuyerController, PlatformRefundController],
  providers: [
    PlatformGuard,
    CommercialPlatformGuard,
    { provide: REFUND_REPOSITORY, useClass: PostgresRefundRepository },
    { provide: REFUND_MOCK_ADAPTER, useClass: MockRefundAdapter },
    { provide: REFUND_ENTITLEMENT_REVOCATION, useClass: PostgresEntitlementRevocationAdapter },
    {
      provide: REFUND_UNKNOWN_RECOVERY_BINDING,
      inject: [OrderBindingService],
      useFactory: (bindings: OrderBindingService): UnknownRecoveryBindingPort =>
        new OrderBindingUnknownRecoveryAdapter(bindings),
    },
    {
      provide: REFUND_UNKNOWN_RECOVERY_EVIDENCE,
      useClass: FailClosedUnknownRecoveryEvidenceAdapter,
    },
    {
      provide: REFUND_LEDGER,
      inject: [REFUND_REPOSITORY, FINANCIAL_LEDGER_POSTING],
      useFactory: (repository: RefundRepositoryPort, posting: LedgerPostingPort) =>
        new RefundLedgerIntegrationService(repository, posting),
    },
    {
      provide: RefundService,
      inject: [
        REFUND_REPOSITORY,
        REFUND_MOCK_ADAPTER,
        REFUND_LEDGER,
        REFUND_ENTITLEMENT_REVOCATION,
        REFUND_UNKNOWN_RECOVERY_BINDING,
        REFUND_UNKNOWN_RECOVERY_EVIDENCE,
      ],
      useFactory: (
        repository: RefundRepositoryPort,
        mock: MockRefundPort,
        ledger: RefundLedgerPort,
        entitlement: EntitlementRevocationPort,
        bindingLookup: UnknownRecoveryBindingPort,
        evidenceLookup: UnknownRecoveryEvidencePort,
      ) => new RefundService(repository, mock, ledger, entitlement, bindingLookup, evidenceLookup),
    },
  ],
  exports: [RefundService, REFUND_REPOSITORY, REFUND_LEDGER],
})
export class RefundModule {}
