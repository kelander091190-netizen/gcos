#!/usr/bin/env node
/* P0-A consolidated runtime probe.
 * Preloaded with NODE_OPTIONS=--require before the real `node dist/main.js`.
 * Stubs only network clients; does not alter dist, source, DI registrations,
 * Provider configuration, production config, or funds paths.
 */
'use strict';

const fs = require('node:fs');
const http = require('node:http');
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
  async add(_name, data) { return { id: `isolated-noop:${(data && data.jobId) || 'job'}` }; }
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

const fakeIoredis = Object.assign(FakeRedis, { __esModule: true, default: FakeRedis, Redis: FakeRedis });
Module._load = function isolatedLoad(request, parent, isMain) {
  if (request === 'ioredis') {
    networkAttempts.push('ioredis');
    return fakeIoredis;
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
  global.__GCOS_C_APP__ = app;
  setTimeout(() => {
    runDiagnostics(app).catch((error) => {
      const output = process.env.GCOS_C_PROBE_OUTPUT || path.join(process.cwd(), 'P0_A_C_RUNTIME_PROBE.json');
      fs.writeFileSync(output, JSON.stringify({
        status: 'FAIL',
        error: String((error && error.stack) || error),
        networkAttempts: Array.from(new Set(networkAttempts)).sort(),
      }, null, 2));
      process.stderr.write(JSON.stringify({ status: 'FAIL', error: String((error && error.stack) || error) }) + '\n');
      process.exit(1);
    });
  }, 2500);
  return app;
};

function loadedPathsNeedle(needle) {
  return Object.keys(require.cache)
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.includes(needle));
}

async function expectDenied(promise, code, messagePart) {
  try {
    await promise;
    throw new Error(`EXPECTED_DENIAL_NOT_OBSERVED:${code}`);
  } catch (error) {
    if (!error || error.code !== code) {
      throw new Error(`unexpected code ${error && error.code}; expected ${code}`);
    }
    if (messagePart && !String(error.message).includes(messagePart)) {
      throw new Error(`unexpected message ${error.message}; expected part ${messagePart}`);
    }
    return error;
  }
}

function httpProbe(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/v1/health', timeout: 3000 }, (res) => {
      res.resume();
      resolve({ statusCode: res.statusCode || null });
    });
    req.on('error', (error) => resolve({ error: String(error.message || error) }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ error: 'HTTP_TIMEOUT' });
    });
  });
}

async function makeUnknownState(helpers, service, options = {}) {
  const mock = new helpers.StubMock();
  mock.defaultResult = helpers.mockResult({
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
    mock,
    binding,
    context,
    evidence: null,
  });

  const { Test } = require('@nestjs/testing');
  const { DatabaseModule } = require(path.join(process.cwd(), 'dist/db/database.module.js'));
  const { RateLimitModule } = require(path.join(process.cwd(), 'dist/common/rate-limit/rate-limit.module.js'));
  const { RefundModule } = require(path.join(process.cwd(), 'dist/refund/refund.module.js'));
  const tokens = require(path.join(process.cwd(), 'dist/refund/refund.tokens.js'));
  const { RefundService } = require(path.join(process.cwd(), 'dist/refund/refund.service.js'));
  const { FailClosedUnknownRecoveryEvidenceAdapter } = require(path.join(process.cwd(), 'dist/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'));

  let builder = Test.createTestingModule({ imports: [DatabaseModule, RateLimitModule, RefundModule] })
    .overrideProvider(tokens.REFUND_REPOSITORY).useValue(harness.repository)
    .overrideProvider(tokens.REFUND_MOCK_ADAPTER).useValue(harness.mock)
    .overrideProvider(tokens.REFUND_LEDGER).useValue(harness.ledger)
    .overrideProvider(tokens.REFUND_ENTITLEMENT_REVOCATION).useValue(harness.entitlement)
    .overrideProvider(tokens.REFUND_UNKNOWN_RECOVERY_BINDING).useValue(harness.bindingLookup);

  if (options.authorityFixture) {
    const stubEvidence = new helpers.StubUnknownRecoveryEvidence();
    stubEvidence.result = options.authorityFixture;
    builder = builder.overrideProvider(tokens.REFUND_UNKNOWN_RECOVERY_EVIDENCE).useValue(stubEvidence);
  }

  const moduleRef = await builder.compile();
  const nestService = moduleRef.get(RefundService, { strict: false });
  const evidenceAdapter = moduleRef.get(tokens.REFUND_UNKNOWN_RECOVERY_EVIDENCE, { strict: false });

  if (nestService.evidenceLookup !== evidenceAdapter) {
    throw new Error('NestRefundService.evidenceLookup is not the DI-resolved evidence adapter');
  }
  if (!options.authorityFixture && !(evidenceAdapter instanceof FailClosedUnknownRecoveryEvidenceAdapter)) {
    throw new Error('default DI evidence adapter is not FailClosedUnknownRecoveryEvidenceAdapter');
  }

  const requested = await helpers.requestRefund(nestService);
  await helpers.approveRefund(nestService, requested.refundId);
  const unknown = await nestService.executeMockRefund({
    refundId: requested.refundId,
    scenario: 'UNKNOWN',
    actorId: helpers.PLATFORM_ACTOR,
  });

  return {
    moduleRef,
    harness,
    service: nestService,
    evidenceAdapter,
    refundId: requested.refundId,
    generation: unknown.record.generation,
    authorityFixtureUsed: Boolean(options.authorityFixture),
  };
}

