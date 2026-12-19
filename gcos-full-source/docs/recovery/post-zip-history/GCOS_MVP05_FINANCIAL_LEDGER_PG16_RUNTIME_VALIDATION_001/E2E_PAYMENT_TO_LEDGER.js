'use strict';
/**
 * Stage D — real PostgreSQL 16 E2E:
 *   Buyer Checkout -> PAY-EI -> Order Settlement -> Financial Ledger
 *
 * Drives the REAL compiled production services (PaymentIntakeService +
 * PostgresPaymentIntakeStore + OrderExpectedEvidenceProvider +
 * OrderSettlementLedgerAdapter) against the isolated gcos_fl_pg16_rt_001 DB.
 * No Provider Live API, no real funds, no wallet, no payment.ts/webhook.ts and
 * no PAY-SM/PAY-EI frozen semantics are modified.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const BUILD = process.env.GCOS_E2E_BUILD || 'I:/.gcos_api_nest_build_pg16_e2e_fix';
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'PAYMENT_TO_LEDGER_E2E_RESULTS.json');
const DB = 'gcos_fl_pg16_rt_001';
const HOST = '127.0.0.1';
const PORT = 55432;
const ONLY = process.env.GCOS_E2E_ONLY || null;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function uid() {
  const b = crypto.randomBytes(26);
  let out = '';
  for (let i = 0; i < 26; i += 1) out += CROCKFORD[b[i] % 32];
  return out;
}
function sha(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }

function envValues() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    values[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  if (!values.POSTGRES_PASSWORD || !values.APP_PASSWORD) throw new Error('PG16_PASSWORDS_MISSING');
  return values;
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  require(path.join(ROOT, 'apps/api/node_modules/reflect-metadata'));
  const { PaymentIntakeService } = require(path.join(BUILD, 'payment-intake/payment-intake.service.js'));
  const { PostgresPaymentIntakeStore } = require(path.join(BUILD, 'payment-intake/postgres-payment-intake.store.js'));
  const { OrderExpectedEvidenceProvider } = require(path.join(BUILD, 'payment-intake/integration/order-expected-evidence.provider.js'));
  const { PaymentTenantGate, SystemClock } = require(path.join(BUILD, 'payment-intake/integration/runtime-dependencies.js'));
  const { OrderSettlementLedgerAdapter, ClientSettlementTransaction } = require(path.join(BUILD, 'financial-ledger/adapters/order-settlement-ledger.adapter.js'));
  const { FinancialLedgerPostingService } = require(path.join(BUILD, 'financial-ledger/services/financial-ledger-posting.service.js'));
  const { PostgresLedgerStore } = require(path.join(BUILD, 'financial-ledger/adapters/postgres-ledger.store.js'));
  const env = envValues();

  const admin = new Pool({ host: HOST, port: PORT, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD,
    database: DB, ssl: false, max: 5, connectionTimeoutMillis: 10000, application_name: 'gcos_fl_e2e_admin' });
  const app = new Pool({ host: HOST, port: PORT, user: 'gcos_app', password: env.APP_PASSWORD,
    database: DB, ssl: false, max: 5, connectionTimeoutMillis: 10000, application_name: 'gcos_fl_e2e_app' });

  const result = { started_at: new Date().toISOString(), database: DB, build: BUILD, checks: [] };
  async function check(name, fn) {
    if (ONLY && name !== ONLY) return;
    const started = new Date().toISOString();
    try {
      const detail = await fn();
      result.checks.push({ name, status: 'PASS', started_at: started, finished_at: new Date().toISOString(), detail: detail ?? null });
    } catch (error) {
      result.checks.push({ name, status: 'FAIL', started_at: started, finished_at: new Date().toISOString(),
        error: { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null } });
    }
  }

  const created = { tenants: [], orders: [], quotes: [] };
  async function seedCheckout(label) {
    const tenantId = uid(); const ownerId = uid(); const storeId = uid();
    const productId = uid(); const fileId = uid(); const quoteId = uid();
    const orderId = uid(); const attemptId = uid(); const anchorId = uid(); const bridgeId = uid();
    const orderNo = `GC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8)}`;
    const buyerRef = `guest_${uid()}`;
    const email = `e2e-${label}-${uid().toLowerCase()}@example.com`;
    const requestHash = sha(`quote-${label}-${quoteId}`);
    const resultDigest = sha(`result-${label}-${orderId}`);
    const fingerprint = sha(`fp-${label}-${quoteId}`).replace(/[^0-9a-f]/g, '').padEnd(64, '0').slice(0, 64);
    const emailDigest = sha(email);
    const anchorDigest = sha(`anchor-${label}-${orderId}`);
    const amount = 12345;
    const c = admin;
    await c.query(`INSERT INTO app_user (id, email, password_hash) VALUES ($1,$2,'e2e') ON CONFLICT (id) DO NOTHING`, [ownerId, `owner-${ownerId.toLowerCase()}@example.com`]);
    await c.query(`INSERT INTO approved_currency (code, created_by) VALUES ('USD',$1) ON CONFLICT (code) DO NOTHING`, [ownerId]);
    await c.query(`INSERT INTO tenant (id, owner_user_id, name, status) VALUES ($1,$2,$3,'active') ON CONFLICT (id) DO NOTHING`, [tenantId, ownerId, `E2E ${label}`]);
    await c.query(`INSERT INTO store (id, tenant_id, name, slug, is_public) VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (id) DO NOTHING`, [storeId, tenantId, `E2E ${label}`, `e2e-${storeId.toLowerCase()}`]);
    await c.query(`INSERT INTO file_object (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, status, scan_status, final_object_key, final_version_id, final_sha256, final_size_bytes) VALUES ($1,$2,$3,$4,'digital_delivery',$5,'application/octet-stream',128,'available','clean',$6,$7,repeat('a',64),128) ON CONFLICT (id) DO NOTHING`, [fileId, tenantId, ownerId, `e2e/${fileId}`, 'e2e.bin', `e2e/${fileId}`, fileId]);
    await c.query(`INSERT INTO product (id, tenant_id, store_id, name, amount_minor, pricing_currency, type, status, digital_file_id) VALUES ($1,$2,$3,$4,$5,'USD','digital','active',$6) ON CONFLICT (id) DO NOTHING`, [productId, tenantId, storeId, `E2E digital ${productId}`, amount, fileId]);
    await c.query(`INSERT INTO quote (id, tenant_id, idempotency_key, request_hash, status, product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor, merchant_commission_minor, merchant_net_amount_minor, pricing_currency, display_currency, transaction_currency, settlement_currency, product_id, product_name_snapshot, product_amount_snapshot, product_currency_snapshot, expires_at) VALUES ($1,$2,$3,$4,'active',$5,0,$5,0,$5,'USD','USD','USD','USD',$6,$7,$5,'USD',now()+interval '30 minutes')`, [quoteId, tenantId, `idem-${label}-${quoteId}`, requestHash, amount, productId, `E2E ${productId}`]);
    await c.query(`INSERT INTO customer_order (id, tenant_id, order_no, store_id, product_id, status, buyer_email, amount_minor, pricing_currency, product_name_snapshot, is_mock_payment) VALUES ($1,$2,$3,$4,$5,'pending_payment',$6,$7,'USD',$8,TRUE)`, [orderId, tenantId, orderNo, storeId, productId, email, amount, `E2E ${productId}`]);
    await c.query(`UPDATE quote SET status='consumed', consumed_at=now(), consumed_order_id=$3 WHERE id=$1 AND tenant_id=$2`, [quoteId, tenantId, orderId]);
    await c.query(`INSERT INTO order_item (id, tenant_id, order_id, product_id, product_name, amount_minor, pricing_currency, digital_file_id) VALUES ($1,$2,$3,$4,$5,$6,'USD',$7)`, [uid(), tenantId, orderId, productId, `E2E ${productId}`, amount, fileId]);
    await c.query(`INSERT INTO checkout_attempt (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id, cart_id, cart_version, status, order_id, order_no, result_digest) VALUES ($1,$2,$3,$4,$5,$6,$7,1,'succeeded',$8,$9,$10)`, [attemptId, tenantId, buyerRef, `ca-${label}-${uid()}`, fingerprint, quoteId, uid(), orderId, orderNo, resultDigest]);
    await c.query(`INSERT INTO guest_order_trust_anchor (id, order_id, order_no, tenant_id, buyer_ref, email_digest, email_verified, source_channel, quote_id, checkout_attempt_id, anchor_digest, anchor_state) VALUES ($1,$2,$3,$4,$5,$6,TRUE,'QUOTE_CHECKOUT',$7,$8,$9,'ACTIVE')`, [anchorId, orderId, orderNo, tenantId, buyerRef, emailDigest, quoteId, attemptId, anchorDigest]);
    await c.query(`INSERT INTO order_fulfillment_bridge (id, tenant_id, order_id, order_no, quote_id, anchor_id, checkout_attempt_id, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')`, [bridgeId, tenantId, orderId, orderNo, quoteId, anchorId, attemptId]);
    created.tenants.push(tenantId); created.orders.push(orderId); created.quotes.push(quoteId);
    return { label, tenantId, storeId, productId, fileId, quoteId, orderId, orderNo, attemptId,
      anchorId, bridgeId, buyerRef, email, requestHash, amount, ownerId };
  }

  function makeService() {
    const store = new PostgresPaymentIntakeStore(app);
    const tenantGate = new PaymentTenantGate();
    const expectedEvidence = new OrderExpectedEvidenceProvider(app);
    const settlement = new OrderSettlementLedgerAdapter(app);
    const clock = new SystemClock();
    return { service: new PaymentIntakeService({ store, tenantGate, expectedEvidence, settlement, clock }),
      store, tenantGate, expectedEvidence, settlement, clock };
  }
  function raw(f, externalEventId, type, patch = {}) {
    return { provider: 'mock', external_event_id: externalEventId, payment_intent_id: f.attemptId,
      tenant_id: f.tenantId, type, is_authoritative: true, amount_minor: f.amount,
      currency: 'USD', transaction_currency: 'USD', order_reference: f.orderNo,
      provider_reference: f.attemptId, ...patch };
  }
  async function orderState(orderId) {
    const r = await admin.query(`SELECT status, paid_at IS NOT NULL AS paid FROM customer_order WHERE id=$1`, [orderId]);
    return r.rows[0] || null;
  }
  async function chainCounts(orderId, tenantId) {
    const r = await admin.query(`SELECT
      (SELECT count(*) FROM delivery_entitlement WHERE order_id=$1 AND tenant_id=$2)::int AS entitlement,
      (SELECT count(*) FROM order_fulfillment_bridge WHERE order_id=$1 AND tenant_id=$2 AND status='fulfilled')::int AS bridge,
      (SELECT count(*) FROM financial_event WHERE tenant_id=$2 AND event_type='PAYMENT_CAPTURED')::int AS events,
      (SELECT count(*) FROM financial_audit_log WHERE tenant_id=$2)::int AS audits`, [orderId, tenantId]);
    return r.rows[0];
  }

  // A real original journal is required for reversal journal FK integrity. A
  // v1 zero-fee capture only records observations, so the E2E harness creates
  // this authoritative Journal directly through the deployed DEFINER functions.
  async function seedOriginalJournal(f) {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', f.tenantId]);
      const eventId = uid();
      const eventDigest = sha(`e2e-original-event-${f.tenantId}-${eventId}`);
      await client.query(
        `SELECT public.gcos_financial_record_event($1::jsonb)`,
        [JSON.stringify({
          eventId,
          ownerScope: 'TENANT',
          tenantId: f.tenantId,
          eventType: 'PAYMENT_CAPTURED',
          sourceDomain: 'PAYMENT',
          externalReference: `e2e-original-${eventId}`,
          idempotencyScope: 'e2e-original-capture',
          idempotencyKey: `e2e-original-${eventId}`,
          digest: eventDigest,
          amountMinor: '10000',
          currency: 'USD',
          effectiveAt: new Date().toISOString(),
          policyVersion: 1,
          payloadSha256: sha(`e2e-original-payload-${eventId}`),
        })],
      );
      const journalId = uid();
      const journalDigest = sha(`e2e-original-journal-${journalId}`);
      const posted = await client.query(
        `SELECT public.gcos_financial_post_journal($1::jsonb) AS payload`,
        [JSON.stringify({
          ownerScope: 'TENANT',
          tenantId: f.tenantId,
          journalId,
          journalType: 'E2E_ORIGINAL_FEE_JOURNAL',
          currency: 'USD',
          businessDate: new Date().toISOString().slice(0, 10),
          sourceEventId: eventId,
          idempotencyScope: 'e2e-original-journal',
          idempotencyKey: `e2e-original-${journalId}`,
          digest: journalDigest,
          lines: [
            { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: '10000', currency: 'USD', feeType: 'BUYER_FEE' },
            { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '10000', currency: 'USD', feeType: 'BUYER_FEE' },
          ],
        })],
      );
      await client.query('COMMIT');
      const id = posted.rows[0]?.payload?.journalId;
      if (!id) throw new Error('E2E_ORIGINAL_JOURNAL_NOT_CREATED');
      return String(id);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original */ }
      throw error;
    } finally {
      client.release();
    }
  }

  // D01 — legitimate authoritative success: the core money path.
  await check('D01_valid_payment_success', async () => {
    const f = await seedCheckout('d01');
    const { service } = makeService();
    const created = await service.ingest(raw(f, `d01-intent-${uid()}`, 'INTENT_CREATED'));
    assert(created.kind === 'APPLIED' && created.paymentState === 'processing', `INTENT_NOT_APPLIED:${created.kind}`);
    const ext = `d01-success-${uid()}`;
    const success = await service.ingest(raw(f, ext, 'PROVIDER_SUCCEEDED'));
    assert(success.kind === 'APPLIED', `SUCCESS_NOT_APPLIED:${success.kind}:${success.reason || ''}`);
    assert(success.paymentState === 'succeeded', `STATE_NOT_SUCCEEDED:${success.paymentState}`);
    assert(success.fulfillmentSignal === 'CANDIDATE', `SIGNAL_NOT_CANDIDATE:${success.fulfillmentSignal}`);
    assert(success.settlement === 'FULFILLED', `SETTLEMENT_NOT_FULFILLED:${success.settlement}`);
    const order = await orderState(f.orderId);
    assert(order && order.status === 'paid' && order.paid, `ORDER_NOT_PAID:${JSON.stringify(order)}`);
    const counts = await chainCounts(f.orderId, f.tenantId);
    assert(counts.entitlement === 1 && counts.bridge === 1 && counts.events >= 1 && counts.audits >= 1,
      `CHAIN_COUNTS_INVALID:${JSON.stringify(counts)}`);
    return { kind: success.kind, settlement: success.settlement, order, counts };
  });

  // D02 — duplicate external_event_id must be a no-op, one settlement only.
  await check('D02_duplicate_payment_event', async () => {
    const f = await seedCheckout('d02');
    const { service } = makeService();
    await service.ingest(raw(f, `d02-intent-${uid()}`, 'INTENT_CREATED'));
    const ext = `d02-success-${uid()}`;
    const first = await service.ingest(raw(f, ext, 'PROVIDER_SUCCEEDED'));
    assert(first.settlement === 'FULFILLED', `FIRST_NOT_FULFILLED:${first.settlement}`);
    const dup = await service.ingest(raw(f, ext, 'PROVIDER_SUCCEEDED'));
    assert(dup.kind === 'DUPLICATE_NOOP' && dup.settlement === 'NOT_ATTEMPTED', `DUPLICATE_INVALID:${dup.kind}:${dup.settlement}`);
    const counts = await chainCounts(f.orderId, f.tenantId);
    assert(counts.events === 1, `DUPLICATE_EVENT_ROWS:${counts.events}`);
    return { first: first.settlement, duplicate: dup.kind, counts };
  });

  // D03 — same external_event_id with different content => EVENT_ID_CONFLICT.
  await check('D03_external_event_id_conflict', async () => {
    const f = await seedCheckout('d03');
    const { service } = makeService();
    await service.ingest(raw(f, `d03-intent-${uid()}`, 'INTENT_CREATED'));
    const ext = `d03-success-${uid()}`;
    const first = await service.ingest(raw(f, ext, 'PROVIDER_SUCCEEDED'));
    assert(first.settlement === 'FULFILLED', `FIRST_NOT_FULFILLED:${first.settlement}`);
    const conflict = await service.ingest(raw(f, ext, 'PROVIDER_SUCCEEDED', { amount_minor: f.amount + 1 }));
    assert(conflict.kind === 'EVENT_ID_CONFLICT', `NOT_CONFLICT:${conflict.kind}`);
    assert(conflict.paymentState === 'needs_review' && conflict.fulfillmentSignal === 'NONE' && conflict.settlement === 'NOT_ATTEMPTED',
      `CONFLICT_SEMANTICS_INVALID:${conflict.paymentState}:${conflict.fulfillmentSignal}:${conflict.settlement}`);
    const firstEvent = await admin.query(`SELECT first_digest, first_summary FROM provider_event_inbox WHERE tenant_id=$1 AND external_event_id=$2`, [f.tenantId, ext]);
    assert((firstEvent.rowCount ?? 0) === 1, 'FIRST_EVENT_NOT_RETAINED');
    const alerts = await admin.query(`SELECT count(*)::int n FROM alert_outbox WHERE tenant_id=$1 AND type='EVENT_ID_CONFLICT'`, [f.tenantId]);
    assert(alerts.rows[0].n >= 1, 'CONFLICT_ALERT_MISSING');
    return { kind: conflict.kind, state: conflict.paymentState, alert: alerts.rows[0].n, firstDigest: firstEvent.rows[0].first_digest };
  });

  // D04 — out-of-order authoritative success (no INTENT_CREATED) must not fulfill.
  await check('D04_out_of_order_event_no_fulfillment', async () => {
    const f = await seedCheckout('d04');
    const { service } = makeService();
    const early = await service.ingest(raw(f, `d04-early-${uid()}`, 'PROVIDER_SUCCEEDED'));
    assert(early.settlement === 'NOT_ATTEMPTED', `EARLY_SUCCESS_SETTLED:${early.settlement}:${early.kind}`);
    const order = await orderState(f.orderId);
    assert(order.status === 'pending_payment' && !order.paid, `EARLY_SUCCESS_CHANGED_ORDER:${JSON.stringify(order)}`);
    return { kind: early.kind, settlement: early.settlement, order };
  });

  // D05 — evidence mismatch (amount differs from Quote/Order) quarantines, no fulfillment.
  await check('D05_amount_mismatch_quarantine', async () => {
    const f = await seedCheckout('d05');
    const { service } = makeService();
    await service.ingest(raw(f, `d05-intent-${uid()}`, 'INTENT_CREATED'));
    const bad = await service.ingest(raw(f, `d05-bad-${uid()}`, 'PROVIDER_SUCCEEDED', { amount_minor: f.amount + 777 }));
    assert(bad.settlement === 'NOT_ATTEMPTED', `MISMATCH_SETTLED:${bad.settlement}`);
    assert(bad.paymentState === 'needs_review' || bad.paymentState === 'unknown_review', `MISMATCH_STATE:${bad.paymentState}`);
    const order = await orderState(f.orderId);
    assert(order.status === 'pending_payment' && !order.paid, `MISMATCH_CHANGED_ORDER:${JSON.stringify(order)}`);
    return { kind: bad.kind, state: bad.paymentState, settlement: bad.settlement };
  });

  // D06 — UNKNOWN commit must never fulfill; recovery settles exactly once.
  await check('D06_unknown_no_fulfillment_then_recovery', async () => {
    const f = await seedCheckout('d06');
    const { service, store } = makeService();
    // Seed a genuine UNKNOWN operation in the authoritative store.
    const opId = `d06-op-${uid()}`; const ext = `d06-success-${uid()}`;
    const n = raw(f, ext, 'PROVIDER_SUCCEEDED');
    const { normalizePaymentEvent } = require(path.join(BUILD, 'payment-intake/payment-event-normalizer.js'));
    const normalized = normalizePaymentEvent(n);
    const now = Date.now();
    // UNKNOWN recovery is authoritative only when the inbox row and the
    // transition audit are both present on a fresh read. Seed that exact
    // committed evidence set; absence must keep the operation UNKNOWN.
    const firstDigest = sha(`d06-${ext}`);
    const firstSummary = JSON.stringify({ order_reference: f.orderNo, amount_minor: f.amount, currency: 'USD' });
    await admin.query(
      `INSERT INTO provider_event_inbox (l1_key,provider,external_event_id,tenant_id,payment_intent_id,first_digest,first_summary,event_type,created_at_ms,immutable)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
      [normalized.l1Key, 'mock', ext, f.tenantId, f.attemptId, firstDigest, firstSummary, 'PROVIDER_SUCCEEDED', now],
    );
    await admin.query(
      `INSERT INTO payment_state_transition_audit (audit_id,tenant_id,payment_intent_id,external_event_id,operation_id,from_state,to_state,event_type,reason,fulfillment_signal,result_kind,requires_alert,recorded_at_ms)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [`${opId}-audit`, f.tenantId, f.attemptId, ext, opId, 'processing', 'succeeded', 'PROVIDER_SUCCEEDED',
        'PROVIDER_SUCCEEDED', 'CANDIDATE', 'APPLIED', false, now],
    );
    const attemptId = `${opId}-a1`;
    await admin.query(`INSERT INTO payment_operation (operation_id,tenant_id,provider,external_event_id,payment_intent_id,l1_key,expected_generation,active_attempt_id,status,side_effect_status,updated_at_ms) VALUES ($1,$2,$3,$4,$5,$6,1,$7,'UNKNOWN','NONE',$8)`, [opId, f.tenantId, 'mock', ext, f.attemptId, normalized.l1Key, attemptId, now]);
    await admin.query(
      `INSERT INTO operation_control (operation_id,tenant_id,expected_generation,active_attempt_id,status,updated_at_ms)
       VALUES ($1,$2,1,$3,'UNKNOWN',$4)`,
      [opId, f.tenantId, attemptId, now],
    );
    await admin.query(
      `INSERT INTO operation_attempt (attempt_id,tenant_id,operation_id,generation,state,created_at_ms,updated_at_ms)
       VALUES ($1,$2,$3,1,'IN_PROGRESS',$4,$4)`,
      [attemptId, f.tenantId, opId, now],
    );
    const before = await orderState(f.orderId);
    assert(before.status === 'pending_payment' && !before.paid, 'UNKNOWN_ALREADY_FULFILLED');
    const recovered = await service.recoverUnknownOperations();
    assert(recovered === 1, `RECOVERY_COUNT:${recovered}`);
    const after = await orderState(f.orderId);
    assert(after.status === 'paid' && after.paid, `RECOVERY_NOT_SETTLED:${JSON.stringify(after)}`);
    const op = await admin.query(`SELECT status, side_effect_status FROM payment_operation WHERE operation_id=$1`, [opId]);
    assert(op.rows[0].status === 'CONFIRMED_COMMITTED', `OP_STATUS:${op.rows[0].status}`);
    return { before, recovered, after, op: op.rows[0] };
  });

  // D07 — ALREADY_PAID duplicate delivery with full consistency (order+entitlement+bridge).
  await check('D07_already_paid_consistency', async () => {
    const f = await seedCheckout('d07');
    const { settlement } = makeService();
    const first = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.attemptId, orderReference: f.orderNo, externalEventId: `d07-e1-${uid()}` });
    assert(first === 'FULFILLED', `FIRST_NOT_FULFILLED:${first}`);
    const second = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.attemptId, orderReference: f.orderNo, externalEventId: `d07-e2-${uid()}` });
    assert(second === 'ALREADY_FULFILLED', `SECOND_NOT_ALREADY_FULFILLED:${second}`);
    const counts = await chainCounts(f.orderId, f.tenantId);
    assert(counts.entitlement === 1 && counts.bridge === 1, `ALREADY_PAID_COUNTS:${JSON.stringify(counts)}`);
    return { first, second, counts };
  });

  // D08 — ALREADY_PAID with a broken bridge must fail closed and write an audit.
  await check('D08_already_paid_inconsistency_fails_closed', async () => {
    const f = await seedCheckout('d08');
    const { settlement } = makeService();
    const first = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.attemptId, orderReference: f.orderNo, externalEventId: `d08-e1-${uid()}` });
    assert(first === 'FULFILLED', `FIRST_NOT_FULFILLED:${first}`);
    await admin.query(`UPDATE order_fulfillment_bridge SET status='pending' WHERE tenant_id=$1 AND order_id=$2`, [f.tenantId, f.orderId]);
    const second = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.attemptId, orderReference: f.orderNo, externalEventId: `d08-e2-${uid()}` });
    assert(second === 'REJECTED', `INCONSISTENT_NOT_REJECTED:${second}`);
    const audit = await admin.query(`SELECT count(*)::int n FROM financial_audit_log WHERE tenant_id=$1 AND action='PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT'`, [f.tenantId]);
    assert(audit.rows[0].n >= 1, 'INCONSISTENCY_AUDIT_MISSING');
    return { first, second, audit: audit.rows[0].n };
  });

  // D09 — unconfirmed/non-authoritative event must not fulfill.
  await check('D09_unconfirmed_event_no_fulfillment', async () => {
    const f = await seedCheckout('d09');
    const { service } = makeService();
    await service.ingest(raw(f, `d09-intent-${uid()}`, 'INTENT_CREATED'));
    const unauth = await service.ingest(raw(f, `d09-succ-${uid()}`, 'PROVIDER_SUCCEEDED', { is_authoritative: false }));
    assert(unauth.settlement === 'NOT_ATTEMPTED', `UNAUTH_SETTLED:${unauth.settlement}:${unauth.kind}`);
    const order = await orderState(f.orderId);
    assert(order.status === 'pending_payment' && !order.paid, `UNAUTH_CHANGED_ORDER:${JSON.stringify(order)}`);
    return { kind: unauth.kind, settlement: unauth.settlement };
  });

  // D10 — refund with unconfirmed Provider must produce observation only, no journal/fund movement.
  await check('D10_refund_unconfirmed_observation_only', async () => {
    const f = await seedCheckout('d10');
    const posting = new FinancialLedgerPostingService(new PostgresLedgerStore(app));
    const snapshot = { quoteId: f.quoteId, quoteHash: f.requestHash, productAmountMinor: BigInt(f.amount),
      buyerPlatformFeeMinor: 0n, merchantCommissionMinor: 0n, buyerPayableTotalMinor: BigInt(f.amount),
      merchantNetAmountMinor: BigInt(f.amount), pricingCurrency: 'USD', transactionCurrency: 'USD', feePolicyVersion: 1 };
    const digest = sha(`refund-${uid()}`);
    const out = await posting.postRefundSucceeded({ tenantId: f.tenantId, quoteSnapshot: snapshot,
      originalJournalId: uid(), refundCurrency: 'USD', cumulativeRefundMinor: 100n, rBPrev: 0n, rMPrev: 0n,
      refundId: `rf-${uid()}`, providerRefundReference: `pr-${uid()}`, refundedAt: new Date().toISOString(),
      providerRefundConfirmed: false, providerFundSource: 'UNKNOWN', providerEvidenceDigest: digest,
      arOutstandingMinor: 0n });
    assert(out.kind === 'OBSERVED_ONLY', `REFUND_UNCONFIRMED_NOT_OBSERVED:${JSON.stringify(out)}`);
    const journals = await admin.query(`SELECT count(*)::int n FROM journal WHERE tenant_id=$1`, [f.tenantId]);
    assert(journals.rows[0].n === 0, `REFUND_UNCONFIRMED_WROTE_JOURNAL:${journals.rows[0].n}`);
    return { kind: out.kind, journals: journals.rows[0].n };
  });

  // D11 — refund with confirmed Provider + real fee portion posts a balanced reversal journal.
  await check('D11_refund_confirmed_reversal_journal', async () => {
    const f = await seedCheckout('d11');
    const posting = new FinancialLedgerPostingService(new PostgresLedgerStore(app));
    const snapshot = { quoteId: f.quoteId, quoteHash: f.requestHash, productAmountMinor: 10000n,
      buyerPlatformFeeMinor: 1000n, merchantCommissionMinor: 500n, buyerPayableTotalMinor: 11000n,
      merchantNetAmountMinor: 9500n, pricingCurrency: 'USD', transactionCurrency: 'USD', feePolicyVersion: 1 };
    const digest = sha(`refund-conf-${uid()}`);
    // The reversal must reference a real Journal. GCOS_SETTLEMENT_RECEIVABLE is
    // an approved known fund source; MERCHANT_PROCEEDS is deliberately rejected
    // by policy when a GCOS fee portion is present (covered by C09).
    const originalJournalId = await seedOriginalJournal(f);
    const out = await posting.postRefundSucceeded({ tenantId: f.tenantId, quoteSnapshot: snapshot,
      originalJournalId, refundCurrency: 'USD', cumulativeRefundMinor: 600n, rBPrev: 0n, rMPrev: 0n,
      refundId: `rf-${uid()}`, providerRefundReference: `pr-${uid()}`, refundedAt: new Date().toISOString(),
      providerRefundConfirmed: true, providerFundSource: 'GCOS_SETTLEMENT_RECEIVABLE', providerEvidenceDigest: digest,
      arOutstandingMinor: 11000n });
    assert(out.kind === 'POSTED' && out.journalId, `REFUND_CONFIRMED_NOT_POSTED:${JSON.stringify(out)}`);
    const lines = await admin.query(`SELECT direction, amount_minor FROM journal_line WHERE journal_id=$1 ORDER BY line_no`, [out.journalId]);
    const debit = lines.rows.filter((r) => r.direction === 'DEBIT').reduce((s, r) => s + Number(r.amount_minor), 0);
    const credit = lines.rows.filter((r) => r.direction === 'CREDIT').reduce((s, r) => s + Number(r.amount_minor), 0);
    // P0=10000, B0=1000, M0=500, Rcum=600 => rB=60, rM=30. Product principal
    // stays in MEMO_OBSERVATION; only the real fee portions are reversed.
    const expectedReversal = 90;
    assert(lines.rows.length === 4 && debit === credit && debit === expectedReversal,
      `REVERSAL_NOT_BALANCED:${JSON.stringify(lines.rows)}`);
    const reversal = await admin.query(
      `SELECT reversal_of_journal_id::text FROM journal WHERE journal_id=$1`, [out.journalId],
    );
    assert(reversal.rows[0]?.reversal_of_journal_id === originalJournalId, 'REVERSAL_TARGET_INVALID');
    return { kind: out.kind, journalId: out.journalId, originalJournalId, lines: lines.rows, debit, credit };
  });

  // D12 — v1 zero-fee posting: payment fact recorded as observation, never a revenue journal.
  await check('D12_zero_fee_observation_only_no_revenue', async () => {
    const f = await seedCheckout('d12');
    const posting = new FinancialLedgerPostingService(new PostgresLedgerStore(app));
    const snapshot = { quoteId: f.quoteId, quoteHash: f.requestHash, productAmountMinor: BigInt(f.amount),
      buyerPlatformFeeMinor: 0n, merchantCommissionMinor: 0n, buyerPayableTotalMinor: BigInt(f.amount),
      merchantNetAmountMinor: BigInt(f.amount), pricingCurrency: 'USD', transactionCurrency: 'USD', feePolicyVersion: 1 };
    const digest = sha(`capture-${uid()}`);
    const externalEventId = `d12-${uid()}`;
    const out = await posting.postPaymentCaptured({ tenantId: f.tenantId, quoteSnapshot: snapshot,
      expectedAmountMinor: BigInt(f.amount), expectedCurrency: 'USD', orderReference: f.orderNo,
      paymentIntentId: f.attemptId, externalEventId,
      providerFact: {
        provider: 'mock', externalReference: f.attemptId, externalEventId,
        amountMinor: BigInt(f.amount), currency: 'USD', settlementCurrency: null,
        eventDigest: digest, capturedAt: new Date().toISOString(), rawEvidenceDigest: digest,
      },
      providerEvidenceDigest: digest });
    assert(out.kind === 'OBSERVED_ONLY', `CAPTURE_NOT_OBSERVED:${JSON.stringify(out)}`);
    const obs = await admin.query(`SELECT count(*)::int n FROM financial_observation WHERE tenant_id=$1`, [f.tenantId]);
    const journals = await admin.query(`SELECT count(*)::int n FROM journal WHERE tenant_id=$1`, [f.tenantId]);
    assert(obs.rows[0].n === 2 && journals.rows[0].n === 0, `OBSERVATION_COUNTS:${obs.rows[0].n}:${journals.rows[0].n}`);
    return { kind: out.kind, observations: obs.rows[0].n, journals: journals.rows[0].n };
  });

  result.finished_at = new Date().toISOString();
  result.summary = { total: result.checks.length,
    passed: result.checks.filter((c) => c.status === 'PASS').length,
    failed: result.checks.filter((c) => c.status === 'FAIL').length };
  result.status = result.summary.failed === 0 ? 'PASS' : 'FAIL';
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, summary: result.summary, out: OUT }, null, 2));
  await admin.end(); await app.end();
}
main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
