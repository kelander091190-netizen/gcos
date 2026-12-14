/**
 * Work package D — observation-only recovery evaluation.
 *
 * The runner asks the frozen classifier for a classification and returns it
 * verbatim. It never writes a journal entry, never changes an operation state
 * and never attempts to repair partial facts. A partial presence is reported
 * as FAIL_CLOSED for a human decision.
 */
import {
  type RecoveryClassification,
  type SettlementEvidencePresence,
} from '../services/ledger-recovery.service';
import {
  LedgerRecoveryWorker,
  type LedgerRecoveryContext,
} from '../workers/ledger-recovery.worker';

export interface LedgerRecoveryEvaluation {
  readonly operationId: string;
  readonly classification: RecoveryClassification;
  readonly mode: 'OBSERVATION_ONLY';
  readonly sideEffects: 'NONE';
}

export class LedgerRecoveryRunner {
  constructor(private readonly worker: LedgerRecoveryWorker) {}

  async evaluate(
    context: LedgerRecoveryContext,
    loadPresence: () => Promise<SettlementEvidencePresence>,
  ): Promise<LedgerRecoveryEvaluation> {
    const classification = await this.worker.evaluate(context, loadPresence);
    return {
      operationId: context.operationId,
      classification,
      mode: 'OBSERVATION_ONLY',
      sideEffects: 'NONE',
    };
  }
}
