import {
  LedgerRecoveryService,
  type RecoveryClassification,
  type SettlementEvidencePresence,
} from '../services/ledger-recovery.service';

export interface LedgerRecoveryContext {
  readonly operationId: string;
  readonly tenantId: string;
  readonly generation: number;
  readonly leaseOwner: string;
}

/**
 * Recovery worker boundary. Runtime DB leasing/generation is provided by the
 * 0024 DEFINER functions; this class supplies the deterministic classification
 * and refuses to auto-repair partial settlement state.
 */
export class LedgerRecoveryWorker {
  private readonly classifier = new LedgerRecoveryService();

  constructor(private readonly workerId: string) {}

  async evaluate(
    _context: LedgerRecoveryContext,
    loadPresence: () => Promise<SettlementEvidencePresence>,
  ): Promise<RecoveryClassification> {
    return this.classifier.classify(await loadPresence());
  }

  get id(): string {
    return this.workerId;
  }
}
