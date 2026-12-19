'use strict';
/** Diagnostic: reproduce the settlement steps with error propagation (no swallowing). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const BUILD = process.env.GCOS_E2E_BUILD || 'I:/.gcos_api_nest_build_final_gate_2_20261203';
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const DB = 'gcos_fl_pg16_rt_001';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function uid() { const b = crypto.randomBytes(26); let s = ''; for (let i = 0; i < 26; i += 1) s += CROCKFORD[b[i] % 32]; return s; }
function sha(v) { return crypto.createHash('sha256').update(String(v)).digest('hex'); }
function envValues() { const v = {}; for (const l of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) { const t = l.trim(); if (!t || t.startsWith('#') || !t.includes('=')) continue; const i = t.indexOf('='); v[t.slice(0, i).trim()] = t.slice(i + 1).trim(); } return v; }

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  require(path.join(ROOT, 'apps/api/node_modules/reflect-metadata'));
  const { withTenant } = require(path.join(BUILD, 'db/database.module.js'));
  const { ClientSettlementTransaction } = require(path.join(BUILD, 'financial-ledger/adapters/order-settlement-ledger.adapter.js'));
  const { validateQuoteSnapshot } = require(path.join(BUILD, 'financial-ledger/domain/quote-snapshot.js'));
  const { resolveV1PostingPolicy } = require(path.join(BUILD, 'financial-ledger/domain/policy.js'));
  const env = envValues();
  const admin = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD, database: DB, ssl: false, max: 2 });
  const app = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_app', password: env.APP_PASSWORD, database: DB, ssl: false, max: 2 });

  const label = 'diag'; const tenantId = uid(); const ownerId = uid(); const storeId = uid();
  const productId = uid(); const fileId = uid(); const quoteId = uid(); const orderId = uid();
  const attemptId = uid(); const anchorId = uid(); const bridgeId = uid(); const amount = 12345;
  const orderNo = `GC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8)}`;
  const buyerRef = `guest_${uid()}`; const email = `diag-${uid().toLowerCase()}@example.com`;
  const requestHash = sha(`q-${quoteId}`); const resultDigest = sha(`r-${orderId}`);
  const steps = [];
  const c = admin;
  await c.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,'e2e') ON CONFLICT DO NOTHING`, [ownerId, `${ownerId.toLowerCase()}@x.com`]);
  await c.query(`INSERT INTO approved_currency (code,created_by) VALUES ('USD',$1) ON CONFLICT DO NOTHING`, [ownerId]);
  await c.query(`INSERT INTO tenant (id,owner_user_id,name,status) VALUES ($1,$2,'diag','active')`, [tenantId, ownerId]);
  await c.query(`INSERT INTO store (id,tenant_id,name,slug,is_public) VALUES ($1,$2,'diag',$3,TRUE)`, [storeId, tenantId, `diag-${storeId.toLowerCase()}`]);
  await c.query(`INSERT INTO file_object (id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status,final_object_key,final_version_id,final_sha256,final_size_bytes) VALUES ($1,$2,$3,$4,'digital_delivery',$5,'application/octet-stream',128,'available','clean',$6,$7,repeat('a',64),128)`, [fileId, tenantId, ownerId, `e2e/${fileId}`, 'd.bin', `e2e/${fileId}`, fileId]);
  await c.query(`INSERT INTO product (id,tenant_id,store_id,name,amount_minor,pricing_currency,type,status,digital_file_id) VALUES ($1,$2,$3,$4,$5,'USD','digital','active',$6)`, [productId, tenantId, storeId, 'diag', amount, fileId]);
  await c.query(`INSERT INTO quote (id,tenant_id,idempotency_key,request_hash,status,product_amount_minor,buyer_platform_fee_minor,buyer_payable_total_minor,merchant_commission_minor,merchant_net_amount_minor,pricing_currency,display_currency,transaction_currency,settlement_currency,product_id,product_name_snapshot,product_amount_snapshot,product_currency_snapshot,expires_at) VALUES ($1,$2,$3,$4,'active',$5,0,$5,0,$5,'USD','USD','USD','USD',$6,'diag',$5,'USD',now()+interval '30 min')`, [quoteId, tenantId, `idem-${quoteId}`, requestHash, amount, productId]);
  await c.query(`INSERT INTO customer_order (id,tenant_id,order_no,store_id,product_id,status,buyer_email,amount_minor,pricing_currency,product_name_snapshot,is_mock_payment) VALUES ($1,$2,$3,$4,$5,'pending_payment',$6,$7,'USD','diag',TRUE)`, [orderId, tenantId, orderNo, storeId, productId, email, amount]);
  await c.query(`UPDATE quote SET status='consumed',consumed_at=now(),consumed_order_id=$3 WHERE id=$1 AND tenant_id=$2`, [quoteId, tenantId, orderId]);
  await c.query(`INSERT INTO order_item (id,tenant_id,order_id,product_id,product_name,amount_minor,pricing_currency,digital_file_id) VALUES ($1,$2,$3,$4,'diag',$5,'USD',$6)`, [uid(), tenantId, orderId, productId, amount, fileId]);
  await c.query(`INSERT INTO checkout_attempt (id,tenant_id,buyer_ref,idempotency_key,fingerprint,quote_id,cart_id,cart_version,status,order_id,order_no,result_digest) VALUES ($1,$2,$3,$4,$5,$6,$7,1,'succeeded',$8,$9,$10)`, [attemptId, tenantId, buyerRef, `ca-${uid()}`, sha(`f-${quoteId}`), quoteId, uid(), orderId, orderNo, resultDigest]);
  await c.query(`INSERT INTO guest_order_trust_anchor (id,order_id,order_no,tenant_id,buyer_ref,email_digest,email_verified,source_channel,quote_id,checkout_attempt_id,anchor_digest,anchor_state) VALUES ($1,$2,$3,$4,$5,$6,TRUE,'QUOTE_CHECKOUT',$7,$8,$9,'ACTIVE')`, [anchorId, orderId, orderNo, tenantId, buyerRef, sha(email), quoteId, attemptId, sha(`a-${orderId}`)]);
  await c.query(`INSERT INTO order_fulfillment_bridge (id,tenant_id,order_id,order_no,quote_id,anchor_id,checkout_attempt_id,status) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')`, [bridgeId, tenantId, orderId, orderNo, quoteId, anchorId, attemptId]);
  steps.push('seed_ok');

  const ext = `diag-success-${uid()}`;
  const digest = sha(`${tenantId}:${attemptId}:${ext}:${requestHash}`);
  const idempotencyKey = `payment:${tenantId}:${attemptId}:${ext}`;
  try {
    await withTenant(app, { tenantId }, async (client) => {
      const tx = new ClientSettlementTransaction(client);
      const evidence = await client.query(`SELECT o.id AS order_id, o.order_no, q.id AS quote_id, q.request_hash, q.product_amount_minor, q.buyer_platform_fee_minor, q.merchant_commission_minor, q.buyer_payable_total_minor, q.merchant_net_amount_minor, q.pricing_currency, q.transaction_currency FROM public.checkout_attempt a JOIN public.customer_order o ON o.id=a.order_id AND o.tenant_id=a.tenant_id JOIN public.quote q ON q.id=a.quote_id AND q.tenant_id=a.tenant_id WHERE a.id=$1 AND a.tenant_id=$2 AND a.status='succeeded' AND a.order_no=$3 AND q.status='consumed' AND q.consumed_order_id=o.id`, [attemptId, tenantId, orderNo]);
      steps.push(`evidence_rows=${evidence.rows.length}`);
      const row = evidence.rows[0];
      const snapshot = { quoteId: row.quote_id, quoteHash: row.request_hash.trim(), productAmountMinor: BigInt(row.product_amount_minor), buyerPlatformFeeMinor: BigInt(row.buyer_platform_fee_minor), merchantCommissionMinor: BigInt(row.merchant_commission_minor), buyerPayableTotalMinor: BigInt(row.buyer_payable_total_minor), merchantNetAmountMinor: BigInt(row.merchant_net_amount_minor), pricingCurrency: row.pricing_currency.trim(), transactionCurrency: row.transaction_currency.trim(), feePolicyVersion: 1 };
      const v = validateQuoteSnapshot(snapshot); steps.push(`snapshot=${v.kind}${v.kind !== 'VALID' ? ':' + v.reason : ''}`);
      const p = resolveV1PostingPolicy(snapshot); steps.push(`policy=${p.kind}`);
      steps.push(`cas=${await tx.casOrderToPaid({ tenantId, orderId, orderNo, expectedStates: ['pending_payment', 'payment_failed'] })}`);
      await tx.ensureEntitlement({ tenantId, orderId }); steps.push('entitlement_ok');
      await tx.advanceBridge({ tenantId, orderId, orderNo }); steps.push('bridge_ok');
      const event = { tenantId, ownerScope: 'TENANT', eventType: 'PAYMENT_CAPTURED', sourceDomain: 'PAYMENT', externalReference: ext, idempotencyScope: 'payment-captured', idempotencyKey, digest, amountMinor: snapshot.buyerPayableTotalMinor, currency: snapshot.transactionCurrency, effectiveAt: new Date().toISOString(), policyVersion: 1, payloadSha256: digest };
      const eventId = await tx.recordFinancialEvent(event); steps.push(`event=${eventId}`);
      await tx.transitionEvent(eventId, 'POSTED'); steps.push('transition_ok');
      await tx.finalizeIdempotency({ scope: event.idempotencyScope, tenantId, key: idempotencyKey }, '', 'INSERTED'); steps.push('idem_ok');
      await tx.writeAudit({ tenantId, ownerScope: 'TENANT', action: 'PAYMENT_SETTLEMENT_COMMITTED', targetTable: 'financial_event', targetId: eventId, afterDigest: digest, reasonCode: 'V1_ZERO_FEE_OBSERVATION_ONLY', policyVersion: 1 }); steps.push('audit_ok');
    });
    console.log(JSON.stringify({ status: 'PASS', steps }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', steps, error: { message: error.message, code: error.code, detail: error.detail, hint: error.hint, where: error.where, function: error.function, schema: error.schema } }, null, 2));
  }
  await admin.end(); await app.end();
}
main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