function resolutionInput(helpers, refundId, generation, digest, resolution = 'SUCCEEDED') {
  return {
    refundId,
    resolution,
    evidenceSha256: digest || helpers.DIGEST_C,
    reasonCode: 'MANUAL_AUTHORITATIVE_SUCCESS',
    actorId: helpers.PLATFORM_ACTOR,
    expectedGeneration: generation,
  };
}

async function assertUnchanged(state, helpers) {
  const after = await state.service.get(state.refundId);
  if (after.status !== 'UNKNOWN') throw new Error(`status=${after.status}`);
  if (after.generation !== state.generation) throw new Error(`generation changed ${state.generation}->${after.generation}`);
  if (after.ledgerStatus !== 'NOT_ATTEMPTED') throw new Error(`ledgerStatus=${after.ledgerStatus}`);
  if (after.providerFundSource !== 'UNKNOWN') throw new Error(`providerFundSource=${after.providerFundSource}`);
  const postings = state.harness.stubLedger ? state.harness.stubLedger.calls.length : 0;
  const revocations = state.harness.entitlement.getCalls().length;
  if (postings !== 0) throw new Error(`postingCalls=${postings}`);
  if (revocations !== 0) throw new Error(`revocationCalls=${revocations}`);
  void helpers;
  return {
    status: after.status,
    generation: after.generation,
    ledgerStatus: after.ledgerStatus,
    providerFundSource: after.providerFundSource,
    postingCalls: postings,
    entitlementRevocationCalls: revocations,
  };
}

