#!/usr/bin/env node
/* P0-A-R2 compiled negative checks.
 * Supporting evidence only: compiled-harness runtime, not full Nest bootstrap,
 * not PG16 runtime, not real Provider authority verification.
 */
'use strict';

const path = require('node:path');

const dist = path.resolve(process.argv[2] || 'apps/api/dist');
const helpers = require(path.join(dist, 'refund/tests/refund-test-helpers.js'));
const { FailClosedUnknownRecoveryEvidenceAdapter } = require(path.join(dist, 'refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'));

async function expectDenied(promise, code, messagePart) {
  try {
    await promise;
    throw new Error(`EXPECTED_DENIAL_NOT_OBSERVED:${code}`);
  } catch (error) {
    if (!error || error.code !== code) throw new Error(`unexpected error code: ${error && error.code}`);
    if (messagePart && !String(error.message).includes(messagePart)) {
      throw new Error(`unexpected message: ${error.message}`);
    }
    return error;
  }
}

async function expectStillUnknown(harness, refundId) {
  const after = await harness.service.get(refundId);
  if (after.status !== 'UNKNOWN') throw new Error(`status=${after.status}`);
  if (after.ledgerStatus !== 'NOT_ATTEMPTED') throw new Error(`ledgerStatus=${after.ledgerStatus}`);
  if (after.providerFundSource !== 'UNKNOWN') throw new Error(`providerFundSource=${after.providerFundSource}`);
  const postings = harness.stubLedger ? harness.stubLedger.calls.length : 0;
  const revocations = harness.entitlement.getCalls().length;
  if (postings !== 0) throw new Error(`postings=${postings}`);
  if (revocations !== 0) throw new Error(`revocations=${revocations}`);
  return { status: after.status, ledgerStatus: after.ledgerStatus, providerFundSource: after.providerFundSource, postings, revocations };
}

async function makeUnknownHarness(options = {}) {
  const stubMock = new helpers.StubMock();
  stubMock.defaultResult = helpers.mockResult({
    providerStatus: 'UNKNOWN',
    providerFundSource: 'UNKNOWN',
    evidenceDigest: helpers.DIGEST_A,
    reasonCode: 'MOCK_REFUND_UNKNOWN',
  });
  const binding = options.binding === undefined ? helpers.authoritativeBinding() : options.binding;
  const context = {
    ...(binding ? helpers.bindingContextOverrides(binding) : {}),
    ...(options.context || {}),
  };
  const harness = helpers.createHarness({ ...options, mock: stubMock, binding, context });
  const requested = await helpers.requestRefund(harness.service);
  await helpers.approveRefund(harness.service, requested.refundId);
  const unknown = await harness.service.executeMockRefund({
    refundId: requested.refundId,
    scenario: 'UNKNOWN',
    actorId: helpers.PLATFORM_ACTOR,
  });
  return { harness, refundId: requested.refundId, generation: unknown.record.generation };
}

function resolutionInput(refundId, generation, digest, resolution = 'SUCCEEDED') {
  return {
    refundId,
    resolution,
    evidenceSha256: digest,
    reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
    actorId: helpers.PLATFORM_ACTOR,
    expectedGeneration: generation,
  };
}

async function runCase(caseName, options, expectedPart, digest = helpers.DIGEST_C, resolution = 'SUCCEEDED') {
  const { harness, refundId, generation } = await makeUnknownHarness({ ...options, evidence: null });
  if (!(harness.evidenceLookup instanceof FailClosedUnknownRecoveryEvidenceAdapter)) {
    throw new Error(`${caseName}: evidence adapter is not fail-closed`);
  }
  const denial = await expectDenied(
    harness.service.resolveUnknown(resolutionInput(refundId, generation, digest, resolution)),
    'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
    expectedPart,
  );
  const state = await expectStillUnknown(harness, refundId);
  return {
    case: caseName,
    input: { resolution, evidenceSha256: digest, binding: options.binding === undefined ? 'authoritative-test-binding' : String(options.binding), providerAuthorityEvidence: 'fail-closed-default' },
    adapter: harness.evidenceLookup.constructor.name,
    return: { code: denial.code, message: denial.message },
    state,
  };
}

async function main() {
  const checks = [];
  checks.push(await runCase('binding_missing_denied', { binding: null }, 'NO_AUTHORITATIVE_BINDING'));
  checks.push(await runCase('provider_authoritative_evidence_missing_denied', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING'));
  checks.push(await runCase('arbitrary_64hex_digest_denied', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING', helpers.DIGEST_B));
  checks.push(await runCase('caller_succeeded_not_authoritative', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING', helpers.DIGEST_C, 'SUCCEEDED'));

  {
    const { harness, refundId, generation } = await makeUnknownHarness({ evidence: null });
    const input = resolutionInput(refundId, generation, helpers.DIGEST_C);
    const settled = await Promise.allSettled([
      harness.service.resolveUnknown(input),
      harness.service.resolveUnknown(input),
    ]);
    const state = await expectStillUnknown(harness, refundId);
    if (settled.filter((x) => x.status === 'fulfilled').length !== 0) throw new Error('duplicate recovery unexpectedly succeeded');
    checks.push({
      case: 'duplicate_recovery_no_successful_posting',
      input: { resolution: 'SUCCEEDED', evidenceSha256: input.evidenceSha256, binding: 'authoritative-test-binding', providerAuthorityEvidence: 'fail-closed-default', attempts: 2 },
      adapter: harness.evidenceLookup.constructor.name,
      return: { fulfilled: 0, rejected: 2 },
      state,
    });
  }

  console.log(JSON.stringify({ dist, status: 'PASS', scope: 'COMPILED_HARNESS_ONLY', checks }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ dist, status: 'FAIL', error: String((error && error.stack) || error) }, null, 2));
  process.exit(1);
});
