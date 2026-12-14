import { newUlid } from '@gcos/shared';
import type { ReconciliationCaseInput, ReconciliationPort } from '../ports/reconciliation.port';

/** Differences are never auto-posted; a human-approved case is mandatory. */
export class ReconciliationService {
  constructor(private readonly port: ReconciliationPort) {}

  openCase(input: ReconciliationCaseInput): Promise<string> {
    if (input.expectedMinor < 0n || input.actualMinor < 0n) {
      throw new Error('RECONCILIATION_AMOUNT_INVALID');
    }
    if (input.evidenceRefs.length === 0) {
      throw new Error('RECONCILIATION_EVIDENCE_MISSING');
    }
    return this.port.openCase({ ...input, sourceEventId: input.sourceEventId ?? null });
  }

  newCaseId(): string {
    return newUlid();
  }
}
