import { describe, expect, it } from 'vitest';
import {
  parseRefundAuditEntry,
  parseStoredQuoteSnapshot,
} from '../adapters/postgres-refund.repository';
import { zeroFeeQuote } from './refund-test-helpers';

describe('P17-C: historical partial quote snapshots are unavailable, never fabricated', () => {
  it('returns null for the 2026-12-03 isolated-fixture shape without throwing', () => {
    const legacy = {
      quoteId: 'G1EVMPN0VGNTG7QT5HTPGDE9CQ',
      pricingCurrency: 'USD',
      feePolicyVersion: 1,
      productAmountMinor: '10000',
    };
    expect(parseStoredQuoteSnapshot(legacy)).toBeNull();
  });

  it('parses a complete snapshot without changing any fact', () => {
    const quote = zeroFeeQuote();
    expect(parseStoredQuoteSnapshot(quote)).toEqual(quote);
  });

  it('still rejects a present field with the wrong type', () => {
    const malformed = { ...zeroFeeQuote(), quoteHash: 123 };
    expect(() => parseStoredQuoteSnapshot(malformed)).toThrow('REFUND_DB_TEXT_INVALID:quoteHash');
  });

  it('never accepts a non-object snapshot', () => {
    expect(() => parseStoredQuoteSnapshot(null)).toThrow(
      'REFUND_DB_ROW_INVALID:quote_snapshot_jsonb',
    );
  });
});

describe('P17-C: legacy refund audits without an authoritative transition are omitted', () => {
  const legacyAudit = {
    action: 'REQUEST',
    actor_id: 'guest_LEGACY',
    audit_id: '01J000000000000000000000A',
    refund_id: '01J000000000000000000000B',
    tenant_id: '01J000000000000000000000C',
    to_status: null,
    actor_type: 'BUYER',
    created_at: '2026-12-03T09:28:07.546Z',
    from_status: null,
    reason_code: 'x',
    evidence_sha256: null,
    idempotency_key: 'x',
  };

  it('returns null instead of throwing on the legacy to_status=NULL row', () => {
    expect(parseRefundAuditEntry(legacyAudit)).toBeNull();
  });

  it('still parses a real transition audit', () => {
    const parsed = parseRefundAuditEntry({ ...legacyAudit, to_status: 'REQUESTED' });
    expect(parsed?.toStatus).toBe('REQUESTED');
  });
});
