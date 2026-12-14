import type {
  EventStateTransition,
  FinancialEventInput,
  FinancialEventRecord,
  OwnerScope,
} from '../domain/financial-event';
import type { IdempotencyKey, IdempotencyRecord } from '../domain/idempotency';
import type { JournalDraft } from '../domain/journal';
import type { ProviderFundSource } from '../domain/refund-policy';

export interface StoredJournal {
  readonly journalId: string;
  readonly digest: string;
  readonly draft: JournalDraft;
}

export interface ReversalState {
  readonly originalJournalId: string;
  readonly currency: string;
  readonly Rcum: bigint;
  readonly rBPrev: bigint;
  readonly rMPrev: bigint;
  readonly providerEvidenceDigest: string;
  readonly generation: number;
  readonly roundingDeltaScaledB: bigint;
  readonly roundingDeltaScaledM: bigint;
}

export interface AuditInput {
  readonly tenantId: string | null;
  readonly ownerScope: OwnerScope;
  readonly action: string;
  readonly targetTable: string;
  readonly targetId: string;
  readonly afterDigest: string;
  readonly reasonCode: string;
  readonly policyVersion: number;
}

/**
 * Persistence boundary. Production implementation is PostgresLedgerStore.
 * In-memory implementation exists only for offline source tests and is never
 * represented as PostgreSQL runtime verification.
 */
export interface LedgerStore {
  getEvent(
    tenantId: string | null,
    scope: string,
    key: string,
  ): Promise<FinancialEventRecord | null>;
  insertEvent(input: FinancialEventInput, eventId: string): Promise<FinancialEventRecord>;
  transitionEvent(transition: EventStateTransition): Promise<void>;

  getIdempotency(key: IdempotencyKey): Promise<IdempotencyRecord | null>;
  insertIdempotency(record: IdempotencyRecord): Promise<void>;
  finalizeIdempotency(
    key: IdempotencyKey,
    journalId: string | null,
    outcome: IdempotencyRecord['outcome'],
  ): Promise<void>;

  getJournal(tenantId: string | null, scope: string, key: string): Promise<StoredJournal | null>;
  insertJournal(draft: JournalDraft, digest: string, journalId: string): Promise<StoredJournal>;

  recordObservation(input: {
    tenantId: string;
    accountCode: string;
    sourceEventId: string;
    amountMinor: bigint;
    currency: string;
    providerReference: string;
    payloadSha256: string;
  }): Promise<void>;

  getReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
  ): Promise<ReversalState | null>;
  lockReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
    feeType: string,
  ): Promise<ReversalState | null>;
  upsertReversalState(tenantId: string, state: ReversalState, feeType: string): Promise<void>;

  writeAudit(input: AuditInput): Promise<void>;

  resolveReversalAccounts(input: {
    tenantId: string;
    originalJournalId: string;
    originalArCode: string;
    contraRevenueCode: string;
    delta: bigint;
    arOutstandingMinor: bigint;
    providerRefundConfirmed: boolean;
    providerFundSource: ProviderFundSource;
  }): Promise<{ debitAccountCode: string; creditAccountCode: string }>;
}
