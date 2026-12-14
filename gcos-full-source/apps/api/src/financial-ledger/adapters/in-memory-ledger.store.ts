import {
  idempotencyIndexIdentity,
  type IdempotencyKey,
  type IdempotencyRecord,
} from '../domain/idempotency';
import type {
  EventStateTransition,
  FinancialEventInput,
  FinancialEventRecord,
} from '../domain/financial-event';
import type { JournalDraft } from '../domain/journal';
import { decideReversalAccount } from '../domain/refund-policy';
import type {
  AuditInput,
  LedgerStore,
  ReversalState,
  StoredJournal,
} from '../ports/ledger-store.port';

/**
 * Offline test double only. It is never represented as PostgreSQL runtime
 * verification. Production writes use PostgresLedgerStore.
 */
export class InMemoryLedgerStore implements LedgerStore {
  private readonly events = new Map<string, FinancialEventRecord>();
  private readonly transitions: EventStateTransition[] = [];
  private readonly idempotency = new Map<string, IdempotencyRecord>();
  private readonly journals = new Map<string, StoredJournal>();
  private readonly observations: Array<Record<string, unknown>> = [];
  private readonly reversalStates = new Map<string, ReversalState>();
  private readonly audits: AuditInput[] = [];

  async getEvent(
    tenantId: string | null,
    scope: string,
    key: string,
  ): Promise<FinancialEventRecord | null> {
    for (const event of this.events.values()) {
      if (
        event.tenantId === tenantId &&
        event.idempotencyScope === scope &&
        event.idempotencyKey === key
      ) {
        return event;
      }
    }
    return null;
  }

  async insertEvent(input: FinancialEventInput, eventId: string): Promise<FinancialEventRecord> {
    const event: FinancialEventRecord = {
      ...input,
      eventId,
      firstDigest: input.digest,
      recordedState: 'OBSERVED',
    };
    this.events.set(eventId, event);
    return event;
  }

  async transitionEvent(transition: EventStateTransition): Promise<void> {
    if (
      this.transitions.some(
        (item) => item.eventId === transition.eventId && item.state === transition.state,
      )
    ) {
      throw new Error('FINANCIAL_STATE_TRANSITION_DUPLICATE');
    }
    this.transitions.push(transition);
  }

  async getIdempotency(key: IdempotencyKey): Promise<IdempotencyRecord | null> {
    return this.idempotency.get(idempotencyIndexIdentity(key)) ?? null;
  }

  async insertIdempotency(record: IdempotencyRecord): Promise<void> {
    const identity = idempotencyIndexIdentity(record.idempotencyKey);
    if (this.idempotency.has(identity)) throw new Error('FINANCIAL_IDEMPOTENCY_DUPLICATE');
    this.idempotency.set(identity, record);
  }

  async finalizeIdempotency(
    key: IdempotencyKey,
    journalId: string | null,
    outcome: IdempotencyRecord['outcome'],
  ): Promise<void> {
    const identity = idempotencyIndexIdentity(key);
    const existing = this.idempotency.get(identity);
    if (!existing) throw new Error('FINANCIAL_IDEMPOTENCY_MISSING');
    this.idempotency.set(identity, { ...existing, firstJournalId: journalId, outcome });
  }

  async getJournal(
    tenantId: string | null,
    scope: string,
    key: string,
  ): Promise<StoredJournal | null> {
    for (const journal of this.journals.values()) {
      const draft = journal.draft;
      if (
        draft.tenantId === tenantId &&
        draft.idempotencyScope === scope &&
        draft.idempotencyKey === key
      ) {
        return journal;
      }
    }
    return null;
  }

  async insertJournal(
    draft: JournalDraft,
    digest: string,
    journalId: string,
  ): Promise<StoredJournal> {
    const stored: StoredJournal = { journalId, digest, draft };
    this.journals.set(journalId, stored);
    return stored;
  }

  async recordObservation(input: {
    tenantId: string;
    accountCode: string;
    sourceEventId: string;
    amountMinor: bigint;
    currency: string;
    providerReference: string;
    payloadSha256: string;
  }): Promise<void> {
    this.observations.push({ ...input });
  }

  async getReversalState(
    _tenantId: string,
    originalJournalId: string,
    currency: string,
  ): Promise<ReversalState | null> {
    return this.reversalStates.get(`${originalJournalId}:${currency}`) ?? null;
  }

  async lockReversalState(
    tenantId: string,
    originalJournalId: string,
    currency: string,
    _feeType: string,
  ): Promise<ReversalState | null> {
    return this.getReversalState(tenantId, originalJournalId, currency);
  }

  async upsertReversalState(
    _tenantId: string,
    state: ReversalState,
    _feeType: string,
  ): Promise<void> {
    this.reversalStates.set(`${state.originalJournalId}:${state.currency}`, state);
  }

  async writeAudit(input: AuditInput): Promise<void> {
    this.audits.push(input);
  }

  async resolveReversalAccounts(input: {
    tenantId: string;
    originalJournalId: string;
    originalArCode: string;
    contraRevenueCode: string;
    delta: bigint;
    arOutstandingMinor: bigint;
    providerRefundConfirmed: boolean;
    providerFundSource:
      'MERCHANT_PROCEEDS' | 'GCOS_CASH_CLEARING' | 'GCOS_SETTLEMENT_RECEIVABLE' | 'UNKNOWN';
  }): Promise<{ debitAccountCode: string; creditAccountCode: string }> {
    const decision = decideReversalAccount({
      ...input,
      gcosFeePortionMinor: input.delta,
      settlementReceivableCode: '1300-GCOS-CASH-CLEARING',
    });
    if (decision.kind !== 'REVERSAL')
      throw new Error(decision.kind === 'NO_JOURNAL' ? 'NO_REVERSAL_JOURNAL' : decision.reason);
    return {
      debitAccountCode: decision.debitAccountCode,
      creditAccountCode: decision.creditAccountCode,
    };
  }

  getObservations(): readonly Record<string, unknown>[] {
    return this.observations;
  }

  getAudits(): readonly AuditInput[] {
    return this.audits;
  }

  getTransitions(): readonly EventStateTransition[] {
    return this.transitions;
  }

  getJournals(): readonly StoredJournal[] {
    return [...this.journals.values()];
  }

  getReversalStates(): readonly ReversalState[] {
    return [...this.reversalStates.values()];
  }
}
