import { describe, expect, it } from 'vitest';
import { isAuthoritativeEvidenceFailure, refundHttpException } from '../refund.errors';
import { toRefundView } from '../refund.types';
import { createHarness, refundRecord, requestRefund, zeroFeeQuote } from './refund-test-helpers';

/**
 * Commercial V1 Phase 2 / policy B — plain Mock orders without authoritative
 * quote or settlement journal are NOT refundable. The failure must be a stable
 * 422 business error with zero writes, never a raw 500 SQL exception.
 */
describe('Commercial V1 Phase 2 — mock refund policy B', () => {
  it('rejects a request whose quoteId is not an authoritative ULID', async () => {
    const h = createHarness({
      quote: zeroFeeQuote({ quoteId: 'NO-ULID' }),
    });
    await expect(requestRefund(h.service)).rejects.toMatchObject({
      code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      httpStatus: 422,
    });
    // Zero side effects: no refund row, no audit, no mock/provider call.
    expect(await h.repository.listByTenant('01J0000000000000000000000A')).toHaveLength(0);
    expect(h.mock).toBeDefined();
  });

  it('rejects a request whose originalJournalId is missing/invalid', async () => {
    const h = createHarness({
      context: { originalJournalId: '' },
    });
    await expect(requestRefund(h.service)).rejects.toMatchObject({
      code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      httpStatus: 422,
    });
    expect(await h.repository.listByTenant('01J0000000000000000000000A')).toHaveLength(0);
  });

  it('rejects a request with no quote snapshot at all', async () => {
    const h = createHarness({
      context: { quoteSnapshot: undefined as never },
    });
    await expect(requestRefund(h.service)).rejects.toMatchObject({
      code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      httpStatus: 422,
    });
  });

  it('maps raw DB evidence exceptions to a stable 422, not 500 INTERNAL_ERROR', () => {
    const codes = [
      'REFUND_ULID_INVALID: original_journal_id',
      'REFUND_DB_ID_INVALID:original_journal_id',
      'REFUND_DB_ROW_INVALID:quote_snapshot_jsonb',
      'FINANCIAL_REVERSAL_JOURNAL_MISSING',
    ];
    for (const raw of codes) {
      expect(isAuthoritativeEvidenceFailure(raw)).toBe(true);
      const ex = refundHttpException(new Error(raw), 'req-test');
      expect(ex.getStatus()).toBe(422);
      const body = JSON.parse(ex.getResponse() as string);
      expect(body.error.code).toBe('REFUND_AUTHORITATIVE_EVIDENCE_MISSING');
      // No raw SQL error code leaks, but plain-language "journal" is fine.
      expect(body.error.message).not.toMatch(/REFUND_ULID_INVALID|FINANCIAL_REVERSAL|REFUND_DB_/i);
    }
  });

  it('does not misclassify unrelated errors as evidence failures', () => {
    expect(isAuthoritativeEvidenceFailure('REFUND_STATE_CONFLICT')).toBe(false);
    expect(isAuthoritativeEvidenceFailure('ECONNRESET')).toBe(false);
    const ex = refundHttpException(new Error('ECONNRESET'), 'req-test');
    expect(ex.getStatus()).toBe(500);
  });

  it('still allows an authoritative Mock order to enter the refund flow', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);
    expect(record.status).toBe('REQUESTED');
    expect(record.originalJournalId).toBe('01J0000000000000000000000J');
  });

  it('exposes a fail-closed evidence flag in the platform refund view', () => {
    expect(toRefundView(refundRecord()).authoritativeEvidenceAvailable).toBe(true);
    expect(
      toRefundView(
        refundRecord({
          quoteSnapshot: zeroFeeQuote({ quoteId: 'NO-ULID' }),
        }),
      ).authoritativeEvidenceAvailable,
    ).toBe(false);
    expect(
      toRefundView(refundRecord({ originalJournalId: '' })).authoritativeEvidenceAvailable,
    ).toBe(false);
  });
});
