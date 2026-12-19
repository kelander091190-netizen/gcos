#!/usr/bin/env node
/* P0-A-R2 isolated bootstrap probe.
 * Loaded with NODE_OPTIONS=--require before the real `node dist/main.js`.
 * It stubs only network clients (pg / ioredis / bullmq), does not modify dist,
 * source, tests, DI registrations, Provider configuration or funds paths.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

const originalLoad = Module._load;
const networkAttempts = [];

class FakeRedis extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.isolationFake = true;
  }
  connect() { return Promise.resolve(); }
  disconnect() { return undefined; }
  quit() { return Promise.resolve('OK'); }
  close() { return undefined; }
  duplicate() { return new FakeRedis(this.options); }
  defineCommand() { return undefined; }
  multi() { return this; }
  pipeline() { return this; }
  async eval() { return null; }
  async evalsha() { return null; }
  async get() { return null; }
  async set() { return 'OK'; }
  async del() { return 0; }
  async incr() { return 1; }
  async expire() { return 1; }
  async ttl() { return -1; }
}

FakeRedis.default = FakeRedis;

class FakeQueue {
  constructor(name, options = {}) {
    this.name = name;
    this.options = options;
    this.isolationFake = true;
  }
  async add(_name, data) { return { id: `isolated-noop:${data && data.jobId || 'job'}` }; }
  async getJob() { return null; }
  async close() { return undefined; }
  async obliterate() { return 0; }
  async drain() { return undefined; }
  async pause() { return undefined; }
  async resume() { return undefined; }
}

class FakePoolClient {
  async query() { return { rows: [], rowCount: 0, command: 'SELECT' }; }
  release() { return undefined; }
}

class FakePool {
  constructor(config = {}) {
    this.config = config;
    this.isolationFake = true;
  }
  async query() { return { rows: [], rowCount: 0, command: 'SELECT' }; }
  async connect() { return new FakePoolClient(); }
  async end() { return undefined; }
}

const fakeIoredisModule = Object.assign(FakeRedis, {
  __esModule: true,
  default: FakeRedis,
  Redis: FakeRedis,
});

Module._load = function isolatedLoad(request, parent, isMain) {
  if (request === 'ioredis') {
    networkAttempts.push('ioredis');
    return fakeIoredisModule;
  }
  if (request === 'bullmq') {
    networkAttempts.push('bullmq');
    return { Queue: FakeQueue, Worker: FakeQueue, Job: class FakeJob {} };
  }
  if (request === 'pg') {
    networkAttempts.push('pg');
    return { Pool: FakePool, Client: FakePoolClient, PoolClient: FakePoolClient };
  }
  return originalLoad.call(Module, request, parent, isMain);
};

const core = originalLoad.call(Module, '@nestjs/core', module, false);
const originalCreate = core.NestFactory.create.bind(core.NestFactory);

core.NestFactory.create = async function capturedCreate(...args) {
  const app = await originalCreate(...args);
  global.__GCOS_R2_APP__ = app;
  setTimeout(() => {
    runDiagnostics(app).catch((error) => {
      const output = process.env.GCOS_R2_PROBE_OUTPUT || path.join(process.cwd(), 'P0_A_R2_RUNTIME_PROBE.json');
      fs.writeFileSync(output, JSON.stringify({ status: 'FAIL', error: String((error && error.stack) || error), networkAttempts }, null, 2));
      process.stderr.write(JSON.stringify({ status: 'FAIL', error: String((error && error.stack) || error) }, null, 2) + '\n');
      process.exit(1);
    });
  }, 2500);
  return app;
};

function loadedPathsNeedle(needle) {
  return Object.keys(require.cache)
    .filter((file) => file.split(path.sep).join('/').includes(needle))
    .map((file) => file.split(path.sep).join('/'));
}

async function expectDenied(promise, code, messagePart) {
  try {
    await promise;
    throw new Error(`EXPECTED_DENIAL_NOT_OBSERVED:${code}`);
  } catch (error) {
    if (!error || error.code !== code) {
      throw new Error(`unexpected error code: ${error && error.code}; expected ${code}`);
    }
    if (messagePart && !String(error.message).includes(messagePart)) {
      throw new Error(`unexpected error message: ${error.message}; expected part ${messagePart}`);
    }
    return error;
  }
}

async function expectStillUnknown(harness, refundId) {
  const after = await harness.service.get(refundId);
  if (after.status !== 'UNKNOWN') throw new Error(`status was ${after.status}, expected UNKNOWN`);
  if (after.ledgerStatus !== 'NOT_ATTEMPTED') throw new Error(`ledgerStatus was ${after.ledgerStatus}`);
  if (after.providerFundSource !== 'UNKNOWN') throw new Error(`providerFundSource was ${after.providerFundSource}`);
  if (harness.stubLedger && harness.stubLedger.calls.length !== 0) throw new Error('unexpected ledger posting');
  if (harness.entitlement.getCalls().length !== 0) throw new Error('unexpected entitlement revocation');
  return {
    status: after.status,
    ledgerStatus: after.ledgerStatus,
    providerFundSource: after.providerFundSource,
    ledgerPostingCalls: harness.stubLedger ? harness.stubLedger.calls.length : 0,
    entitlementRevocationCalls: harness.entitlement.getCalls().length,
  };
}

async function makeUnknownHarness(helpers, options = {}) {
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
  const harness = helpers.createHarness({
    ...options,
    mock: stubMock,
    binding,
    context,
  });
  const requested = await helpers.requestRefund(harness.service);
  await helpers.approveRefund(harness.service, requested.refundId);
  const unknown = await harness.service.executeMockRefund({
    refundId: requested.refundId,
    scenario: 'UNKNOWN',
    actorId: helpers.PLATFORM_ACTOR,
  });
  return { harness, refundId: requested.refundId, generation: unknown.record.generation };
}

function resolutionInput(helpers, refundId, generation, evidenceSha256, resolution = 'SUCCEEDED') {
  return {
    refundId,
    resolution,
    evidenceSha256: evidenceSha256 || helpers.DIGEST_C,
    reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
    actorId: helpers.PLATFORM_ACTOR,
    expectedGeneration: generation,
  };
}

async function negativeTests(dist, failClosedClass) {
  const helpers = require(path.join(dist, 'refund/tests/refund-test-helpers.js'));
  const results = [];

  async function runCase(name, optionsFn, expectedPart, digest, resolution) {
    const options = optionsFn();
    const { harness, refundId, generation } = await makeUnknownHarness(helpers, options);
    if (!(harness.evidenceLookup instanceof failClosedClass)) {
      throw new Error(`${name}: injected harness adapter is not fail-closed class`);
    }
    const input = resolutionInput(helpers, refundId, generation, digest, resolution);
    const denial = await expectDenied(
      harness.service.resolveUnknown(input),
      'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
      expectedPart,
    );
    const state = await expectStillUnknown(harness, refundId);
    results.push({
      case: name,
      input: {
        resolution: input.resolution,
        evidenceSha256: input.evidenceSha256,
        binding: options.binding === undefined ? 'authoritative-test-binding' : String(options.binding),
        providerAuthorityEvidence: options.evidence === null ? 'fail-closed-default' : String(options.evidence),
      },
      actual_entry: 'node dist/main.js in-process compiled harness',
      injected_adapter: harness.evidenceLookup.constructor.name,
      return: { code: denial.code, message: denial.message },
      state,
      evidence: 'P0_A_R2_ISOLATED_BOOTSTRAP_PROBE.js assertions',
    });
  }

  await runCase(
    'binding_missing_denied',
    () => ({ binding: null, evidence: null }),
    'NO_AUTHORITATIVE_BINDING',
  );
  await runCase(
    'provider_authoritative_evidence_missing_denied',
    () => ({ evidence: null }),
    'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
  );
  await runCase(
    'arbitrary_64hex_digest_denied',
    () => ({ evidence: null }),
    'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
    helpers.DIGEST_B,
  );
  await runCase(
    'caller_succeeded_not_authoritative',
    () => ({ evidence: null }),
    'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
    helpers.DIGEST_C,
    'SUCCEEDED',
  );

  {
    const { harness, refundId, generation } = await makeUnknownHarness(helpers, { evidence: null });
    const input = resolutionInput(helpers, refundId, generation, helpers.DIGEST_C);
    const settled = await Promise.allSettled([
      harness.service.resolveUnknown(input),
      harness.service.resolveUnknown(input),
    ]);
    const denied = settled.filter((x) => x.status === 'rejected');
    const fulfilled = settled.filter((x) => x.status === 'fulfilled');
    const state = await expectStillUnknown(harness, refundId);
    if (fulfilled.length !== 0 || denied.length !== 2) {
      throw new Error('duplicate recovery unexpectedly succeeded');
    }
    results.push({
      case: 'duplicate_recovery_no_successful_posting',
      input: {
        resolution: 'SUCCEEDED',
        evidenceSha256: input.evidenceSha256,
        binding: 'authoritative-test-binding',
        providerAuthorityEvidence: 'fail-closed-default',
        attempts: 2,
      },
      actual_entry: 'node dist/main.js in-process compiled harness',
      injected_adapter: harness.evidenceLookup.constructor.name,
      return: { fulfilled: fulfilled.length, rejected: denied.length },
      state,
      evidence: 'P0_A_R2_ISOLATED_BOOTSTRAP_PROBE.js assertions',
    });
  }

  return results;
}

async function runDiagnostics(app) {
  const apiDir = process.cwd();
  const dist = path.join(apiDir, 'dist');
  const output = process.env.GCOS_R2_PROBE_OUTPUT || path.join(apiDir, 'P0_A_R2_RUNTIME_PROBE.json');

  const tokens = require(path.join(dist, 'refund/refund.tokens.js'));
  const { RefundService } = require(path.join(dist, 'refund/refund.service.js'));
  const { FailClosedUnknownRecoveryEvidenceAdapter } = require(path.join(dist, 'refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'));

  const evidenceAdapter = app.get(tokens.REFUND_UNKNOWN_RECOVERY_EVIDENCE, { strict: false });
  const bindingAdapter = app.get(tokens.REFUND_UNKNOWN_RECOVERY_BINDING, { strict: false });
  const refundService = app.get(RefundService, { strict: false });

  if (!(evidenceAdapter instanceof FailClosedUnknownRecoveryEvidenceAdapter)) {
    throw new Error('DI evidence adapter is not FailClosedUnknownRecoveryEvidenceAdapter');
  }
  if (refundService.evidenceLookup !== evidenceAdapter) {
    throw new Error('RefundService.evidenceLookup is not the DI-resolved evidence adapter');
  }
  if (refundService.bindingLookup !== bindingAdapter) {
    throw new Error('RefundService.bindingLookup is not the DI-resolved binding adapter');
  }

  const evidenceResult = await evidenceAdapter.retrieve({});
  if (evidenceResult.kind !== 'UNAVAILABLE' || evidenceResult.reasonCode !== 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING') {
    throw new Error(`unexpected default evidence result: ${JSON.stringify(evidenceResult)}`);
  }

  const envOverrideNames = Object.keys(process.env)
    .filter((name) => /REFUND|UNKNOWN_RECOVERY|EVIDENCE_ADAPTER/i.test(name))
    .sort();
  if (envOverrideNames.length !== 0) {
    throw new Error(`unexpected environment override names: ${envOverrideNames.join(',')}`);
  }

  const loaded = Object.keys(require.cache).map((file) => file.split(path.sep).join('/'));
  const historicalModules = loaded.filter(
    (file) => file.includes('dist_pre_final_20261204') || file.includes('dist_pre_p0a_r1_20261205'),
  );
  if (historicalModules.length !== 0) {
    throw new Error(`historical dist modules loaded: ${historicalModules.join(',')}`);
  }

  const di = {
    evidence_adapter_constructor: evidenceAdapter.constructor.name,
    evidence_adapter_is_fail_closed: evidenceAdapter instanceof FailClosedUnknownRecoveryEvidenceAdapter,
    evidence_lookup_identity_matches_di: refundService.evidenceLookup === evidenceAdapter,
    binding_lookup_identity_matches_di: refundService.bindingLookup === bindingAdapter,
    default_evidence_result: evidenceResult,
    env_override_names: envOverrideNames,
    refund_service_class: refundService.constructor.name,
  };

  const runtime = {
    cwd: apiDir,
    argv1: process.argv[1] || null,
    resolved_entry: process.argv[1] ? path.resolve(process.argv[1]) : null,
    node_version: process.version,
    api_port: process.env.API_PORT,
    app_is_ready: typeof app.listen === 'function',
  };

  const modulePaths = {
    refund_service: loadedPathsNeedle('/apps/api/dist/refund/refund.service.js'),
    fail_closed_adapter: loadedPathsNeedle('/apps/api/dist/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'),
    order_binding_adapter: loadedPathsNeedle('/apps/api/dist/refund/adapters/order-binding-unknown-recovery.adapter.js'),
    historical_dist_modules: historicalModules,
  };

  const negative = await negativeTests(dist, FailClosedUnknownRecoveryEvidenceAdapter);

  const report = {
    status: 'PASS',
    runtime,
    di,
    module_paths: modulePaths,
    network_client_stubs_loaded: Array.from(new Set(networkAttempts)).sort(),
    negative_tests: negative,
  };

  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  await app.close();
  process.exit(0);
}

function processArgv1Safe() {
  return process.argv[1];
}
