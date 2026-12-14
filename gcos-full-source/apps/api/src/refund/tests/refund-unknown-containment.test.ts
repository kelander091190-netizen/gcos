import { describe, expect, it } from 'vitest';
import { FailClosedUnknownRecoveryEvidenceAdapter } from '../adapters/fail-closed-unknown-recovery-evidence.adapter';
import {
  approveRefund,
  authoritativeBinding,
  authoritativeEvidence,
  bindingContextOverrides,
  createHarness,
  DIGEST_A,
  DIGEST_B,
  DIGEST_C,
  mockResult,
  PLATFORM_ACTOR,
  requestRefund,
  StubMock,
  type RefundHarness,
} from './refund-test-helpers';
import type { RefundRecord } from '../refund.types';

type HarnessOptions = Parameters<typeof createHarness>[0];

async function createUnknownHarness(options: HarnessOptions = {}) {
  const stubMock = new StubMock();
  stubMock.defaultResult = mockResult({
    providerStatus: 'UNKNOWN',
    providerFundSource: 'UNKNOWN',
    evidenceDigest: DIGEST_A,
    reasonCode: 'MOCK_REFUND_UNKNOWN',
  });
  const binding = options.binding === undefined ? authoritativeBinding() : options.binding;
  const contextOverrides = {
    ...(binding ? bindingContextOverrides(binding) : {}),
    ...(options.context ?? {}),
  };
  const harness = createHarness({
    mock: stubMock,
    ...options,
    binding,
    context: contextOverrides,
  });
  const requested = await requestRefund(harness.service);
  await approveRefund(harness.service, requested.refundId);
  const unknown = await harness.service.executeMockRefund({
    refundId: requested.refundId,
    scenario: 'UNKNOWN',
    actorId: PLATFORM_ACTOR,
  });
  return {
    harness,
    refundId: requested.refundId,
    generation: unknown.record.generation,
  };
}

function resolutionInput(refundId: string, generation?: number) {
  return {
    refundId,
    resolution: 'SUCCEEDED' as const,
    evidenceSha256: DIGEST_C,
    reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
    actorId: PLATFORM_ACTOR,
    expectedGeneration: generation,
  };
}

async function expectDenied(promise: Promise<unknown>, reason: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    code: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
    message: expect.stringContaining(`REFUND_UNKNOWN_RECOVERY_DENIED:${reason}`),
  });
}

async function expectStillUnknown(harness: RefundHarness, refundId: string): Promise<RefundRecord> {
  const after = await harness.service.get(refundId);
  expect(after).toMatchObject({
    status: 'UNKNOWN',
    ledgerStatus: 'NOT_ATTEMPTED',
    providerFundSource: 'UNKNOWN',
  });
  expect(harness.stubLedger?.calls).toHaveLength(0);
  expect(harness.entitlement.getCalls()).toHaveLength(0);
  return after!;
}

