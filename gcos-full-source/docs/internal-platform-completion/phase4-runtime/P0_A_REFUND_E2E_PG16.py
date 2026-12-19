#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 4 P0-A fresh-data Refund -> Order -> Entitlement -> Ledger PG16 chain.

Uses only the dedicated isolated database gcos_phase4_p0_a_refund_pg16_rt_001.
The mock payment event chain is produced by the frozen PAY-SM reducer and then
bound through 0027 before the approved R2 refund lifecycle runs. No provider,
real funds, production DB or frozen semantic change is involved.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
ADMIN_USER = "gcos_test_admin"
APP_USER = "gcos_app"
TEMPLATE_DB = "gcos_phase3_1_e_mock_binding_pg16_rt_001"
DB = "gcos_phase4_p0_a_refund_pg16_rt_001"

ULID_CHARS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid(seed: str) -> str:
    h = hashlib.sha256(seed.encode()).digest()
    return "".join(ULID_CHARS[h[i % len(h)] % 32] for i in range(26))


def env() -> dict[str, str]:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            values[k.strip()] = v.strip()
    return values


def psql(db: str, user: str, password: str, sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={password}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )


def must(db: str, user: str, password: str, sql: str, label: str, steps: list) -> str:
    r = psql(db, user, password, sql)
    steps.append({
        "step": label,
        "returncode": r.returncode,
        "stdout_tail": r.stdout[-2000:],
        "stderr_tail": r.stderr[-2000:],
    })
    if r.returncode != 0:
        raise SystemExit(f"SQL_FAILED_{label}: {r.stderr[-800:]}")
    return r.stdout.strip()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def json_lit(payload: dict) -> str:
    return lit(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


def app_call(tenant_id: str, sql_body: str, app_pw: str, label: str, steps: list) -> str:
    sql = f"""
BEGIN;
SET LOCAL app.tenant_id = '{tenant_id}';
SET LOCAL app.refund_platform = '';
{sql_body}
COMMIT;
"""
    return must(DB, APP_USER, app_pw, sql, label, steps)


def scalar(query: str, admin_pw: str, label: str, steps: list) -> str:
    return must(DB, ADMIN_USER, admin_pw, query, label, steps)


def main() -> None:
    assert DB.startswith("gcos_phase4_") and "prod" not in DB
    values = env()
    admin_pw, app_pw = values["POSTGRES_PASSWORD"], values["APP_PASSWORD"]
    steps: list[dict[str, object]] = []

    exists = psql("postgres", ADMIN_USER, admin_pw,
                  f"SELECT 1 FROM pg_database WHERE datname='{DB}'").stdout.strip()
    if exists == "1":
        fn_check = psql(DB, ADMIN_USER, admin_pw,
                        "SELECT to_regprocedure('public.gcos_order_binding_insert_v1(jsonb)') IS NOT NULL").stdout.strip()
        if fn_check != "t":
            dropped = psql("postgres", ADMIN_USER, admin_pw, f'DROP DATABASE IF EXISTS "{DB}"')
            if dropped.returncode != 0:
                raise SystemExit(f"DROP_INCOMPATIBLE_TARGET_FAILED: {dropped.stderr[-500:]}")
            exists = "0"
    if exists != "1":
        r = psql("postgres", ADMIN_USER, admin_pw,
                 f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
        if r.returncode != 0:
            raise SystemExit(f"CREATE_DATABASE_FAILED: {r.stderr[-500:]}")

    node_script = HERE / "P0_A_PAYSM_EVENT.js"
    node = subprocess.run(["node", str(node_script)], cwd=ROOT, text=True,
                          capture_output=True, timeout=120)
    if node.returncode != 0:
        raise SystemExit(f"PAYSM_SCRIPT_FAILED: {node.stderr[-800:]}")
    fixture = json.loads(node.stdout)
    reducer = fixture["reducer"]
    if not (
        reducer["intent"]["kind"] == "APPLIED"
        and reducer["intent"]["to"] == "processing"
        and reducer["success"]["kind"] == "APPLIED"
        and reducer["success"]["to"] == "succeeded"
        and reducer["success"]["fulfillment_signal"] == "CANDIDATE"
        and reducer["duplicate"]["kind"] == "DUPLICATE_NOOP"
    ):
        raise SystemExit(f"PAYSM_UNEXPECTED: {reducer}")
    steps.append({"step": "P0A-01 frozen PAY-SM reducer", "returncode": 0,
                  "stdout_tail": json.dumps(reducer, ensure_ascii=False)})

    ids = fixture["ids"]
    digests = fixture["digests"]
    amt = fixture["amountMinor"]
    cur = fixture["currency"]
    tenant = ids["tenantId"]
    order_id = ids["orderId"]
    item_id = ids["orderItemId"]
    entitlement_id = ids["entitlementId"]
    buyer_ref = ids["buyerRef"]
    order_no = ids["orderNo"]
    checkout_id = ids["checkoutAttemptId"]

    refund_id = ulid("p0a-refund-" + fixture["nonce"])
    refund_transition_ids = [ulid(f"p0a-refund-transition-{i}-{fixture['nonce']}") for i in range(6)]
    refund_audit_ids = [ulid(f"p0a-refund-audit-{i}-{fixture['nonce']}") for i in range(6)]
    idem_key = "p0a-refund-idem-" + fixture["nonce"]
    provider_ref = "mock-refund-" + refund_id
    evidence_sha = "e" * 64
    refund_event_id = ulid("p0a-refund-fin-event-" + fixture["nonce"])
    refund_event_digest = hashlib.sha256(f"{refund_id}:{provider_ref}".encode()).hexdigest()
    refund_payload_sha = hashlib.sha256(f"refund-payload:{refund_id}".encode()).hexdigest()
    task_id = ulid("p0a-revoke-task-" + fixture["nonce"])
    checkout_fingerprint = hashlib.sha256(f"checkout-fingerprint:{fixture['nonce']}".encode()).hexdigest()

    seed_parts = [f"""
BEGIN;
INSERT INTO public.app_user(id,email,password_hash)
VALUES ('{ids['ownerId']}', 'p0a-{ids['ownerId']}@example.test', 'x')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.tenant(id,owner_user_id,name)
VALUES ('{tenant}', '{ids['ownerId']}', 'P0-A tenant')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.store(id,tenant_id,name,slug,is_public,created_at,updated_at)
VALUES ('{ids['storeId']}','{tenant}','P0-A Store','p0a-store-{fixture['nonce']}',TRUE,now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes)
VALUES ('{ids['fileId']}','{tenant}','{ids['ownerId']}','p0a/{fixture['nonce']}','digital_delivery','p0a.txt','text/plain',10)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.product(id,tenant_id,store_id,name,amount_minor,pricing_currency,status,category,created_at,updated_at)
VALUES ('{ids['productId']}','{tenant}','{ids['storeId']}','P0-A Product',{amt},'{cur}','active','p0a',now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.customer_order(id,tenant_id,order_no,store_id,product_id,status,buyer_email,
  amount_minor,pricing_currency,product_name_snapshot,product_desc_snapshot,is_mock_payment)
VALUES ('{order_id}','{tenant}','{order_no}','{ids['storeId']}','{ids['productId']}','paid',
  'p0a@example.test',{amt},'{cur}','P0-A Product','P0-A',TRUE)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.order_item(id,tenant_id,order_id,product_id,product_name,amount_minor,pricing_currency,digital_file_id)
VALUES ('{item_id}','{tenant}','{order_id}','{ids['productId']}','P0-A Product',{amt},'{cur}','{ids['fileId']}')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.delivery_entitlement(id,tenant_id,order_id,order_item_id,file_id,buyer_email,status)
VALUES ('{entitlement_id}','{tenant}','{order_id}','{item_id}','{ids['fileId']}','p0a@example.test','active')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.quote(id,tenant_id,idempotency_key,request_hash,status,product_amount_minor,
  buyer_platform_fee_minor,buyer_payable_total_minor,merchant_commission_minor,merchant_net_amount_minor,
  pricing_currency,display_currency,transaction_currency,settlement_currency,product_id,
  product_name_snapshot,product_desc_snapshot,product_amount_snapshot,product_currency_snapshot,
  expires_at,consumed_at,consumed_order_id,created_at,updated_at)
VALUES ('{ids['quoteId']}','{tenant}','p0a-quote-{fixture['nonce']}','{digests['quoteHash']}','consumed',
  {amt},0,{amt},0,{amt},'{cur}','{cur}','{cur}','{cur}','{ids['productId']}',
  'P0-A Product','P0-A',{amt},'{cur}',now()+interval '30 minutes',now(),'{order_id}',now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.checkout_attempt(id,tenant_id,buyer_ref,idempotency_key,fingerprint,quote_id,cart_id,
  cart_version,status,order_id,order_no,result_digest,created_at,updated_at)
VALUES ('{checkout_id}','{tenant}','{buyer_ref}','p0a-checkout-{fixture['nonce']}','{checkout_fingerprint}',
  '{ids['quoteId']}','{ids['cartId']}',1,'succeeded','{order_id}','{order_no}','{digests['paymentDigest2']}',now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.guest_order_trust_anchor(id,order_id,order_no,tenant_id,buyer_ref,created_app_user_id,
  email_digest,email_verified,source_channel,quote_id,checkout_attempt_id,anchor_digest,anchor_state,created_at,updated_at)
VALUES ('{ids['anchorId']}','{order_id}','{order_no}','{tenant}','{buyer_ref}','{ids['ownerId']}',
  '{'a'*64}',TRUE,'QUOTE_CHECKOUT','{ids['quoteId']}','{checkout_id}','{'b'*64}','ACTIVE',now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.order_fulfillment_bridge(id,tenant_id,order_id,order_no,quote_id,anchor_id,
  checkout_attempt_id,status,created_at,updated_at)
VALUES ('{ids['bridgeId']}','{tenant}','{order_id}','{order_no}','{ids['quoteId']}','{ids['anchorId']}',
  '{checkout_id}','fulfilled',now(),now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.provider_event_inbox(l1_key,provider,external_event_id,tenant_id,payment_intent_id,
  first_digest,first_summary,event_type,created_at_ms,immutable)
VALUES ('{ids['externalEventId1']}','mock','{ids['externalEventId1']}','{tenant}','{checkout_id}',
  '{digests['paymentDigest1']}','{json.dumps(fixture['events'][0], separators=(',',':')).replace("'", "''")}',
  'INTENT_CREATED',{int(datetime.now(timezone.utc).timestamp()*1000)},TRUE),
  ('{ids['externalEventId2']}','mock','{ids['externalEventId2']}','{tenant}','{checkout_id}',
  '{digests['paymentDigest2']}','{json.dumps(fixture['events'][1], separators=(',',':')).replace("'", "''")}',
  'PROVIDER_SUCCEEDED',{int(datetime.now(timezone.utc).timestamp()*1000)},TRUE)
ON CONFLICT (l1_key) DO NOTHING;
INSERT INTO public.payment_state(tenant_id,payment_intent_id,state,seen_event_ids,seen_event_digests,updated_at_ms)
VALUES ('{tenant}','{checkout_id}','succeeded',
  '{json.dumps([ids['externalEventId1'],ids['externalEventId2']])}'::jsonb,
  '{json.dumps({ids['externalEventId1']: digests['paymentDigest1'], ids['externalEventId2']: digests['paymentDigest2']})}'::jsonb,
  {int(datetime.now(timezone.utc).timestamp()*1000)})
ON CONFLICT (tenant_id,payment_intent_id) DO NOTHING;
INSERT INTO public.payment_state_transition_audit(audit_id,tenant_id,payment_intent_id,external_event_id,
  operation_id,from_state,to_state,event_type,reason,fulfillment_signal,result_kind,requires_alert,recorded_at_ms)
VALUES ('{ulid('p0a-ps-audit-1-'+fixture['nonce'])}','{tenant}','{checkout_id}','{ids['externalEventId1']}',
  '{checkout_id}','requires_payment','processing','INTENT_CREATED','INTENT_SUBMITTED','NONE','APPLIED',FALSE,
  {int(datetime.now(timezone.utc).timestamp()*1000)}),
  ('{ulid('p0a-ps-audit-2-'+fixture['nonce'])}','{tenant}','{checkout_id}','{ids['externalEventId2']}',
  '{checkout_id}','processing','succeeded','PROVIDER_SUCCEEDED','PROVIDER_AUTHORITATIVE_SUCCESS','CANDIDATE','APPLIED',FALSE,
  {int(datetime.now(timezone.utc).timestamp()*1000)})
ON CONFLICT (tenant_id,external_event_id,operation_id) DO NOTHING;
COMMIT;
"""]
    must(DB, ADMIN_USER, admin_pw, "".join(seed_parts), "P0A-02 seed fresh order and PAY-SM state", steps)

    fin_event_payload = {
        "eventId": ids["financialEventId"],
        "ownerScope": "TENANT",
        "tenantId": tenant,
        "eventType": "PAYMENT_CAPTURED",
        "sourceDomain": "PAYMENT",
        "externalReference": ids["externalEventId2"],
        "idempotencyScope": "p0a-payment",
        "idempotencyKey": ids["externalEventId2"],
        "digest": digests["financialDigest"],
        "amountMinor": str(amt),
        "currency": cur,
        "effectiveAt": fixture["occurredAt"],
        "policyVersion": 1,
        "payloadSha256": digests["paymentDigest2"],
    }
    app_call(tenant,
             f"SELECT public.gcos_financial_record_event({json_lit(fin_event_payload)}::jsonb) AS v;",
             app_pw, "P0A-03 financial payment event", steps)

    must(DB, ADMIN_USER, admin_pw, f"""
BEGIN;
INSERT INTO public.journal(journal_id,owner_scope,tenant_id,journal_type,currency,business_date,
  source_event_id,idempotency_scope,idempotency_key,journal_digest)
VALUES ('{ids['journalId']}','TENANT','{tenant}','PAYMENT','{cur}',CURRENT_DATE,
  '{ids['financialEventId']}','p0a-payment','{ids['journalId']}','{'0'*64}')
ON CONFLICT (journal_id) DO NOTHING;
COMMIT;
""", "P0A-04 seed original journal", steps)

    binding_payload = {
        "bindingId": ids["bindingId"],
        "tenantId": tenant,
        "orderId": order_id,
        "orderItemId": item_id,
        "orderNo": order_no,
        "quoteId": ids["quoteId"],
        "quoteHash": digests["quoteHash"],
        "checkoutAttemptId": checkout_id,
        "paymentEventId": ids["paymentEventId"],
        "paymentEventRef": ids["externalEventId2"],
        "paymentEventDigest": digests["paymentDigest2"],
        "financialEventId": ids["financialEventId"],
        "financialEventDigest": digests["financialDigest"],
        "journalId": None,
        "factMode": "MOCK_ONLY",
        "amountMinor": str(amt),
        "currency": cur,
        "policyVersion": 1,
        "evidenceSha256": digests["bindingEvidenceSha256"],
    }
    binding_out = app_call(tenant,
                           f"SELECT public.gcos_order_binding_insert_v1({json_lit(binding_payload)}::jsonb) AS v;",
                           app_pw, "P0A-05 MOCK_ONLY order binding", steps)
    binding = json.loads(binding_out)
    if binding.get("evidenceSha256") != digests["bindingEvidenceSha256"]:
        raise SystemExit("BINDING_DIGEST_MISMATCH")

    quote_snapshot = {
        "quoteId": ids["quoteId"],
        "quoteHash": digests["quoteHash"],
        "productAmountMinor": str(amt),
        "buyerPlatformFeeMinor": "0",
        "buyerPayableTotalMinor": str(amt),
        "merchantCommissionMinor": "0",
        "merchantNetAmountMinor": str(amt),
        "pricingCurrency": cur,
        "transactionCurrency": cur,
        "feePolicyVersion": 1,
    }
    request_payload = {
        "tenantId": tenant,
        "refundId": refund_id,
        "orderId": order_id,
        "orderItemId": item_id,
        "productId": ids["productId"],
        "buyerRef": buyer_ref,
        "amountMinor": amt,
        "principalMinor": amt,
        "currency": cur,
        "reason": "P0-A fresh-data refund",
        "idempotencyKey": idem_key,
        "transitionId": refund_transition_ids[0],
        "auditId": refund_audit_ids[0],
        "actorId": buyer_ref,
        "reasonCode": "BUYER_REFUND_REQUESTED",
        "requestId": "p0a-request",
        "quoteSnapshot": quote_snapshot,
        "bindingId": ids["bindingId"],
        "bindingEvidenceSha256": digests["bindingEvidenceSha256"],
        "isFullRefund": True,
        "arOutstandingMinor": 0,
        "entitlementId": entitlement_id,
    }
    inserted = app_call(tenant,
                        f"SELECT public.gcos_refund_insert_request_v2({json_lit(request_payload)}::jsonb) AS v;",
                        app_pw, "P0A-06 refund request v2", steps)
    if inserted != refund_id:
        raise SystemExit(f"REFUND_ID_MISMATCH {inserted}")

    duplicate_payload = dict(request_payload)
    duplicate_payload["refundId"] = ulid("p0a-refund-dup-" + fixture["nonce"])
    duplicate_payload["transitionId"] = refund_transition_ids[1]
    duplicate_payload["auditId"] = refund_audit_ids[1]
    duplicate = app_call(tenant,
                         f"SELECT public.gcos_refund_insert_request_v2({json_lit(duplicate_payload)}::jsonb) AS v;",
                         app_pw, "P0A-07 duplicate refund request", steps)
    if duplicate != refund_id:
        raise SystemExit("REFUND_IDEMPOTENCY_FAILED")

    transitions = [
        ("UNDER_REVIEW", 1, "REVIEW", "REVIEW_STARTED", 1),
        ("APPROVED", 2, "APPROVE", "PLATFORM_APPROVED", 2),
        ("PROCESSING", 3, "SUBMIT", "MOCK_SUBMITTED", 3),
        ("SUCCEEDED", 4, "CONFIRM", "MOCK_REFUND_SUCCEEDED", 4),
    ]
    for to_status, generation, action, reason, idx in transitions:
        payload = {
            "tenantId": tenant,
            "refundId": refund_id,
            "toStatus": to_status,
            "generation": generation,
            "actorType": "PLATFORM",
            "actorId": "p0a-platform-reviewer",
            "reasonCode": reason,
            "idempotencyKey": f"p0a-{to_status.lower()}-{fixture['nonce']}",
            "transitionId": refund_transition_ids[idx],
            "auditId": refund_audit_ids[idx],
            "action": action,
        }
        app_call(tenant,
                 f"SELECT public.gcos_refund_transition({json_lit(payload)}::jsonb) AS v;",
                 app_pw, f"P0A-08 transition {to_status}", steps)

    metadata = {
        "tenantId": tenant,
        "refundId": refund_id,
        "generation": 5,
        "providerStatus": "SUCCEEDED",
        "providerRefundReference": provider_ref,
        "providerFundSource": "MERCHANT_PROCEEDS",
        "evidenceDigest": evidence_sha,
        "ledgerStatus": "OBSERVED_ONLY",
    }
    app_call(tenant, f"SELECT public.gcos_refund_update_metadata({json_lit(metadata)}::jsonb);",
             app_pw, "P0A-09 ledger observation metadata", steps)

    refund_fin_payload = {
        "eventId": refund_event_id,
        "ownerScope": "TENANT",
        "tenantId": tenant,
        "eventType": "REFUND_SUCCEEDED_OBSERVED",
        "sourceDomain": "REFUND",
        "externalReference": provider_ref,
        "idempotencyScope": "p0a-refund",
        "idempotencyKey": refund_id,
        "digest": refund_event_digest,
        "amountMinor": str(amt),
        "currency": cur,
        "effectiveAt": datetime.now(timezone.utc).isoformat(),
        "policyVersion": 1,
        "payloadSha256": refund_payload_sha,
    }
    app_call(tenant,
             f"SELECT public.gcos_financial_record_event({json_lit(refund_fin_payload)}::jsonb) AS v;",
             app_pw, "P0A-10 refund financial event", steps)
    observation_payload = {
        "tenantId": tenant,
        "accountCode": "9000-MERCHANT-PROCEEDS-OBS",
        "sourceEventId": refund_event_id,
        "amountMinor": amt,
        "currency": cur,
        "providerReference": provider_ref,
        "payloadSha256": refund_payload_sha,
    }
    app_call(tenant,
             f"SELECT public.gcos_financial_record_observation({json_lit(observation_payload)}::jsonb);",
             app_pw, "P0A-11 observation-only financial observation", steps)

    revoke_payload = {
        "tenantId": tenant,
        "refundId": refund_id,
        "taskId": task_id,
        "orderId": order_id,
        "entitlementId": entitlement_id,
        "evidenceSha256": evidence_sha,
    }
    app_call(tenant,
             f"SELECT public.gcos_refund_ensure_revoke_task({json_lit(revoke_payload)}::jsonb) AS v;",
             app_pw, "P0A-12 entitlement revoke task ensure", steps)
    claimed_out = app_call(tenant,
                           f"SELECT public.gcos_refund_claim_revoke_task('{tenant}','p0a-worker') AS v;",
                           app_pw, "P0A-13 revoke task claim", steps)
    claimed = json.loads(claimed_out)
    if claimed.get("refundId") != refund_id:
        raise SystemExit(f"REVOKE_CLAIM_MISMATCH {claimed}")
    task_gen = scalar(
        f"SELECT generation FROM public.entitlement_revoke_task WHERE task_id='{task_id}' AND tenant_id='{tenant}'",
        admin_pw, "P0A-14 revoke task generation", steps)
    finish_payload = {
        "tenantId": tenant,
        "taskId": task_id,
        "generation": int(task_gen),
        "state": "DONE",
        "lastErrorCode": None,
    }
    app_call(tenant,
             f"SELECT public.gcos_refund_finish_revoke_task({json_lit(finish_payload)}::jsonb);",
             app_pw, "P0A-15 revoke task finish", steps)

    assertions = {
        "payment_state": scalar(f"SELECT state FROM public.payment_state WHERE tenant_id='{tenant}' AND payment_intent_id='{checkout_id}'", admin_pw, "P0A-A1 payment state", steps),
        "order_status": scalar(f"SELECT status FROM public.customer_order WHERE id='{order_id}'", admin_pw, "P0A-A2 order status", steps),
        "refund_status": scalar(f"SELECT status FROM public.refund_request WHERE refund_id='{refund_id}'", admin_pw, "P0A-A3 refund status", steps),
        "ledger_status": scalar(f"SELECT ledger_status FROM public.refund_request WHERE refund_id='{refund_id}'", admin_pw, "P0A-A4 ledger status", steps),
        "entitlement_status": scalar(f"SELECT status FROM public.delivery_entitlement WHERE id='{entitlement_id}'", admin_pw, "P0A-A5 entitlement status", steps),
        "revoke_task_state": scalar(f"SELECT state FROM public.entitlement_revoke_task WHERE task_id='{task_id}'", admin_pw, "P0A-A6 revoke task state", steps),
        "refund_request_count": scalar(f"SELECT count(*) FROM public.refund_request WHERE tenant_id='{tenant}' AND order_item_id='{item_id}'", admin_pw, "P0A-A7 refund idempotency count", steps),
        "financial_refund_event_count": scalar(f"SELECT count(*) FROM public.financial_event WHERE event_id='{refund_event_id}' AND source_domain='REFUND'", admin_pw, "P0A-A8 financial event", steps),
        "financial_observation_count": scalar(f"SELECT count(*) FROM public.financial_observation WHERE source_event_id='{refund_event_id}'", admin_pw, "P0A-A9 financial observation", steps),
        "journal_count": scalar(f"SELECT count(*) FROM public.journal WHERE tenant_id='{tenant}'", admin_pw, "P0A-A10 no reversal journal", steps),
        "original_journal_id_null": scalar(f"SELECT original_journal_id IS NULL FROM public.refund_request WHERE refund_id='{refund_id}'", admin_pw, "P0A-A11 binding path journal null", steps),
        "binding_id": scalar(f"SELECT authoritative_binding_id FROM public.refund_request WHERE refund_id='{refund_id}'", admin_pw, "P0A-A12 binding id", steps),
    }
    expected = {
        "payment_state": "succeeded",
        "order_status": "paid",
        "refund_status": "SUCCEEDED",
        "ledger_status": "OBSERVED_ONLY",
        "entitlement_status": "revoked",
        "revoke_task_state": "DONE",
        "refund_request_count": "1",
        "financial_refund_event_count": "1",
        "financial_observation_count": "1",
        "journal_count": "1",
        "original_journal_id_null": "t",
        "binding_id": ids["bindingId"],
    }
    for key, value in expected.items():
        if assertions[key] != value:
            raise SystemExit(f"ASSERTION_FAILED_{key}: {assertions[key]} != {value}")

    order_service = ROOT / "apps/api/src/order/order.service.ts"
    evidence = {
        "task": "GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001",
        "workstream": "P0-A",
        "status": "PASS",
        "database": DB,
        "template_database": TEMPLATE_DB,
        "fresh_data_nonce": fixture["nonce"],
        "pay_sm": reducer,
        "ids": ids,
        "refund_id": refund_id,
        "binding_evidence_sha256": digests["bindingEvidenceSha256"],
        "assertions": assertions,
        "source_hash_order_service": hashlib.sha256(order_service.read_bytes()).hexdigest(),
        "steps": steps,
        "boundary": "MOCK_ONLY; no provider, no real funds, no reversal posting; PAY-SM/PAY-EI/Refund R2/Ledger v1 frozen semantics unchanged",
    }
    out = HERE / "P0_A_REFUND_E2E_PG16_EVIDENCE.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"P0A_E2E_PG16_PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
