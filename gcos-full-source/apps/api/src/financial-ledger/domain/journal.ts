import { createHash } from 'node:crypto';
import { assertPostableAccount, type JournalDirection } from './account';
import { assertCurrency, assertPositiveMinorAmount, stableStringify } from './money';
import type { OwnerScope } from './financial-event';

export interface JournalLineDraft {
  readonly lineNo: number;
  readonly accountCode: string;
  readonly direction: JournalDirection;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly feeType?: string;
  readonly memo?: string;
}

export interface JournalDraft {
  readonly journalType: string;
  readonly ownerScope: OwnerScope;
  readonly tenantId: string | null;
  readonly currency: string;
  readonly businessDate: string;
  readonly sourceEventId: string;
  readonly reversalOfJournalId: string | null;
  readonly idempotencyScope: string;
  readonly idempotencyKey: string;
  readonly lines: readonly JournalLineDraft[];
}

export function assertJournalBalanced(draft: JournalDraft): void {
  if (draft.ownerScope === 'TENANT' && !draft.tenantId)
    throw new Error('TENANT_JOURNAL_MISSING_TENANT');
  if (draft.ownerScope === 'PLATFORM' && draft.tenantId !== null)
    throw new Error('PLATFORM_JOURNAL_TENANT_NOT_NULL');
  assertCurrency(draft.currency);
  if (!Array.isArray(draft.lines) || draft.lines.length < 2)
    throw new Error('JOURNAL_LINES_INSUFFICIENT');

  let debit = 0n;
  let credit = 0n;
  const seenLineNumbers = new Set<number>();

  for (const line of draft.lines) {
    if (!Number.isInteger(line.lineNo) || line.lineNo <= 0)
      throw new Error('JOURNAL_LINE_NO_INVALID');
    if (seenLineNumbers.has(line.lineNo)) throw new Error('JOURNAL_LINE_NO_DUPLICATE');
    seenLineNumbers.add(line.lineNo);
    if (line.currency !== draft.currency) throw new Error('JOURNAL_CURRENCY_MISMATCH');
    assertCurrency(line.currency);
    assertPositiveMinorAmount(line.amountMinor, `line ${line.lineNo}`);
    assertPostableAccount(line.accountCode);
    if (line.direction === 'DEBIT') debit += line.amountMinor;
    else if (line.direction === 'CREDIT') credit += line.amountMinor;
    else throw new Error('JOURNAL_DIRECTION_INVALID');
  }

  if (debit !== credit) throw new Error('JOURNAL_NOT_BALANCED');
}

export function computeJournalDigest(draft: JournalDraft): string {
  assertJournalBalanced(draft);
  const canonical = stableStringify({
    journalType: draft.journalType,
    ownerScope: draft.ownerScope,
    tenantId: draft.tenantId ?? '',
    currency: draft.currency,
    businessDate: draft.businessDate,
    sourceEventId: draft.sourceEventId,
    reversalOfJournalId: draft.reversalOfJournalId,
    idempotencyScope: draft.idempotencyScope,
    idempotencyKey: draft.idempotencyKey,
    lines: draft.lines.map((line) => ({
      lineNo: line.lineNo,
      accountCode: line.accountCode,
      direction: line.direction,
      amountMinor: line.amountMinor.toString(),
      currency: line.currency,
      feeType: line.feeType ?? '',
    })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function freezeJournalDraft(draft: JournalDraft): JournalDraft {
  assertJournalBalanced(draft);
  return Object.freeze({
    ...draft,
    lines: Object.freeze(draft.lines.map((line) => Object.freeze({ ...line }))),
  });
}