async function nestNegativeTests() {
  const dist = path.join(process.cwd(), 'dist');
  const helpers = require(path.join(dist, 'refund/tests/refund-test-helpers.js'));
  const results = [];

  async function deniedCase(name, options, expectedPart, digest, resolution) {
    const state = await makeUnknownState(helpers, null, options);
    try {
      const input = resolutionInput(helpers, state.refundId, state.generation, digest, resolution);
      const denial = await expectDenied(state.service.resolveUnknown(input), 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING', expectedPart);
      const unchanged = await assertUnchanged(state, helpers);
      results.push({
        case: name,
        entry: 'NestJS TestingModule compiled from apps/api/dist/refund/refund.module.js',
        adapter: state.evidenceAdapter.constructor.name,
        authorityFixtureUsed: state.authorityFixtureUsed,
        return: { code: denial.code, message: denial.message },
        unchanged,
      });
    } finally {
      await state.moduleRef.close();
    }
  }

  await deniedCase('default_fail_closed_denied', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING');
  await deniedCase('binding_missing_denied', { binding: null }, 'NO_AUTHORITATIVE_BINDING');
  await deniedCase('arbitrary_64hex_digest_denied', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING', helpers.DIGEST_B);
  await deniedCase('caller_succeeded_not_authoritative', {}, 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING', helpers.DIGEST_C, 'SUCCEEDED');
  await deniedCase('amount_mismatch_denied', { binding: helpers.authoritativeBinding({ amountMinor: '9000' }) }, 'AMOUNT_MISMATCH');
  await deniedCase('currency_mismatch_denied', { binding: helpers.authoritativeBinding({ currency: 'CNY' }) }, 'CURRENCY_MISMATCH');
  await deniedCase('binding_digest_unverifiable_denied', { binding: { ...helpers.authoritativeBinding(), evidenceSha256: helpers.DIGEST_B } }, 'BINDING_DIGEST_UNVERIFIABLE');

  {
    const state = await makeUnknownState(helpers, null, {});
    try {
      const input = resolutionInput(helpers, state.refundId, state.generation + 10, helpers.DIGEST_C);
      const denial = await expectDenied(state.service.resolveUnknown(input), 'REFUND_STATE_CONFLICT');
      const unchanged = await assertUnchanged(state, helpers);
      results.push({
        case: 'generation_mismatch_denied',
        entry: 'NestJS TestingModule compiled from apps/api/dist/refund/refund.module.js',
        adapter: state.evidenceAdapter.constructor.name,
        authorityFixtureUsed: false,
        return: { code: denial.code, message: denial.message },
        unchanged,
      });
    } finally {
      await state.moduleRef.close();
    }
  }

  {
    const state = await makeUnknownState(helpers, null, {});
    try {
      const input = resolutionInput(helpers, state.refundId, state.generation, helpers.DIGEST_C);
      const settled = await Promise.allSettled([
        state.service.resolveUnknown(input),
        state.service.resolveUnknown(input),
      ]);
      const fulfilled = settled.filter((x) => x.status === 'fulfilled').length;
      const rejected = settled.filter((x) => x.status === 'rejected').length;
      const unchanged = await assertUnchanged(state, helpers);
      if (fulfilled !== 0 || rejected !== 2) throw new Error(`duplicate result ${fulfilled}/${rejected}`);
      results.push({
        case: 'duplicate_recovery_no_posting',
        entry: 'NestJS TestingModule compiled from apps/api/dist/refund/refund.module.js',
        adapter: state.evidenceAdapter.constructor.name,
        authorityFixtureUsed: false,
        return: { fulfilled, rejected },
        unchanged,
      });
    } finally {
      await state.moduleRef.close();
    }
  }

  {
    const authorityFixture = helpers.authoritativeEvidence({ evidenceSha256: helpers.DIGEST_B });
    const state = await makeUnknownState(helpers, null, { authorityFixture });
    try {
      const input = resolutionInput(helpers, state.refundId, state.generation, helpers.DIGEST_C);
      const denial = await expectDenied(state.service.resolveUnknown(input), 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING', 'EVIDENCE_DIGEST_MISMATCH');
      const unchanged = await assertUnchanged(state, helpers);
      results.push({
        case: 'authority_shaped_evidence_digest_mismatch_denied',
        entry: 'NestJS TestingModule compiled from apps/api/dist/refund/refund.module.js',
        adapter: state.evidenceAdapter.constructor.name,
        authorityFixtureUsed: true,
        note: 'negative-only authority-shaped fixture; not real Provider authority and not accepted',
        return: { code: denial.code, message: denial.message },
        unchanged,
      });
    } finally {
      await state.moduleRef.close();
    }
  }

  {
    const stateA = await makeUnknownState(helpers, null, {});
    const stateB = await makeUnknownState(helpers, null, {
      binding: helpers.authoritativeBinding({
        orderItemId: '01J0000000000000000000000Z',
        orderId: '01J0000000000000000000000Y',
      }),
    });
    try {
      const inputA = resolutionInput(helpers, stateA.refundId, stateA.generation, helpers.DIGEST_C);
      const inputB = resolutionInput(helpers, stateB.refundId, stateB.generation, helpers.DIGEST_C);
      const settled = await Promise.allSettled([
        stateA.service.resolveUnknown(inputA),
        stateB.service.resolveUnknown(inputB),
      ]);
      const unchangedA = await assertUnchanged(stateA, helpers);
      const unchangedB = await assertUnchanged(stateB, helpers);
      if (settled.some((x) => x.status === 'fulfilled')) throw new Error('different-item concurrent recovery unexpectedly succeeded');
      results.push({
        case: 'different_order_item_concurrent_denial_isolated',
        entry: 'NestJS TestingModule compiled from apps/api/dist/refund/refund.module.js',
        adapter: stateA.evidenceAdapter.constructor.name,
        authorityFixtureUsed: false,
        return: { fulfilled: 0, rejected: 2 },
        stateA: unchangedA,
        stateB: unchangedB,
      });
    } finally {
      await stateA.moduleRef.close();
      await stateB.moduleRef.close();
    }
  }

  return results;
}

async function runDiagnostics(app) {
  const apiDir = process.cwd();
  const dist = path.join(apiDir, 'dist');
  const output = process.env.GCOS_C_PROBE_OUTPUT || path.join(apiDir, 'P0_A_C_RUNTIME_PROBE.json');

  const tokens = require(path.join(dist, 'refund/refund.tokens.js'));
  const { RefundService } = require(path.join(dist, 'refund/refund.service.js'));
  const { FailClosedUnknownRecoveryEvidenceAdapter } = require(path.join(dist, 'refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'));

  const evidenceAdapter = app.get(tokens.REFUND_UNKNOWN_RECOVERY_EVIDENCE, { strict: false });
  const bindingAdapter = app.get(tokens.REFUND_UNKNOWN_RECOVERY_BINDING, { strict: false });
  const refundService = app.get(RefundService, { strict: false });

  if (!(evidenceAdapter instanceof FailClosedUnknownRecoveryEvidenceAdapter)) {
    throw new Error('production DI evidence adapter is not fail-closed');
  }
  if (refundService.evidenceLookup !== evidenceAdapter) {
    throw new Error('production RefundService.evidenceLookup is not the DI-resolved adapter');
  }
  if (refundService.bindingLookup !== bindingAdapter) {
    throw new Error('production RefundService.bindingLookup is not the DI-resolved adapter');
  }

  const evidenceResult = await evidenceAdapter.retrieve({});
  if (evidenceResult.kind !== 'UNAVAILABLE' || evidenceResult.reasonCode !== 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING') {
    throw new Error(`unexpected default evidence result: ${JSON.stringify(evidenceResult)}`);
  }

  const envOverrideNames = Object.keys(process.env)
    .filter((name) => /REFUND_UNKNOWN_RECOVERY|EVIDENCE_ADAPTER/i.test(name))
    .sort();
  if (envOverrideNames.length !== 0) {
    throw new Error(`unexpected runtime override names: ${envOverrideNames.join(',')}`);
  }

  const loaded = Object.keys(require.cache).map((file) => file.split(path.sep).join('/'));
  const historical = loaded.filter((file) => file.includes('dist_pre_final_20261204') || file.includes('dist_pre_p0a_r1_20261205') || file.includes('dist_pre_consolidated_20261205'));
  if (historical.length !== 0) throw new Error(`historical dist loaded: ${historical.join(',')}`);

  const health = await httpProbe(Number(process.env.API_PORT || 3000));
  const negative = await nestNegativeTests();

  const report = {
    status: 'PASS',
    runtime: {
      cwd: apiDir,
      argv1: process.argv[1] || null,
      resolved_entry: process.argv[1] ? path.resolve(process.argv[1]) : null,
      node_version: process.version,
      api_port: process.env.API_PORT,
      health_probe: health,
    },
    production_di: {
      refund_service_class: refundService.constructor.name,
      evidence_adapter_class: evidenceAdapter.constructor.name,
      evidence_adapter_is_fail_closed: evidenceAdapter instanceof FailClosedUnknownRecoveryEvidenceAdapter,
      evidence_lookup_identity_matches_di: refundService.evidenceLookup === evidenceAdapter,
      binding_lookup_identity_matches_di: refundService.bindingLookup === bindingAdapter,
      default_evidence_result: evidenceResult,
      env_override_names: envOverrideNames,
    },
    module_paths: {
      refund_service: loadedPathsNeedle('/apps/api/dist/refund/refund.service.js'),
      fail_closed_adapter: loadedPathsNeedle('/apps/api/dist/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'),
      order_binding_adapter: loadedPathsNeedle('/apps/api/dist/refund/adapters/order-binding-unknown-recovery.adapter.js'),
      historical_dist_modules: historical,
    },
    network_client_stubs_loaded: Array.from(new Set(networkAttempts)).sort(),
    nest_runtime_negative_tests: negative,
  };

  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  await app.close();
  process.exit(0);
}
