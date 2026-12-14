export interface SettlementEvidencePresence {
  readonly financialEvent: boolean;
  readonly orderPaid: boolean;
  readonly entitlement: boolean;
  readonly bridge: boolean;
  readonly journal: boolean;
  readonly journalLines: boolean;
  readonly stateTransition: boolean;
  readonly idempotency: boolean;
  readonly audit: boolean;
}

export type RecoveryClassification =
  | { readonly kind: 'CONFIRMED_COMMITTED' }
  | { readonly kind: 'RETRY_ALLOWED' }
  | {
      readonly kind: 'FAIL_CLOSED';
      readonly missing: readonly string[];
      readonly partial: readonly string[];
    };

const EVIDENCE_KEYS = Object.keys({
  financialEvent: true,
  orderPaid: true,
  entitlement: true,
  bridge: true,
  journal: true,
  journalLines: true,
  stateTransition: true,
  idempotency: true,
  audit: true,
}) as Array<keyof SettlementEvidencePresence>;

/**
 * UNKNOWN recovery uses a fresh authoritative read. Absence of every object
 * permits same-key retry; partial presence is a fail-closed security event.
 */
export class LedgerRecoveryService {
  classify(presence: SettlementEvidencePresence): RecoveryClassification {
    const present = EVIDENCE_KEYS.filter((key) => presence[key]);
    const missing = EVIDENCE_KEYS.filter((key) => !presence[key]);
    if (present.length === EVIDENCE_KEYS.length) return { kind: 'CONFIRMED_COMMITTED' };
    if (missing.length === EVIDENCE_KEYS.length) return { kind: 'RETRY_ALLOWED' };
    return { kind: 'FAIL_CLOSED', missing, partial: present };
  }
}
