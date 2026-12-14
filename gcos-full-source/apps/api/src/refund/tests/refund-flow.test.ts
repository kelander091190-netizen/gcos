import { describe, expect, it } from 'vitest';
import {
  approveRefund,
  bindingContextOverrides,
  BUYER,
  createHarness,
  DIGEST_A,
  DIGEST_B,
  DIGEST_C,
  feeQuote,
  mockResult,
  ORDER_ID,
  PLATFORM_ACTOR,
  requestRefund,
  StubMock,
  TENANT,
} from './refund-test-helpers';
import { toRefundView } from '../refund.types';

describe('R1 refund business flow', () => {
  it('creates a REQUESTED refund with a three-layer state view and audit trail', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);

    expect(record).toMatchObject({
      status: 'REQUESTED',
      providerStatus: 'NONE',
      ledgerStatus: 'NOT_ATTEMPTED',
      isMockRefund: true,
      isFullRefund: false,
      entitlementRevoked: false,
    });
    expect(record.audits).toHaveLength(1);
    expect(record.audits[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'REQUESTED',
      actorType: 'BUYER',
      reasonCode: 'BUYER_REFUND_REQUESTED',
    });

    const view = toRefundView(record);
    expect(view.amountMinor).toBe('10000');
    expect(view.cumulativeRefundMinor).toBe('0');
    expect(view.refundIncrementMinor).toBe('10000');
    expect(view.statusHistory).toHaveLength(1);
  });

  it('rejects non-positive, unpaid, CANDIDATE, foreign-buyer and wrong-currency requests', async () => {
    const h = createHarness();

    await expect(requestRefund(h.service, { amountMinor: 0n })).rejects.toMatchObject({
      code: 'REFUND_AMOUNT_INVALID',
    });
    const unpaid = createHarness({ context: { orderStatus: 'created' } });
    await expect(requestRefund(unpaid.service)).rejects.toMatchObject({
      code: 'REFUND_NOT_ALLOWED',
    });

    const candidate = createHarness({ context: { fulfillmentSignal: 'CANDIDATE' } });
    await expect(requestRefund(candidate.service)).rejects.toMatchObject({
      code: 'REFUND_NOT_ALLOWED',
    });

    const foreign = createHarness();
    await expect(
      requestRefund(foreign.service, { buyerRef: 'another-buyer' }),
    ).rejects.toMatchObject({
      code: 'REFUND_FORBIDDEN',
    });

    const currency = createHarness();
    await expect(requestRefund(currency.service, { currency: 'CNY' })).rejects.toMatchObject({
      code: 'REFUND_NOT_ALLOWED',
    });
  });

  it('resolves the order context server-side when the caller omits tenantId', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service, {
      tenantId: undefined,
      idempotencyKey: 'idem-no-tenant',
    });
    expect(record.tenantId).toBe(TENANT);
  });

  it('replays the same request and rejects same-key/different-request conflicts', async () => {
    const h = createHarness();
    const first = await requestRefund(h.service, { idempotencyKey: 'idem-stable' });
    const replay = await requestRefund(h.service, { idempotencyKey: 'idem-stable' });

    expect(replay.refundId).toBe(first.refundId);
    await expect(
      requestRefund(h.service, { idempotencyKey: 'idem-stable', amountMinor: 999n }),
    ).rejects.toMatchObject({ code: 'REFUND_STATE_CONFLICT' });
  });

  it('counts APPROVED, PROCESSING, UNKNOWN and SUCCEEDED against the refundable amount', async () => {
    const h = createHarness();
    const first = await requestRefund(h.service, {
      amountMinor: 6000n,
      idempotencyKey: 'idem-approved',
    });
    await approveRefund(h.service, first.refundId);

    await expect(
      requestRefund(h.service, { amountMinor: 6000n, idempotencyKey: 'idem-too-large' }),
    ).rejects.toMatchObject({ code: 'REFUND_NOT_ALLOWED' });
  });

  it('requires UNDER_REVIEW before APPROVED and enforces generation CAS', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);

    await expect(
      h.service.decide({
        refundId: record.refundId,
        decision: 'APPROVED',
        actorId: PLATFORM_ACTOR,
        reasonCode: 'DIRECT_APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'REFUND_STATE_CONFLICT' });

    const reviewed = await h.service.startReview({
      refundId: record.refundId,
      actorId: PLATFORM_ACTOR,
      reasonCode: 'REVIEW_STARTED',
    });
    expect(reviewed.status).toBe('UNDER_REVIEW');
    await expect(
      h.service.decide({
        refundId: record.refundId,
        decision: 'APPROVED',
        actorId: PLATFORM_ACTOR,
        reasonCode: 'STALE',
        expectedGeneration: record.generation,
      }),
    ).rejects.toMatchObject({ code: 'REFUND_STATE_CONFLICT' });

    const approved = await h.service.decide({
      refundId: record.refundId,
      decision: 'APPROVED',
      actorId: PLATFORM_ACTOR,
      reasonCode: 'APPROVED',
      expectedGeneration: reviewed.generation,
    });
    expect(approved.status).toBe('APPROVED');
  });

  it('posts a full successful mock refund as observed-only and revokes entitlement', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record).toMatchObject({
      status: 'SUCCEEDED',
      providerStatus: 'SUCCEEDED',
      ledgerStatus: 'OBSERVED_ONLY',
      isFullRefund: true,
      entitlementRevoked: true,
    });
    expect(h.stubLedger?.calls).toHaveLength(1);
    expect(h.entitlement.getStatus(TENANT, ORDER_ID)).toBe('revoked');
    expect(h.entitlement.getCalls()).toHaveLength(1);
    expect(executed.record.audits.map((audit) => audit.toStatus)).toEqual([
      'REQUESTED',
      'UNDER_REVIEW',
      'APPROVED',
      'PROCESSING',
      'SUCCEEDED',
    ]);
  });

  it('does not revoke entitlement for a partial refund', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service, { amountMinor: 4000n });
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record.status).toBe('SUCCEEDED');
    expect(executed.record.isFullRefund).toBe(false);
    expect(executed.record.entitlementRevoked).toBe(false);
    expect(h.entitlement.getStatus(TENANT, ORDER_ID)).toBe('active');
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('treats a trusted FAILED provider result as terminal and releases refundable amount', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'FAIL',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record.status).toBe('FAILED');
    expect(executed.record.ledgerStatus).toBe('NOT_ATTEMPTED');
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);

    const replacement = await requestRefund(h.service, {
      idempotencyKey: 'idem-after-failed',
      amountMinor: 10000n,
    });
    expect(replacement.status).toBe('REQUESTED');
  });

  it('keeps UNKNOWN fail-closed when authoritative recovery evidence is unavailable', async () => {
    const stubMock = new StubMock();
    stubMock.defaultResult = mockResult({
      providerStatus: 'UNKNOWN',
      providerFundSource: 'UNKNOWN',
      evidenceDigest: DIGEST_A,
      reasonCode: 'MOCK_REFUND_UNKNOWN',
    });
    const h = createHarness({ mock: stubMock, context: bindingContextOverrides() });
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const unknown = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'UNKNOWN',
      actorId: PLATFORM_ACTOR,
    });
    expect(unknown.record.status).toBe('UNKNOWN');
    expect(unknown.record.ledgerStatus).toBe('NOT_ATTEMPTED');
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);
    await expect(
      requestRefund(h.service, { idempotencyKey: 'idem-while-unknown', amountMinor: 1n }),
    ).rejects.toMatchObject({ code: 'REFUND_NOT_ALLOWED' });

    await expect(
      h.service.resolveUnknown({
        refundId: record.refundId,
        resolution: 'SUCCEEDED',
        evidenceSha256: DIGEST_C,
        reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
        actorId: PLATFORM_ACTOR,
      }),
    ).rejects.toMatchObject({
      code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      message: expect.stringContaining('PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING'),
    });

    const after = await h.service.get(record.refundId);
    expect(after).toMatchObject({
      status: 'UNKNOWN',
      ledgerStatus: 'NOT_ATTEMPTED',
      providerFundSource: 'UNKNOWN',
    });
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('denies UNKNOWN recovery to FAILED when authoritative recovery evidence is unavailable', async () => {
    const stubMock = new StubMock();
    stubMock.defaultResult = mockResult({
      providerStatus: 'UNKNOWN',
      providerFundSource: 'UNKNOWN',
      evidenceDigest: DIGEST_A,
      reasonCode: 'MOCK_REFUND_UNKNOWN',
    });
    const h = createHarness({ mock: stubMock, context: bindingContextOverrides() });
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);
    await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'UNKNOWN',
      actorId: PLATFORM_ACTOR,
    });

    await expect(
      h.service.resolveUnknown({
        refundId: record.refundId,
        resolution: 'FAILED',
        evidenceSha256: DIGEST_C,
        reasonCode: 'MANUAL_AUTHORITATIVE_FAILURE',
        actorId: PLATFORM_ACTOR,
      }),
    ).rejects.toMatchObject({
      code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      message: expect.stringContaining('PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING'),
    });

    const after = await h.service.get(record.refundId);
    expect(after?.status).toBe('UNKNOWN');
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('isolates same-provider-reference/different-digest evidence as needs_review UNKNOWN', async () => {
    const stubMock = new StubMock();
    const h = createHarness({ mock: stubMock });
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    stubMock.defaultResult = mockResult({
      providerRefundReference: 'RF-SAME-REFERENCE',
      evidenceDigest: DIGEST_A,
    });
    await h.service.submitRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });
    await h.repository.setFirstEvidence(record.refundId, 'RF-SAME-REFERENCE', DIGEST_A);

    const conflict = await h.service.confirmRefund({
      refundId: record.refundId,
      mockResult: mockResult({
        providerRefundReference: 'RF-SAME-REFERENCE',
        evidenceDigest: DIGEST_B,
      }),
      actorId: PLATFORM_ACTOR,
    });

    expect(conflict).toMatchObject({
      status: 'UNKNOWN',
      providerStatus: 'CONFLICT',
      ledgerStatus: 'NEEDS_REVIEW',
    });
    expect(conflict.audits.at(-1)?.reasonCode).toBe('EVENT_ID_CONFLICT');
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('replays an already confirmed refund result without posting twice', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);
    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    const replay = await h.service.confirmRefund({
      refundId: record.refundId,
      mockResult: executed.mockResult,
      actorId: PLATFORM_ACTOR,
    });

    expect(replay.refundId).toBe(record.refundId);
    expect(h.stubLedger?.calls).toHaveLength(1);
    expect(h.entitlement.getCalls()).toHaveLength(1);
  });

  it('leaves business state unchanged for a mock DUPLICATE submission', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'DUPLICATE',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.duplicate).toBe(true);
    expect(executed.record.status).toBe('APPROVED');
    expect(h.stubLedger?.calls).toHaveLength(0);
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('maps a v1 policy posting rejection into needs_review UNKNOWN without revocation', async () => {
    const h = createHarness({ quote: feeQuote() });
    const stub = h.stubLedger!;
    stub.result = {
      kind: 'POSTING_REJECTED',
      reason: 'V1_REAL_REVENUE_POLICY_MISSING',
      journalId: null,
    };
    const record = await requestRefund(h.service, { amountMinor: 1000n });
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record).toMatchObject({
      status: 'UNKNOWN',
      ledgerStatus: 'NEEDS_REVIEW',
    });
    expect(stub.calls).toHaveLength(1);
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('maps cumulative regression into needs_review UNKNOWN', async () => {
    const h = createHarness();
    const stub = h.stubLedger!;
    stub.result = {
      kind: 'POSTING_REJECTED',
      reason: 'REFUND_CUMULATIVE_REGRESSION',
      journalId: null,
    };
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record.status).toBe('UNKNOWN');
    expect(executed.record.ledgerStatus).toBe('NEEDS_REVIEW');
    expect(h.entitlement.getCalls()).toHaveLength(0);
  });

  it('integrates with the real Financial Ledger posting service without creating a reversal journal', async () => {
    const h = createHarness({ realLedger: true });
    const record = await requestRefund(h.service);
    await approveRefund(h.service, record.refundId);

    const executed = await h.service.executeMockRefund({
      refundId: record.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    expect(executed.record.status).toBe('SUCCEEDED');
    expect(executed.record.ledgerStatus).toBe('OBSERVED_ONLY');
    expect(h.ledgerStore?.getJournals()).toHaveLength(0);
    expect(h.ledgerStore?.getReversalStates()).toHaveLength(1);
    expect(h.ledgerStore?.getReversalStates()[0]).toMatchObject({ Rcum: 10000n });
    expect(h.ledgerStore?.getObservations()).toHaveLength(1);
    expect(BigInt(String(h.ledgerStore!.getObservations()[0].amountMinor))).toBe(10000n);
  });

  it('allows the buyer to cancel a REQUESTED refund', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);

    const cancelled = await h.service.cancelRefund({
      refundId: record.refundId,
      buyerRef: BUYER,
      reasonCode: 'BUYER_CHANGED_MIND',
    });

    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.audits.at(-1)?.actorType).toBe('BUYER');
    expect(h.stubLedger?.calls).toHaveLength(0);
  });

  it('rejects cancellation by a different buyer', async () => {
    const h = createHarness();
    const record = await requestRefund(h.service);

    await expect(
      h.service.cancelRefund({
        refundId: record.refundId,
        buyerRef: 'another-buyer',
        reasonCode: 'BUYER_CHANGED_MIND',
      }),
    ).rejects.toMatchObject({ code: 'REFUND_FORBIDDEN' });
  });
});