describe('P0-A resolveUnknown safety containment', () => {
  it('rejects a missing refund record before any containment lookup', async () => {
    const { harness } = await createUnknownHarness();
    await expect(
      harness.service.resolveUnknown(resolutionInput('01J0000000000000000000000Y')),
    ).rejects.toMatchObject({ code: 'REFUND_NOT_FOUND' });
    expect(harness.stubEvidence?.calls).toHaveLength(0);
  });

  it('rejects a non-UNKNOWN refund without financial side effects', async () => {
    const harness = createHarness();
    const requested = await requestRefund(harness.service);
    await approveRefund(harness.service, requested.refundId);
    await harness.service.executeMockRefund({
      refundId: requested.refundId,
      scenario: 'SUCCESS',
      actorId: PLATFORM_ACTOR,
    });

    await expect(
      harness.service.resolveUnknown(resolutionInput(requested.refundId)),
    ).rejects.toMatchObject({ code: 'REFUND_STATE_CONFLICT' });
    expect(harness.stubLedger?.calls).toHaveLength(1);
    expect(harness.entitlement.getCalls()).toHaveLength(1);
  });

  it('rejects a stale generation before authoritative evidence retrieval', async () => {
    const { harness, refundId, generation } = await createUnknownHarness();

    await expect(
      harness.service.resolveUnknown(resolutionInput(refundId, generation + 10)),
    ).rejects.toMatchObject({ code: 'REFUND_STATE_CONFLICT' });
    expect(harness.stubEvidence?.calls).toHaveLength(0);
    await expectStillUnknown(harness, refundId);
  });

  it('denies recovery when the authoritative evidence adapter is production fail-closed', async () => {
    const { harness, refundId } = await createUnknownHarness({
      evidence: new FailClosedUnknownRecoveryEvidenceAdapter(),
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies recovery when the authoritative binding is missing', async () => {
    const { harness, refundId } = await createUnknownHarness({ binding: null });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'NO_AUTHORITATIVE_BINDING',
    );
    await expectStillUnknown(harness, refundId);
    expect(harness.stubEvidence?.calls).toHaveLength(0);
  });

  it('denies a cross-tenant binding', async () => {
    const { harness, refundId } = await createUnknownHarness({
      binding: authoritativeBinding({ tenantId: '01J0000000000000000000000Z' }),
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'BINDING_TENANT_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies a binding for a different order', async () => {
    const { harness, refundId } = await createUnknownHarness({
      binding: authoritativeBinding({ orderId: '01J0000000000000000000000P' }),
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'BINDING_ORDER_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies a refund context that disagrees with the binding', async () => {
    const { harness, refundId } = await createUnknownHarness({
      context: { bindingId: '01J0000000000000000000000S' },
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'BINDING_ID_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies an amount mismatch between context and binding', async () => {
    const { harness, refundId } = await createUnknownHarness({
      binding: authoritativeBinding({ amountMinor: '9000' }),
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'AMOUNT_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies a currency mismatch', async () => {
    const { harness, refundId } = await createUnknownHarness({
      binding: authoritativeBinding({ currency: 'CNY' }),
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'CURRENCY_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies a binding digest that cannot be recomputed', async () => {
    const { harness, refundId } = await createUnknownHarness({
      binding: { ...authoritativeBinding(), evidenceSha256: DIGEST_B },
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'BINDING_DIGEST_UNVERIFIABLE',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies an authoritative evidence digest that does not match the request digest', async () => {
    const { harness, refundId } = await createUnknownHarness();
    harness.stubEvidence!.result = authoritativeEvidence({ evidenceSha256: DIGEST_B });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'EVIDENCE_DIGEST_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies authoritative evidence bound to a different binding', async () => {
    const { harness, refundId } = await createUnknownHarness();
    harness.stubEvidence!.result = authoritativeEvidence({
      bindingId: '01J0000000000000000000000S',
    });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'AUTHORITATIVE_EVIDENCE_CONTEXT_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('denies an authoritative status that disagrees with the requested resolution', async () => {
    const { harness, refundId } = await createUnknownHarness();
    harness.stubEvidence!.result = authoritativeEvidence({ status: 'FAILED' });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId)),
      'RESOLUTION_AUTHORITATIVE_STATUS_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
  });

  it('serialises duplicate recovery and posts at most once when evidence is authoritative', async () => {
    const { harness, refundId, generation } = await createUnknownHarness();
    harness.stubEvidence!.result = authoritativeEvidence({
      status: 'SUCCESS',
      evidenceSha256: DIGEST_C,
    });
    const input = resolutionInput(refundId, generation);

    const results = await Promise.allSettled([
      harness.service.resolveUnknown(input),
      harness.service.resolveUnknown(input),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    expect(harness.stubLedger?.calls).toHaveLength(1);
    expect(harness.entitlement.getCalls()).toHaveLength(1);
    const after = await harness.service.get(refundId);
    expect(after).toMatchObject({
      status: 'SUCCEEDED',
      ledgerStatus: 'OBSERVED_ONLY',
      providerFundSource: 'UNKNOWN',
    });

    // A replay after success is a state conflict, never a second posting.
    await expect(harness.service.resolveUnknown(input)).rejects.toMatchObject({
      code: 'REFUND_STATE_CONFLICT',
    });
    expect(harness.stubLedger?.calls).toHaveLength(1);
    expect(harness.entitlement.getCalls()).toHaveLength(1);
  });
});
