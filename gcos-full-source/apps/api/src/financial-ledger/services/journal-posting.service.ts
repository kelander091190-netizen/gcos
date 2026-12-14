import { newUlid } from '@gcos/shared';
import { computeJournalDigest, type JournalDraft } from '../domain/journal';
import type { IdempotencyKey } from '../domain/idempotency';
import type { LedgerStore } from '../ports/ledger-store.port';

export type JournalPostResult =
  | { readonly kind: 'POSTED'; readonly journalId: string }
  | { readonly kind: 'DUPLICATE_NOOP'; readonly journalId: string }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly journalId: null }
  | { readonly kind: 'POSTING_REJECTED'; readonly reason: string; readonly journalId: null };

export class JournalPostingService {
  constructor(private readonly store: LedgerStore) {}

  async post(args: {
    readonly draft: JournalDraft;
    readonly key: IdempotencyKey;
    readonly eventId: string;
    readonly policyVersion: number;
    readonly reasonCode: string;
  }): Promise<JournalPostResult> {
    let digest: string;
    try {
      digest = computeJournalDigest(args.draft);
    } catch (error) {
      return { kind: 'POSTING_REJECTED', reason: (error as Error).message, journalId: null };
    }

    const existing = await this.store.getJournal(
      args.draft.tenantId,
      args.draft.idempotencyScope,
      args.draft.idempotencyKey,
    );
    if (existing) {
      if (existing.digest === digest) {
        return { kind: 'DUPLICATE_NOOP', journalId: existing.journalId };
      }
      return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', journalId: null };
    }

    const journal = await this.store.insertJournal(args.draft, digest, newUlid());
    await this.store.transitionEvent({
      transitionId: newUlid(),
      eventId: args.eventId,
      tenantId: args.draft.tenantId,
      ownerScope: args.draft.ownerScope,
      state: 'POSTED',
      reasonCode: args.reasonCode,
      evidenceRef: journal.journalId,
    });
    await this.store.finalizeIdempotency(args.key, journal.journalId, 'INSERTED');
    await this.store.writeAudit({
      tenantId: args.draft.tenantId,
      ownerScope: args.draft.ownerScope,
      action: 'JOURNAL_POSTED',
      targetTable: 'journal',
      targetId: journal.journalId,
      afterDigest: digest,
      reasonCode: args.reasonCode,
      policyVersion: args.policyVersion,
    });
    return { kind: 'POSTED', journalId: journal.journalId };
  }
}
