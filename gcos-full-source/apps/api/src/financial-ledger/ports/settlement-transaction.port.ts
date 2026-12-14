import type {
  EventStateTransition,
  FinancialEventInput,
  FinancialEventState,
} from '../domain/financial-event';
import type { IdempotencyKey } from '../domain/idempotency';
import type { JournalDraft } from '../domain/journal';
import type { AuditInput } from './ledger-store.port';
import type {
  MockOrderBindingInput,
  RecordedMockOrderBinding,
} from '../../order-binding/order-binding.domain';

export interface OrderCasInput {
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderNo: string;
  readonly expectedStates: readonly string[];
}

export type OrderCasResult = 'UPDATED' | 'ALREADY_PAID' | 'REJECTED';

export interface EntitlementInput {
  readonly tenantId: string;
  readonly orderId: string;
}

export interface BridgeInput {
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderNo: string;
}

/**
 * Single-transaction settlement contract from FINAL_DECISION_RESOLUTION DR-FL-010.
 * Every implementation method must run on the same database transaction.
 */
export interface SettlementTransaction {
  recordFinancialEvent(input: FinancialEventInput): Promise<string>;
  recordFinancialObservation(input: {
    readonly tenantId: string;
    readonly accountCode: string;
    readonly sourceEventId: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly providerReference: string;
    readonly payloadSha256: string;
  }): Promise<void>;
  recordOrderBinding(input: MockOrderBindingInput): Promise<RecordedMockOrderBinding>;
  casOrderToPaid(input: OrderCasInput): Promise<OrderCasResult>;
  ensureEntitlement(input: EntitlementInput): Promise<void>;
  advanceBridge(input: BridgeInput): Promise<void>;
  postJournal(draft: JournalDraft, digest: string): Promise<string>;
  transitionEvent(eventId: string, state: FinancialEventState): Promise<void>;
  finalizeIdempotency(key: IdempotencyKey, journalId: string, outcome: string): Promise<void>;
  writeAudit(input: AuditInput): Promise<void>;
  appendTransition(transition: EventStateTransition): Promise<void>;
}
