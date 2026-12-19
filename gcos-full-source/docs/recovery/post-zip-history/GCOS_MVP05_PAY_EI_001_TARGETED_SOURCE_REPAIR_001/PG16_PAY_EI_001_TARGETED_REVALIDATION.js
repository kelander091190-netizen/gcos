'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const LOG_PATH = path.join(HERE, 'PG16_TARGETED_REVALIDATION.log');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const EXPECTED_DB = 'gcos_mvp05_rt_down_test';
const EXPECTED_USER = 'gcos_test_admin';
const EXPECTED_MIGRATION_SHA = '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function loadPgPassword() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const index = trimmed.indexOf('=');
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  assert(typeof values.POSTGRES_PASSWORD === 'string' && values.POSTGRES_PASSWORD.length > 0, 'PG16_PASSWORD_MISSING');
  return values.POSTGRES_PASSWORD;
}

async function main() {
  require(path.join(ROOT, 'apps/api/node_modules/reflect-metadata'));
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const { PostgresPaymentIntakeStore } = require(path.join(ROOT, 'apps/api/dist/payment-intake/postgres-payment-intake.store.js'));
  const { PaymentIntakeService } = require(path.join(ROOT, 'apps/api/dist/payment-intake/payment-intake.service.js'));
  const { normalizePaymentEvent } = require(path.join(ROOT, 'apps/api/dist/payment-intake/payment-event-normalizer.js'));

  const pool = new Pool({
    host: '127.0.0.1',
    port: 55432,
    database: EXPECTED_DB,
    user: EXPECTED_USER,
    password: loadPgPassword(),
    ssl: false,
    max: 5,
    connectionTimeoutMillis: 10000,
    application_name: 'gcos_pay_ei_001_targeted_revalidation',
  });

  const result = {
    status: 'FAIL',
    started_at: new Date().toISOString(),
    target: {
      host: '127.0.0.1',
      port: 55432,
      database: EXPECTED_DB,
      user: EXPECTED_USER,
    },
    checks: {},
  };

  try {
    const identityResult = await pool.query(
      "SELECT current_database() AS db, current_user AS db_user, current_setting('server_version') AS server_version",
    );
    const identity = identityResult.rows[0];
    assert(identity.db === EXPECTED_DB, 'TARGET_DB_MISMATCH');
    assert(identity.db_user === EXPECTED_USER, 'TARGET_USER_MISMATCH');
    assert(String(identity.server_version).startsWith('16.6'), 'TARGET_PG_VERSION_MISMATCH');
    result.checks.db_identity = {
      status: 'PASS',
      db: identity.db,
      user: identity.db_user,
      server_version: identity.server_version,
    };

    async function ledgerSnapshot() {
      const summary = await pool.query(
        `SELECT
           (SELECT count(*)::int FROM public.gcos_migration_registry_v2) AS registry,
           (SELECT count(*)::int FROM public.gcos_migration_current_v2) AS current,
           (SELECT count(*)::int FROM public.gcos_migration_applied_v2) AS applied,
           (SELECT count(*)::int FROM public.gcos_migration_attempt_v2) AS attempts,
           (SELECT count(*)::int FROM public.gcos_migration_attempt_v2
             WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')) AS blocking_attempts`,
      );
      const current = await pool.query(
        `SELECT migration_id, direction, generation, file_sha256
           FROM public.gcos_migration_current_v2
          WHERE migration_id = $1`,
        ['0023_payment_event_intake'],
      );
      return {
        registry: Number(summary.rows[0].registry),
        current: Number(summary.rows[0].current),
        applied: Number(summary.rows[0].applied),
        attempts: Number(summary.rows[0].attempts),
        blocking_attempts: Number(summary.rows[0].blocking_attempts),
        migration_0023: current.rows[0] ?? null,
      };
    }

    const ledgerBefore = await ledgerSnapshot();
    assert(ledgerBefore.migration_0023 !== null, 'MIGRATION_0023_NOT_CURRENT');
    assert(ledgerBefore.migration_0023.direction === 'UP', 'MIGRATION_0023_NOT_UP');
    assert(ledgerBefore.migration_0023.file_sha256.trim() === EXPECTED_MIGRATION_SHA, 'MIGRATION_0023_SHA_MISMATCH');
    assert(ledgerBefore.blocking_attempts === 0, 'BLOCKING_MIGRATION_ATTEMPT_PRESENT');
    result.checks.ledger_before = { status: 'PASS', ...ledgerBefore };

    const runId = Date.now().toString(36);
    const tenantId = '000000000000000000000000AB';
    const provider = 'mock-pay';
    const externalEventId = `evt_pay_ei_001_${runId}`;
    const paymentIntentId = `pi_pay_ei_001_${runId}`;
    const orderReference = `order_pay_ei_001_${runId}`;
    const providerReference = `pref_pay_ei_001_${runId}`;

    function rawEvent(amountMinor) {
      return {
        provider,
        external_event_id: externalEventId,
        payment_intent_id: paymentIntentId,
        tenant_id: tenantId,
        type: 'payment_intent.processing',
        is_authoritative: true,
        amount_minor: amountMinor,
        currency: 'USD',
        transaction_currency: 'USD',
        order_reference: orderReference,
        provider_reference: providerReference,
      };
    }

    const rawA = rawEvent(1000);
    const rawB = rawEvent(2000);
    const normalizedA = normalizePaymentEvent(rawA);
    const normalizedB = normalizePaymentEvent(rawB);
    assert(normalizedA.digest !== normalizedB.digest, 'CONFLICT_PAYLOAD_DIGEST_NOT_DISTINCT');

    const clock = { nowMs: () => 1900000000000 };
    let settlementCalls = 0;
    const service = new PaymentIntakeService({
      store: new PostgresPaymentIntakeStore(pool),
      tenantGate: { assertTenant: () => undefined },
      expectedEvidence: {
        async getEvidence() {
          return {
            amount_minor: 1000,
            currency: 'USD',
            transaction_currency: 'USD',
            order_reference: orderReference,
            provider_reference: providerReference,
            tenant_id: tenantId,
            is_authoritative: true,
          };
        },
      },
      settlement: {
        async markPaidOnce() {
          settlementCalls += 1;
          return 'FULFILLED';
        },
      },
      clock,
    });

    const seed = await service.ingest(rawA);
    assert(seed.eventOutcome === 'INSERTED' && seed.transactionResult === 'COMMITTED', 'SEED_NOT_COMMITTED');
    assert(seed.fulfillmentSignal === 'NONE' && seed.settlement === 'NOT_ATTEMPTED', 'SEED_FULFILLMENT_UNEXPECTED');

    const duplicate = await service.ingest(rawA);
    assert(duplicate.kind === 'DUPLICATE_NOOP', 'PKEY_DUPLICATE_KIND_MISMATCH');
    assert(duplicate.eventOutcome === 'DUPLICATE', 'PKEY_DUPLICATE_OUTCOME_MISMATCH');
    assert(duplicate.transactionResult === 'COMMITTED', 'PKEY_DUPLICATE_TX_MISMATCH');
    assert(duplicate.fulfillmentSignal === 'NONE' && duplicate.settlement === 'NOT_ATTEMPTED', 'PKEY_DUPLICATE_FULFILLMENT_UNEXPECTED');

    const conflict = await service.ingest(rawB);
    assert(conflict.kind === 'EVENT_ID_CONFLICT', 'PKEY_CONFLICT_KIND_MISMATCH');
    assert(conflict.eventOutcome === 'EVENT_ID_CONFLICT', 'PKEY_CONFLICT_OUTCOME_MISMATCH');
    assert(conflict.paymentState === 'needs_review', 'PKEY_CONFLICT_STATE_MISMATCH');
    assert(conflict.fulfillmentSignal === 'NONE' && conflict.settlement === 'NOT_ATTEMPTED', 'PKEY_CONFLICT_FULFILLMENT_UNEXPECTED');
    assert(conflict.alertQueued === true, 'PKEY_CONFLICT_ALERT_NOT_QUEUED');
    assert(settlementCalls === 0, 'SETTLEMENT_PORT_CALLED');

    result.checks.service_results = {
      status: 'PASS',
      seed: { kind: seed.kind, eventOutcome: seed.eventOutcome, transactionResult: seed.transactionResult },
      duplicate: { kind: duplicate.kind, eventOutcome: duplicate.eventOutcome, transactionResult: duplicate.transactionResult },
      conflict: {
        kind: conflict.kind,
        eventOutcome: conflict.eventOutcome,
        transactionResult: conflict.transactionResult,
        paymentState: conflict.paymentState,
        fulfillmentSignal: conflict.fulfillmentSignal,
        settlement: conflict.settlement,
        alertQueued: conflict.alertQueued,
      },
      settlement_calls: settlementCalls,
    };

    const probeClient = await pool.connect();
    let observedConstraint = null;
    try {
      await probeClient.query('BEGIN');
      await probeClient.query('SAVEPOINT pay_ei_001_pkey_probe');
      try {
        await probeClient.query(
          `INSERT INTO public.provider_event_inbox (
             l1_key, provider, external_event_id, tenant_id, payment_intent_id,
             first_digest, first_summary, event_type, created_at_ms, immutable
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
          [normalizedA.l1Key, provider, externalEventId, tenantId, paymentIntentId, normalizedB.digest, 'probe-summary', normalizedA.event.type, '1900000000100'],
        );
        throw new Error('PKEY_PROBE_INSERT_ACCEPTED');
      } catch (error) {
        observedConstraint = error && error.constraint ? error.constraint : null;
        if (error.message === 'PKEY_PROBE_INSERT_ACCEPTED') throw error;
        assert(error.code === '23505', 'PKEY_PROBE_NOT_23505');
      }
      await probeClient.query('ROLLBACK TO SAVEPOINT pay_ei_001_pkey_probe');
      await probeClient.query('COMMIT');
    } finally {
      probeClient.release();
    }
    assert(observedConstraint === 'provider_event_inbox_pkey', 'PKEY_PROBE_CONSTRAINT_MISMATCH');
    result.checks.real_pkey_probe = { status: 'PASS', constraint: observedConstraint };

    const inbox = await pool.query(
      `SELECT l1_key, provider, external_event_id, first_digest, first_summary
         FROM public.provider_event_inbox
        WHERE l1_key = $1`,
      [normalizedA.l1Key],
    );
    assert(inbox.rows.length === 1, 'PROVIDER_EVENT_ROW_COUNT_INVALID');
    assert(inbox.rows[0].first_digest === normalizedA.digest, 'FIRST_DIGEST_CHANGED');
    assert(inbox.rows[0].first_summary === normalizedA.summary, 'FIRST_SUMMARY_CHANGED');
    result.checks.first_summary_immutable = {
      status: 'PASS',
      row_count: inbox.rows.length,
      first_digest_retained: true,
      first_summary_retained: true,
    };

    const conflictRecord = await pool.query(
      `SELECT first_digest, conflict_digest, reason
         FROM public.event_conflict_record
        WHERE provider = $1 AND external_event_id = $2`,
      [provider, externalEventId],
    );
    assert(conflictRecord.rows.length === 1, 'CONFLICT_RECORD_COUNT_INVALID');
    assert(conflictRecord.rows[0].first_digest === normalizedA.digest, 'CONFLICT_FIRST_DIGEST_INVALID');
    assert(conflictRecord.rows[0].conflict_digest === normalizedB.digest, 'CONFLICT_DIGEST_INVALID');
    assert(conflictRecord.rows[0].reason === 'EVENT_ID_CONTENT_CONFLICT', 'CONFLICT_REASON_INVALID');
    result.checks.conflict_record = { status: 'PASS', row_count: conflictRecord.rows.length };

    const duplicateAudit = await pool.query(
      `SELECT count(*)::int AS count
         FROM public.payment_state_transition_audit
        WHERE operation_id = $1`,
      [duplicate.operationId],
    );
    assert(Number(duplicateAudit.rows[0].count) === 0, 'DUPLICATE_WROTE_AUDIT');

    const conflictAudit = await pool.query(
      `SELECT to_state, fulfillment_signal, result_kind, requires_alert
         FROM public.payment_state_transition_audit
        WHERE operation_id = $1`,
      [conflict.operationId],
    );
    assert(conflictAudit.rows.length === 1, 'CONFLICT_AUDIT_COUNT_INVALID');
    assert(conflictAudit.rows[0].to_state === 'needs_review', 'CONFLICT_AUDIT_STATE_INVALID');
    assert(conflictAudit.rows[0].fulfillment_signal === 'NONE', 'CONFLICT_AUDIT_FULFILLMENT_INVALID');
    assert(conflictAudit.rows[0].result_kind === 'EVENT_ID_CONFLICT', 'CONFLICT_AUDIT_KIND_INVALID');
    assert(conflictAudit.rows[0].requires_alert === true, 'CONFLICT_AUDIT_ALERT_FLAG_INVALID');
    result.checks.no_fulfillment_authorization = {
      status: 'PASS',
      duplicate_audit_rows: 0,
      conflict_audit: conflictAudit.rows[0],
      settlement_calls: settlementCalls,
    };

    const conflictAlert = await pool.query(
      `SELECT alert_id, type, dedupe_key
         FROM public.alert_outbox
        WHERE external_event_id = $1 AND type = 'EVENT_ID_CONFLICT'`,
      [externalEventId],
    );
    assert(conflictAlert.rows.length === 1, 'CONFLICT_ALERT_COUNT_INVALID');
    result.checks.alert_outbox = { status: 'PASS', row_count: conflictAlert.rows.length };

    const operation = await pool.query(
      `SELECT status, side_effect_status
         FROM public.payment_operation
        WHERE operation_id = $1`,
      [conflict.operationId],
    );
    assert(operation.rows.length === 1, 'CONFLICT_OPERATION_COUNT_INVALID');
    assert(operation.rows[0].side_effect_status === 'NONE', 'CONFLICT_OPERATION_SIDE_EFFECT_INVALID');
    result.checks.operation_side_effect = { status: 'PASS', ...operation.rows[0] };

    const ledgerAfter = await ledgerSnapshot();
    assert(JSON.stringify(ledgerAfter) === JSON.stringify(ledgerBefore), 'LEDGER_STATE_CHANGED');
    result.checks.ledger_after = { status: 'PASS', ...ledgerAfter };

    result.status = 'PASS';
  } catch (error) {
    result.failure = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error) };
  } finally {
    result.finished_at = new Date().toISOString();
    await pool.end();
    fs.writeFileSync(LOG_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}

main();
