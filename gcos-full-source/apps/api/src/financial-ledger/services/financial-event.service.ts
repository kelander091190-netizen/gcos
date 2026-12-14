import { newUlid } from '@gcos/shared';
import {
  assertFinancialEventInput,
  createRecordedEvent,
  type FinancialEventInput,
  type FinancialEventRecord,
} from '../domain/financial-event';
import { evaluateIdempotency, type IdempotencyKey } from '../domain/idempotency';
import type { LedgerStore } from '../ports/ledger-store.port';

export type RecordEventResult =
  | { readonly kind: 'INSERTED'; readonly event: FinancialEventRecord }
  | { readonly kind: 'DUPLICATE_NOOP'; readonly event: FinancialEventRecord }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly firstDigest: string }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string };

export class FinancialEventService {
  constructor(private readonly store: LedgerStore) {}

  async record(input: FinancialEventInput, key: IdempotencyKey): Promise<RecordEventResult> {
    try {
      assertFinancialEventInput(input);
    } catch (error) {
      return { kind: 'NEEDS_REVIEW', reason: (error as Error).message };
    }

    const existingEvent = await this.store.getEvent(
      input.tenantId,
      input.idempotencyScope,
      input.idempotencyKey,
    );
    const existingIdempotency = await this.store.getIdempotency(key);
    const decision = evaluateIdempotency(existingIdempotency, input.digest);

    if (decision.kind === 'FINANCIAL_IDEMPOTENCY_CONFLICT') {
      return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', firstDigest: decision.firstDigest };
    }
    if (existingEvent) {
      if (existingEvent.firstDigest !== input.digest) {
        return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', firstDigest: existingEvent.firstDigest };
      }
      return { kind: 'DUPLICATE_NOOP', event: existingEvent };
    }
    if (decision.kind === 'DUPLICATE_NOOP') {
      return {
        kind: 'DUPLICATE_NOOP',
        event: createRecordedEvent(existingIdempotency!.firstEventId, input),
      };
    }

    const event = await this.store.insertEvent(input, newUlid());
    await this.store.insertIdempotency({
      idempotencyKey: key,
      requestHash: input.digest,
      firstEventId: event.eventId,
      firstJournalId: null,
      outcome: 'INSERTED',
    });
    return { kind: 'INSERTED', event };
  }

  async markNeedsReview(eventId: string, tenantId: string | null, reason: string): Promise<void> {
    await this.store.transitionEvent({
      transitionId: newUlid(),
      eventId,
      tenantId,
      ownerScope: tenantId ? 'TENANT' : 'PLATFORM',
      state: 'NEEDS_REVIEW',
      reasonCode: reason,
      evidenceRef: null,
    });
  }
}
