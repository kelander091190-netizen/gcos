#!/usr/bin/env node
/* P0-A-R1 compiled-artifact isolated runtime check.
 * Loads compiled API modules only. No Nest bootstrap, no DB, no Redis, no Provider, no funds.
 */
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const dist = path.resolve(process.argv[2] || 'apps/api/dist');
const helpers = require(path.join(dist, 'refund/tests/refund-test-helpers.js'));

const {
  DIGEST_A,
  DIGEST_B,
  DIGEST_C,
  PLATFORM_ACTOR,
  StubMock,
  StubUnknownRecoveryEvidence,
  approveRefund,
  authoritativeBinding,
  authoritativeEvidence,
  bindingContextOverrides,
  createHarness,
  mockResult,
  requestRefund,
} = helpers;

async function makeUnknownHarness(options = {}) {
  const stubMock = new StubMock();
  stubMock.defaultResult = mockResult({
    providerStatus: 'UNKNOWN',
    providerFundSource: 'UNKNOWN',
    evidenceDigest: DIGEST_A,
    reasonCode: 'MOCK_REFUND_UNKNOWN',
  });
  const binding = options.binding === undefined ? authoritativeBinding() : options.binding;
  const context = {
    ...(binding ? bindingContextOverrides(binding) : {}),
    ...(options.context || {}),
  };
  const harness = createHarness({
    ...options,
    mock: stubMock,
    binding,
    context,
  });
  const requested = await requestRefund(harness.service);
  await approveRefund(harness.service, requested.refundId);
  const unknown = await harness.service.executeMockRefund({
    refundId: requested.refundId,
    scenario: 'UNKNOWN',
    actorId: PLATFORM_ACTOR,
  });
  return { harness, refundId: requested.refundId, generation: unknown.record.generation };
}

function resolutionInput(refundId, generation, evidenceSha256 = DIGEST_C) {
  return {
    refundId,
    resolution: 'SUCCEEDED',
    evidenceSha256,
    reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
    actorId: PLATFORM_ACTOR,
    expectedGeneration: generation,
  };
}

async function expectDenied(promise, code, messagePart) {
  try {
    await promise;
    throw new Error(`EXPECTED_DENIAL_NOT_OBSERVED:${code}`);
  } catch (error) {
    assert.equal(error && error.code, code, `unexpected error code: ${error && error.code}`);
    if (messagePart) {
      assert.match(String(error && error.message), new RegExp(messagePart));
    }
    return error;
  }
}

async function expectStillUnknown(harness, refundId) {
  const after = await harness.service.get(refundId);
  assert.equal(after.status, 'UNKNOWN');
  assert.equal(after.ledgerStatus, 'NOT_ATTEMPTED');
  assert.equal(after.providerFundSource, 'UNKNOWN');
  assert.equal(harness.stubLedger ? harness.stubLedger.calls.length : 0, 0);
  assert.equal(harness.entitlement.getCalls().length, 0);
}

async function main() {
  const results = [];

  // 1) Production default adapter: fail-closed.
  {
    const { harness, refundId, generation } = await makeUnknownHarness({ evidence: null });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId, generation)),
      'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
    );
    await expectStillUnknown(harness, refundId);
    results.push(['default_fail_closed', 'PASS']);
  }

  // 2) Arbitrary valid 64-hex digest with contradicting authoritative evidence digest.
  {
    const evidence = new StubUnknownRecoveryEvidence();
    evidence.result = authoritativeEvidence({ status: 'SUCCESS', evidenceSha256: DIGEST_C });
    const { harness, refundId, generation } = await makeUnknownHarness({ evidence });
    await expectDenied(
      harness.service.resolveUnknown(resolutionInput(refundId, generation, DIGEST_B)),
      'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      'EVIDENCE_DIGEST_MISMATCH',
    );
    await expectStillUnknown(harness, refundId);
    results.push(['arbitrary_64hex_digest_denied', 'PASS']);
  }

  // 3) Duplicate/concurrent recovery with authoritative test stub posts at most once.
  {
    const evidence = new StubUnknownRecoveryEvidence();
    evidence.result = authoritativeEvidence({ status: 'SUCCESS', evidenceSha256: DIGEST_C });
    const { harness, refundId, generation } = await makeUnknownHarness({ evidence });
    const input = resolutionInput(refundId, generation);
    const settled = await Promise.allSettled([
      harness.service.resolveUnknown(input),
      harness.service.resolveUnknown(input),
    ]);
    assert.equal(settled.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(settled.filter((x) => x.status === 'rejected').length, 1);
    assert.equal(harness.stubLedger.calls.length, 1);
    assert.equal(harness.entitlement.getCalls().length, 1);
    const after = await harness.service.get(refundId);
    assert.equal(after.status, 'SUCCEEDED');
    assert.equal(after.ledgerStatus, 'OBSERVED_ONLY');
    assert.equal(after.providerFundSource, 'UNKNOWN');
    await expectDenied(
      harness.service.resolveUnknown(input),
      'REFUND_STATE_CONFLICT',
    );
    assert.equal(harness.stubLedger.calls.length, 1);
    assert.equal(harness.entitlement.getCalls().length, 1);
    results.push(['duplicate_recovery_single_posting', 'PASS']);
  }

  console.log(JSON.stringify({ dist, checks: results, status: 'PASS' }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ dist, status: 'FAIL', error: String(error && error.stack || error) }, null, 2));
  process.exit(1);
});
