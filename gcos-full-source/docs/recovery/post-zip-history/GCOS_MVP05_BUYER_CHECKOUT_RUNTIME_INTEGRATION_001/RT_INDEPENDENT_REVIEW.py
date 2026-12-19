#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Independent read-only source/evidence review for RT-INTEGRATION-001."""

from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path(r"<AUTHORITY_WORKSPACE>")
API = ROOT / "apps/api/src"
DB = ROOT / "infrastructure/db"

FAILURES: list[str] = []
FINDINGS: list[str] = []


def check(ok: bool, label: str, detail: str = "") -> None:
    line = f"PASS {label}" if ok else f"FAIL {label}"
    if not ok:
        FAILURES.append(line)
        if detail:
            line += f" detail={detail}"
    print(line)


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def sha256(rel: str) -> str:
    return hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()


def main() -> int:
    service = read("apps/api/src/buyer/buyer-checkout.service.ts")
    guard = read("apps/api/src/order/checkout-attempt.ts")
    controller = read("apps/api/src/buyer/buyer.controller.ts")
    errors = read("apps/api/src/buyer/buyer.errors.ts")
    test = read("apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts")
    db_module = read("apps/api/src/db/database.module.ts")
    migration20 = read("infrastructure/db/0020_guest_order_trust_anchor.sql")
    def30 = read("infrastructure/db/postgres_security_acceptance_def30.sql")
    patch13 = read("infrastructure/db/0013_quote_access_write.patch.sql")
    fee13 = read("infrastructure/db/0013_quote_fee.sql")

    print("== D-4 AUTO-RESUME DISABLED ==")
    check("decideCheckoutAttempt(" in service and "{}, // D-4 AUTO-RESUME DISABLED" in service,
          "DECISION_NO_TIMEOUT_ARG")
    check("pendingTimeoutMs" not in service, "SERVICE_NO_PENDING_TIMEOUT_OPTION")
    check("config.pendingTimeoutMs" in guard and "CHECKOUT_PENDING_TIMEOUT_UNFROZEN" in guard,
          "PURE_DECISION_FAIL_CLOSED")
    check("CHECKOUT_PENDING_RECOVERY_REQUIRED" in service, "PENDING_RECOVERY_ERROR")
    check("REPLAY_ERROR" in service and "CHECKOUT_ATTEMPT_INVALID" in service,
          "FAILED_ATTEMPT_REJECTED")
    check("succeededByQuote" in service and "replayByQuote" in service,
          "QUOTE_REPLAY_BEFORE_NEW_ATTEMPT")
    check("isQuoteAttemptUniqueViolation" in service and "checkout_attempt_quote_success_uq" in service,
          "CONCURRENT_UNIQUE_CONFLICT_RECOVERY")
    check("new BuyerCheckoutService" not in service, "NO_MANUAL_PRODUCTION_CONSTRUCTION")

    print("== D-7 SINGLE TRANSACTION ==")
    tx_start = service.find("return await withTenant(this.pool")
    tx_end = service.find("\n    } catch (error) {", tx_start)
    tx = service[tx_start:tx_end] if tx_start >= 0 and tx_end > tx_start else ""
    check("gcos_quote_access_lookup" in service and "gcos_quote_access_lookup" not in tx,
          "ACCESS_LOOKUP_OUTSIDE_TX_BY_DESIGN")
    for token, label in [
        ("FROM buyer_session", "BUYER_EMAIL"),
        ("buildFingerprint", "FINGERPRINT_V2"),
        ("INSERT INTO checkout_attempt", "ATTEMPT_PENDING"),
        ("INSERT INTO quote_line", "QUOTE_LINE"),
        ("gcos_quote_order_finalize", "FROZEN_FINALIZE"),
        ("this.writeOrderItems(", "ORDER_ITEM_CALL"),
        ("INSERT INTO order_access", "ORDER_ACCESS"),
        ("anchors.createInTransaction", "TRUST_ANCHOR"),
        ("INSERT INTO order_fulfillment_bridge", "FULFILLMENT_BRIDGE"),
        ("status='succeeded'", "ATTEMPT_SUCCEEDED"),
    ]:
        check(token in tx, f"TX_{label}")
    check("INSERT INTO order_item" in service, "ORDER_ITEM_HELPER_WRITES")
    check("ROLLBACK" in db_module and "BEGIN" in db_module, "TX_BEGIN_ROLLBACK")

    print("== SOURCE REPAIR ==")
    check("store_id: string" not in service[service.find("interface QuoteRow"):service.find("interface CartRow")],
          "NO_PHANTOM_QUOTE_STORE")
    check("p.store_id" in service and "row.store_id !== cart.store_id" in service,
          "PRODUCT_STORE_VALIDATION")
    check("FROM quote WHERE id = $1 AND tenant_id = $2`" in service and "FROM quote WHERE id = $1 AND tenant_id = $2 FOR UPDATE" not in service,
          "NO_APP_SIDE_QUOTE_FOR_UPDATE")
    check("v_q.status" in patch13 and "FOR UPDATE" in patch13,
          "FROZEN_FINALIZE_LOCKS_QUOTE")
    check("feeLinesHash = ZERO_HASH" in service and "feePolicyVersion = 'NONE'" in service,
          "NO_FEE_POLICY_GRANT_WIDENING")
    check("accessToken: replay ? undefined : plaintextToken" in service,
          "NO_TOKEN_REISSUE_ON_REPLAY")
    debug_hits = sum(
        1 for p in API.rglob("*.ts") if "GCOS_RT_DEBUG" in p.read_text(encoding="utf-8")
    )
    check(debug_hits == 0, "NO_TEMP_DEBUG_LOGS", f"hits={debug_hits}")
    check("CART_VERSION_CONFLICT: 409" in errors, "CART_VERSION_HTTP_409")
    check("AllExceptionsFilter" in test, "PRODUCTION_ERROR_FILTER_IN_TEST")

    print("== FROZEN BOUNDARY ==")
    expected = {
        "0006_orders_delivery.sql": "365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627",
        "0013_quote_fee.sql": "a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb",
        "0013_quote_access_write.patch.sql": "08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4",
        "0014_cart.sql": "5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97",
        "0014a_cart_guard_fix.sql": "adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed",
        "0015_security_definer_owner_hardening.sql": "9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7",
        "postgres_security_acceptance.sql": "aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344",
    }
    for name, expected_sha in expected.items():
        check(sha256(f"infrastructure/db/{name}") == expected_sha, f"FROZEN_SHA_{name}")
    check("p_quote_id CHAR(26), p_tenant_id CHAR(26)," in patch13 and
          "p_token_hash CHAR(64), p_request_hash CHAR(64))" in patch13,
          "FINALIZE_10_ARG_SIGNATURE")
    check("p_intent NOT IN ('CONSUME','HISTORY_READ')" in fee13, "INTENT_WHITELIST")

    print("== MIGRATION 0020 / DEF-30 ==")
    check("ALTER TABLE public.guest_order_trust_anchor OWNER TO gcos_s1_owner" in migration20,
          "ANCHOR_OWNER_ALIGNED_WITH_DEFINER")
    check("REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create" in migration20,
          "ANCHOR_FUNCTION_PUBLIC_REVOKE")
    check("GRANT EXECUTE ON FUNCTION public.gcos_guest_order_trust_anchor_create" in migration20
          and "TO gcos_app" in migration20,
          "ANCHOR_FUNCTION_EXECUTE_ONLY")
    check("= 30" in def30 and "= 24" in def30, "DEF30_TARGET_30_24")

    print("== RUNTIME TEST COVERAGE ==")
    for token, label in [
        ("creates one anchored order and replays it without reissuing credentials", "FIRST_REPLAY"),
        ("rejects a changed cartVersion", "CART_VERSION"),
        ("fails closed for a pending attempt", "PENDING_FAIL_CLOSED"),
        ("serializes concurrent distinct keys", "CONCURRENCY"),
        ("accessTokenReturned", "NO_TOKEN_ASSERTION"),
    ]:
        check(token in test, f"TEST_{label}")
    check("console.log('RT_CHECKOUT_FIRST_BODY'" not in test, "NO_TEST_DIAGNOSTIC_BODY_LOG")

    print("== SENSITIVE VALUES ==")
    suspicious = []
    for p in API.rglob("*.ts"):
        if p.name.endswith(".test.ts"):
            continue  # isolated test fixtures and env-key parsing assertions
        text = p.read_text(encoding="utf-8", errors="ignore")
        if "POSTGRES_PASSWORD=" in text or "APP_PASSWORD=" in text:
            suspicious.append(str(p.relative_to(ROOT)))
    check(not suspicious, "NO_HARDCODED_PASSWORD_ASSIGNMENTS", f"hits={suspicious[:5]}")

    print(f"== FINDINGS ==")
    FINDINGS.extend([
        "Initial Quote Access lookup runs outside withTenant to derive tenant_id; authoritative CONSUME stays inside frozen finalize.",
        "Fee/tax policy hash components use explicit sentinels because gcos_app lacks least-privilege reads on those tables.",
        "Vitest results cache required a temporary cache-disabled config due to local EPERM; this is harness-only.",
    ])
    for idx, finding in enumerate(FINDINGS, 1):
        print(f"NB-{idx}: {finding}")

    print(f"SUMMARY failures={len(FAILURES)} findings={len(FINDINGS)}")
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    raise SystemExit(main())
