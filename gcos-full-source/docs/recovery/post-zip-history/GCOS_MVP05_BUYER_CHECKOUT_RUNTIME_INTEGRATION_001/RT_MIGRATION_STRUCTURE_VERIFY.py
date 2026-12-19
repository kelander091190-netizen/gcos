#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read-only structure/ledger verification for GCOS runtime integration.

No credentials or DSNs are printed. Only the allowlisted isolated database is
accepted. All catalog checks run inside a read-only transaction.
"""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from RT_MIGRATION_HARNESS import ROOT, NEW_UP, NEW_DOWN, connect, sha256  # noqa: E402

DB = "gcos_mvp05_rt_test"

EXPECTED_COLUMNS = {
    "buyer_session": {
        "id", "token_hash", "csrf_hash", "buyer_ref", "app_user_id", "email",
        "email_verified_at", "risk_state", "expires_at", "last_seen_at",
        "revoked_at", "created_at", "updated_at",
    },
    "buyer_claim_rate": {"scope", "scope_key", "bucket_start", "count", "id"},
    "buyer_audit_log": {
        "id", "actor_buyer_ref", "action_type", "target_type", "target_id",
        "result", "reason", "created_at",
    },
    "buyer_identity_link": {
        "id", "app_user_id", "buyer_ref", "verified_at", "verification_method", "created_at",
    },
    "claim_token": {
        "id", "token_hash", "code_hash", "buyer_ref", "order_no", "attempt_count",
        "expires_at", "code_expires_at", "used_at", "revoked_at", "created_at", "updated_at",
    },
    "quote_line": {
        "id", "tenant_id", "quote_id", "line_no", "cart_item_id", "product_id",
        "product_version_id", "quantity", "option_snapshot_hash", "unit_amount_minor",
        "line_amount_minor", "pricing_currency", "region_code", "created_at",
    },
    "checkout_attempt": {
        "id", "tenant_id", "buyer_ref", "idempotency_key", "fingerprint", "quote_id",
        "cart_id", "cart_version", "status", "order_id", "order_no", "result_digest",
        "error_code", "expires_at", "created_at", "updated_at",
    },
    "guest_order_trust_anchor": {
        "id", "order_id", "order_no", "tenant_id", "buyer_ref", "created_app_user_id",
        "email_digest", "email_verified", "source_channel", "quote_id",
        "checkout_attempt_id", "anchor_digest", "anchor_state", "revocation_reason",
        "created_at", "updated_at", "revoked_at",
    },
    "order_fulfillment_bridge": {
        "id", "tenant_id", "order_id", "order_no", "quote_id", "anchor_id",
        "checkout_attempt_id", "status", "created_at", "updated_at",
    },
}

# buyer_claim_rate has no surrogate id; correct the expected set explicitly.
EXPECTED_COLUMNS["buyer_claim_rate"] = {"scope", "scope_key", "bucket_start", "count"}

EXPECTED_CONSTRAINTS = {
    "buyer_session": {
        "buyer_session_token_hash_chk", "buyer_session_csrf_hash_chk",
        "buyer_session_ref_chk", "buyer_session_risk_chk",
    },
    "buyer_claim_rate": {"buyer_claim_rate_scope_chk", "buyer_claim_rate_count_chk"},
    "buyer_audit_log": {"buyer_audit_log_result_chk"},
    "buyer_identity_link": {
        "buyer_identity_link_ref_chk", "buyer_identity_link_method_chk",
    },
    "claim_token": {
        "claim_token_hash_chk", "claim_token_code_hash_chk", "claim_token_ref_chk",
        "claim_token_order_chk", "claim_token_attempt_chk", "claim_token_ttl_chk",
    },
    "quote_line": {
        "quote_line_id_tenant_uq", "quote_line_quote_line_no_uq",
        "quote_line_quote_cart_item_uq", "quote_line_quote_tenant_fk",
        "quote_line_product_tenant_fk", "quote_line_line_no_chk",
        "quote_line_qty_chk", "quote_line_amount_chk",
        "quote_line_amount_relation_chk", "quote_line_option_hash_chk",
        "quote_line_currency_chk", "quote_line_region_chk",
    },
    "checkout_attempt": {
        "checkout_attempt_id_tenant_uq", "checkout_attempt_scope_uq",
        "checkout_attempt_fingerprint_chk", "checkout_attempt_cart_version_chk",
        "checkout_attempt_order_pair_chk", "checkout_attempt_succeeded_chk",
        "checkout_attempt_quote_tenant_fk", "checkout_attempt_order_tenant_fk",
    },
    "guest_order_trust_anchor": {
        "guest_order_trust_anchor_ref_chk", "guest_order_trust_anchor_email_digest_chk",
        "guest_order_trust_anchor_digest_chk", "guest_order_trust_anchor_order_no_chk",
        "guest_order_trust_anchor_state_chk", "guest_order_trust_anchor_lifecycle_chk",
        "guest_order_trust_anchor_source_chk", "guest_order_trust_anchor_order_uq",
        "guest_order_trust_anchor_order_no_uq", "guest_order_trust_anchor_order_triple_fk",
        "guest_order_trust_anchor_tenant_fk", "guest_order_trust_anchor_app_user_fk",
    },
    "order_fulfillment_bridge": {
        "order_fulfillment_bridge_id_tenant_uq", "order_fulfillment_bridge_order_uq",
        "order_fulfillment_bridge_order_no_uq",
        "order_fulfillment_bridge_order_triple_fk",
        "order_fulfillment_bridge_quote_tenant_fk",
        "order_fulfillment_bridge_anchor_fk",
        "order_fulfillment_bridge_attempt_fk",
        "order_fulfillment_bridge_order_no_chk",
    },
}

EXPECTED_INDEXES = {
    "buyer_session_buyer_ref_idx", "buyer_session_app_user_idx",
    "buyer_identity_link_user_idx", "claim_token_order_idx", "claim_token_buyer_idx",
    "quote_line_quote_idx", "checkout_attempt_buyer_idx",
    "checkout_attempt_quote_success_uq", "customer_order_id_no_tenant_uq",
    "guest_order_trust_anchor_buyer_idx", "guest_order_trust_anchor_order_idx",
    "order_fulfillment_bridge_tenant_order_idx", "order_fulfillment_bridge_anchor_idx",
}

EXPECTED_RLS = {
    "buyer_session": (False, False),
    "buyer_claim_rate": (False, False),
    "buyer_audit_log": (False, False),
    "buyer_identity_link": (False, False),
    "claim_token": (False, False),
    "quote_line": (True, True),
    "checkout_attempt": (True, True),
    "guest_order_trust_anchor": (False, False),
    "order_fulfillment_bridge": (True, True),
}

TRUST_ANCHOR_SIGNATURES = [
    "public.gcos_guest_order_trust_anchor_create(CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26))",
    "public.gcos_guest_order_trust_anchor_lookup(TEXT,TEXT)",
    "public.gcos_guest_order_trust_anchor_revoke(TEXT,TEXT,TEXT)",
]

FAILURES: list[str] = []
CHECKS = 0


def check(condition: bool, label: str, detail: str = "") -> None:
    global CHECKS
    CHECKS += 1
    if condition:
        print(f"PASS {label}")
    else:
        msg = f"FAIL {label}" + (f" detail={detail}" if detail else "")
        FAILURES.append(msg)
        print(msg)


def main() -> int:
    conn = connect(DB, False)
    try:
        conn.set_session(readonly=True, autocommit=False)
        cur = conn.cursor()

        cur.execute(
            "SELECT current_database(), current_user, inet_server_port(), current_setting('is_superuser')"
        )
        row = cur.fetchone()
        identity_ok = row[0] == DB and row[1] == "gcos_test_admin" and row[2] == 5432
        check(identity_ok, "IDENTITY_READONLY", f"db={row[0]} user={row[1]} port={row[2]} superuser={row[3]}")

        # Ledger: applied SHA, registry SHA, latest attempt status.
        for mid, rel, _order in NEW_UP:
            expected = sha256(ROOT / rel)
            cur.execute(
                "SELECT file_sha256 FROM public.gcos_migration_applied WHERE migration_id=%s",
                (mid,),
            )
            applied = cur.fetchone()
            check(bool(applied) and applied[0] == expected, f"LEDGER_APPLIED_{mid}")
            cur.execute(
                "SELECT expected_sha256 FROM public.gcos_migration_sha_registry WHERE migration_key=%s",
                (f"{mid}:UP",),
            )
            registry = cur.fetchone()
            check(bool(registry) and registry[0] == expected, f"LEDGER_REGISTRY_UP_{mid}")
            cur.execute(
                "SELECT attempt_status FROM public.gcos_migration_attempt "
                "WHERE migration_id=%s AND direction='UP' ORDER BY attempt_id DESC LIMIT 1",
                (mid,),
            )
            attempt = cur.fetchone()
            check(bool(attempt) and attempt[0] == "SUCCEEDED", f"LEDGER_ATTEMPT_UP_{mid}")

        for mid, rel, _order in NEW_DOWN:
            expected = sha256(ROOT / rel)
            cur.execute(
                "SELECT expected_sha256 FROM public.gcos_migration_sha_registry WHERE migration_key=%s",
                (f"{mid}:DOWN",),
            )
            registry = cur.fetchone()
            check(bool(registry) and registry[0] == expected, f"LEDGER_REGISTRY_DOWN_{mid}")

        placeholders = ",".join(["%s"] * len(NEW_UP))
        cur.execute(
            "SELECT count(*) FROM public.gcos_migration_attempt "
            f"WHERE migration_id IN ({placeholders}) AND attempt_status='UNKNOWN'",
            tuple(mid for mid, _rel, _order in NEW_UP),
        )
        check(cur.fetchone()[0] == 0, "LEDGER_NO_UNKNOWN_NEW_ATTEMPTS")

        # Tables and columns.
        for table, columns in EXPECTED_COLUMNS.items():
            cur.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema='public' AND table_name=%s",
                (table,),
            )
            actual = {r[0] for r in cur.fetchall()}
            check(actual == columns, f"COLUMNS_{table}", f"missing={sorted(columns-actual)} extra={sorted(actual-columns)}")

            cur.execute(
                "SELECT conname FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid "
                "JOIN pg_namespace n ON n.oid=t.relnamespace "
                "WHERE n.nspname='public' AND t.relname=%s",
                (table,),
            )
            cons = {r[0] for r in cur.fetchall()}
            expected_cons = EXPECTED_CONSTRAINTS.get(table, set())
            check(expected_cons <= cons, f"CONSTRAINTS_{table}", f"missing={sorted(expected_cons-cons)}")

        cur.execute(
            "SELECT indexname FROM pg_indexes WHERE schemaname='public'"
        )
        indexes = {r[0] for r in cur.fetchall()}
        check(EXPECTED_INDEXES <= indexes, "INDEXES_ALL", f"missing={sorted(EXPECTED_INDEXES-indexes)}")

        cur.execute(
            "SELECT t.relname, t.relrowsecurity, t.relforcerowsecurity "
            "FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace "
            "WHERE n.nspname='public' AND t.relname = ANY(%s)",
            (list(EXPECTED_RLS),),
        )
        rls_rows = {r[0]: (r[1], r[2]) for r in cur.fetchall()}
        for table, expected in EXPECTED_RLS.items():
            check(rls_rows.get(table) == expected, f"RLS_{table}", f"actual={rls_rows.get(table)} expected={expected}")

        cur.execute(
            "SELECT tgname, t.relname, p.proname, p.prosecdef "
            "FROM pg_trigger tr "
            "JOIN pg_class t ON t.oid=tr.tgrelid "
            "JOIN pg_namespace n ON n.oid=t.relnamespace "
            "JOIN pg_proc p ON p.oid=tr.tgfoid "
            "WHERE n.nspname='public' AND tgname IN "
            "('quote_line_no_update_no_delete','guest_order_trust_anchor_immutable')"
        )
        triggers = {r[0]: (r[1], r[2], r[3]) for r in cur.fetchall()}
        check(
            triggers.get("quote_line_no_update_no_delete")
            == ("quote_line", "gcos_quote_line_immutable", False),
            "TRIGGER_QUOTE_LINE_INVOKER",
            f"actual={triggers.get('quote_line_no_update_no_delete')}",
        )
        check(
            triggers.get("guest_order_trust_anchor_immutable")
            == ("guest_order_trust_anchor", "gcos_guest_order_trust_anchor_immutable_guard", False),
            "TRIGGER_ANCHOR_INVOKER",
            f"actual={triggers.get('guest_order_trust_anchor_immutable')}",
        )

        for sig in TRUST_ANCHOR_SIGNATURES:
            cur.execute(
                "SELECT p.prosecdef, pg_get_userbyid(p.proowner), p.proconfig "
                "FROM pg_proc p WHERE p.oid = to_regprocedure(%s)",
                (sig,),
            )
            row = cur.fetchone()
            ok = bool(row) and row[0] is True and row[1] == "gcos_s1_owner" and row[2] == [
                "search_path=pg_catalog, public, pg_temp"
            ]
            check(ok, f"FUNCTION_DEFINER_{sig.split('(')[0].split('.')[-1]}", f"actual={row}")

        # Least-privilege table grants. Column-level UPDATE grants are checked
        # separately because has_table_privilege() does not report them.
        table_grants = {
            "quote_line": {"SELECT": True, "INSERT": True, "UPDATE": False, "DELETE": False},
            "checkout_attempt": {"SELECT": True, "INSERT": True, "UPDATE": True, "DELETE": False},
            "guest_order_trust_anchor": {
                "SELECT": False, "INSERT": False, "UPDATE": False, "DELETE": False,
            },
            "buyer_session": {"DELETE": False},
            "buyer_identity_link": {"DELETE": False},
            "claim_token": {"DELETE": False},
            "order_fulfillment_bridge": {
                "SELECT": True, "INSERT": True, "UPDATE": False, "DELETE": False,
            },
        }
        for table, privileges in table_grants.items():
            for privilege, expected in privileges.items():
                cur.execute(
                    "SELECT has_table_privilege('gcos_app', %s, %s)",
                    (f"public.{table}", privilege),
                )
                actual = bool(cur.fetchone()[0])
                check(actual is expected, f"GRANT_{table}_{privilege}", f"actual={actual} expected={expected}")

        cur.execute(
            "SELECT column_name FROM information_schema.column_privileges "
            "WHERE grantee='gcos_app' AND table_schema='public' AND table_name='buyer_session' "
            "AND privilege_type='UPDATE'"
        )
        updatable = {r[0] for r in cur.fetchall()}
        expected_updatable = {
            "last_seen_at", "revoked_at", "app_user_id", "email",
            "email_verified_at", "risk_state", "updated_at",
        }
        check(
            updatable == expected_updatable,
            "GRANT_buyer_session_COLUMN_UPDATE",
            f"missing={sorted(expected_updatable-updatable)} extra={sorted(updatable-expected_updatable)}",
        )
    except Exception as exc:  # noqa: BLE001 - sanitized, no credentials emitted
        sqlstate = getattr(exc, "pgcode", None) or "PYTHON_ERROR"
        message = str(exc).splitlines()[0][:300]
        print(f"FAIL VERIFY_EXECUTION sqlstate={sqlstate} message={message}")
        return 1
    finally:
        try:
            conn.rollback()
        finally:
            conn.close()

    print(f"SUMMARY checks={CHECKS} failures={len(FAILURES)}")
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
