import { Injectable } from '@nestjs/common';
import type { UnknownRecoveryEvidencePort } from '../refund.ports';
import type { UnknownRecoveryEvidenceResult } from '../refund-unknown-evidence';

/**
 * P0-A production evidence adapter.
 *
 * There is no authorised Provider retrieve contract, capability registry or
 * real Provider credential in this phase. Therefore every recovery attempt is
 * denied before any financial transition, posting or entitlement revocation.
 * This is intentional fail-closed containment, not a Provider integration.
 */
@Injectable()
export class FailClosedUnknownRecoveryEvidenceAdapter implements UnknownRecoveryEvidencePort {
  async retrieve(): Promise<UnknownRecoveryEvidenceResult> {
    return {
      kind: 'UNAVAILABLE',
      reasonCode: 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
    };
  }
}
