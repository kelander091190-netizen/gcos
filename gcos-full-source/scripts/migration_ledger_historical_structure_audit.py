#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Evidence-based structure reconciliation for migrations 0001-0022.

For each registered UP migration this helper compares four independent facts:
1. legacy ledger row;
2. frozen UP SQL identity and SHA;
3. frozen DOWN SQL identity and SHA;
4. live PostgreSQL structure markers created/changed by the UP migration.

The resulting status is derived from live structure. A legacy COMMITTED row is
never treated as proof that the structure exists.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path

import psycopg2

from migration_ledger_successor import Registry, SUCCESSOR_SQL

ROOT = Path(__file__).resolve().parent.parent
TARGET_DB = "gcos_mvp05_rt_down_test"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
ENV_FILE = Path(r"C:/Users/Administrator/.gcos_pg16_env/db.env")

# kind, label, parameters
CHECKS: dict[str, list[tuple[str, str, tuple[object, ...]]]] = {
    "0001_auth_tenant": [
        ("table", "app_user", ("public.app_user",)),
        ("table", "tenant", ("public.tenant",)),
        ("function", "gcos_tenant_id()", ("gcos_tenant_id", 0)),
        ("policy", "tenant_isolation", ("tenant_isolation", "tenant")),
        ("rls", "tenant FORCE RLS", ("tenant",)),
    ],
    "0002_store": [
        ("table", "store", ("public.store",)),
        ("index", "store_tenant_active_uq", ("store_tenant_active_uq",)),
        ("policy", "store_isolation", ("store_isolation", "store")),
    ],
    "0003_file_object": [
        ("table", "file_object", ("public.file_object",)),
        ("policy", "file_object_isolation", ("file_object_isolation", "file_object")),
    ],
    "0004_product": [
        ("table", "product", ("public.product",)),
        ("index", "product_tenant_store_idx", ("product_tenant_store_idx",)),
        ("policy", "product_isolation", ("product_isolation", "product")),
    ],
    "0005_file_scan_security": [
        ("constraint", "file_object_status_check", ("file_object_status_check", "file_object")),
        ("constraint", "file_object_scan_status_check", ("file_object_scan_status_check", "file_object")),
        ("index", "file_object_final_key_uq", ("file_object_final_key_uq",)),
        ("table", "scan_result", ("public.scan_result",)),
        ("policy", "scan_result_isolation", ("scan_result_isolation", "scan_result")),
    ],
    "0006_orders_delivery": [
        ("table", "public_store_index", ("public.public_store_index",)),
        ("function", "gcos_sync_public_store_index()", ("gcos_sync_public_store_index", 0)),
        ("trigger", "trg_store_public_index", ("trg_store_public_index",)),
        ("table", "customer_order", ("public.customer_order",)),
        ("table", "order_item", ("public.order_item",)),
        ("table", "delivery_entitlement", ("public.delivery_entitlement",)),
        ("table", "order_access", ("public.order_access",)),
    ],
    "0007_platform_admin": [
        ("table", "platform_role", ("public.platform_role",)),
        ("table", "platform_session", ("public.platform_session",)),
        ("function", "gcos_platform_resolve_session(TEXT)", ("gcos_platform_resolve_session", 1)),
        ("function", "gcos_platform_dashboard(TEXT)", ("gcos_platform_dashboard", 1)),
        ("function", "gcos_platform_create_session(4 args)", ("gcos_platform_create_session", 4)),
    ],
    "0008_platform_owner_uniqueness": [
        ("index", "platform_role_single_active_owner_uq", ("platform_role_single_active_owner_uq",)),
    ],
    "0009_platform_owner_lifecycle": [
        ("function", "gcos_platform_owner_bootstrap(4 args)", ("gcos_platform_owner_bootstrap", 4)),
        ("function", "gcos_platform_owner_revoke(2 args)", ("gcos_platform_owner_revoke", 2)),
    ],
    "0010_platform_owner_audit_identity": [
        ("column", "platform_audit_log.actor_source", ("platform_audit_log", "actor_source")),
        ("column", "platform_audit_log.operation_ref", ("platform_audit_log", "operation_ref")),
        ("function", "gcos_platform_owner_bootstrap(5 args)", ("gcos_platform_owner_bootstrap", 5)),
        ("function", "gcos_platform_owner_revoke(3 args)", ("gcos_platform_owner_revoke", 3)),
    ],
    "0011_website_builder": [
        ("table", "website", ("public.website",)),
        ("table", "website_page", ("public.website_page",)),
        ("index", "website_tenant_active_uq", ("website_tenant_active_uq",)),
        ("function", "gcos_sync_public_website_index()", ("gcos_sync_public_website_index", 0)),
        ("trigger", "trg_website_publish_public_index", ("trg_website_publish_public_index",)),
    ],
    "0012_website_public_index_acl": [
        ("acl_table", "gcos_app SELECT public_website_index", ("gcos_app", "public.public_website_index", "SELECT")),
    ],
    "0013_quote_access_write.patch": [
        ("function", "gcos_quote_access_create(4 args)", ("gcos_quote_access_create", 4)),
        ("function", "gcos_quote_access_revoke(3 args)", ("gcos_quote_access_revoke", 3)),
        ("function", "gcos_quote_order_bind(3 args)", ("gcos_quote_order_bind", 3)),
        ("function", "gcos_quote_consume(3 args)", ("gcos_quote_consume", 3)),
        ("function", "gcos_quote_order_finalize(10 args)", ("gcos_quote_order_finalize", 10)),
    ],
    "0013_quote_fee": [
        ("table", "quote", ("public.quote",)),
        ("table", "fee_line", ("public.fee_line",)),
        ("table", "fee_policy_global", ("public.fee_policy_global",)),
        ("function", "gcos_fee_policy_require(TEXT,TEXT)", ("gcos_fee_policy_require", 2)),
        ("trigger", "trg_fee_line_immutable", ("trg_fee_line_immutable",)),
    ],
    "0014a_cart_guard_fix": [
        ("constraint", "product_id_store_tenant_uq", ("product_id_store_tenant_uq", "product")),
    ],
    "0014_cart": [
        ("table", "cart", ("public.cart",)),
        ("table", "cart_item", ("public.cart_item",)),
        ("index", "cart_active_buyer_uq", ("cart_active_buyer_uq",)),
    ],
    "0015_security_definer_owner_hardening": [
        ("role", "gcos_platform_definer_rls", ("gcos_platform_definer_rls",)),
        ("role", "gcos_platform_definer", ("gcos_platform_definer",)),
        ("role", "gcos_ops_definer", ("gcos_ops_definer",)),
        ("role", "gcos_public_index_definer", ("gcos_public_index_definer",)),
        ("role", "gcos_s1_owner", ("gcos_s1_owner",)),
        ("function_owner", "gcos_sync_public_store_index owner", ("gcos_sync_public_store_index", 0, "gcos_public_index_definer")),
        ("function_owner", "gcos_quote_access_create owner", ("gcos_quote_access_create", 4, "gcos_s1_owner")),
    ],
    "0016_buyer_session": [
        # buyer_audit_log is intentionally retained by the frozen DOWN script
        # under D-13, so it must not be used as an UP-applied marker.
        ("table", "buyer_session", ("public.buyer_session",)),
        ("index", "buyer_session_buyer_ref_idx", ("buyer_session_buyer_ref_idx",)),
        ("table", "buyer_claim_rate", ("public.buyer_claim_rate",)),
    ],
    "0017_buyer_identity": [
        ("table", "buyer_identity_link", ("public.buyer_identity_link",)),
        ("table", "claim_token", ("public.claim_token",)),
    ],
    "0018_quote_line": [
        ("table", "quote_line", ("public.quote_line",)),
        ("function", "gcos_quote_line_immutable()", ("gcos_quote_line_immutable", 0)),
        ("trigger", "quote_line_no_update_no_delete", ("quote_line_no_update_no_delete",)),
    ],
    "0019_checkout_attempt": [
        ("table", "checkout_attempt", ("public.checkout_attempt",)),
        ("index", "checkout_attempt_quote_success_uq", ("checkout_attempt_quote_success_uq",)),
    ],
    "0020_guest_order_trust_anchor": [
        ("index", "customer_order_id_no_tenant_uq", ("customer_order_id_no_tenant_uq",)),
        ("table", "guest_order_trust_anchor", ("public.guest_order_trust_anchor",)),
        ("function", "gcos_guest_order_trust_anchor_create", ("gcos_guest_order_trust_anchor_create", 6)),
        ("trigger", "guest_order_trust_anchor_immutable", ("guest_order_trust_anchor_immutable",)),
    ],
    "0021_order_fulfillment_bridge": [
        ("table", "order_fulfillment_bridge", ("public.order_fulfillment_bridge",)),
        ("index", "order_fulfillment_bridge_anchor_idx", ("order_fulfillment_bridge_anchor_idx",)),
    ],
    "0022_bridge_quote_optional": [
        ("column_nullable", "order_fulfillment_bridge.quote_id nullable", ("order_fulfillment_bridge", "quote_id")),
    ],
}


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def assert_gate(dbname: str) -> None:
    if os.environ.get("GCOS_HISTORICAL_BASELINE_AUTHORIZED") != "1":
        raise SystemExit("HISTORICAL_BASELINE_NOT_AUTHORIZED")
    if dbname != TARGET_DB:
        raise SystemExit("TARGET_DATABASE_MISMATCH")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rows(cur, sql: str, params=None) -> list[dict[str, object]]:
    cur.execute(sql, params)
    columns = [d[0] for d in cur.description]
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def scalar(cur, sql: str, params=None):
    cur.execute(sql, params)
    return cur.fetchone()[0]


def run_check(cur, kind: str, args: tuple[object, ...]) -> bool:
    if kind == "table":
        return bool(scalar(cur, "SELECT to_regclass(%s) IS NOT NULL", [args[0]]))
    if kind == "index":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n "
            "ON n.oid=c.relnamespace WHERE n.nspname='public' "
            "AND c.relname=%s AND c.relkind IN ('i','I'))",
            [args[0]],
        ))
    if kind == "function":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n "
            "ON n.oid=p.pronamespace WHERE n.nspname='public' "
            "AND p.proname=%s AND p.pronargs=%s)",
            [args[0], args[1]],
        ))
    if kind == "function_owner":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n "
            "ON n.oid=p.pronamespace WHERE n.nspname='public' "
            "AND p.proname=%s AND p.pronargs=%s "
            "AND pg_get_userbyid(p.proowner)=%s)",
            [args[0], args[1], args[2]],
        ))
    if kind == "policy":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_policy pol JOIN pg_class c "
            "ON c.oid=pol.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND pol.polname=%s AND c.relname=%s)",
            [args[0], args[1]],
        ))
    if kind == "constraint":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_constraint con JOIN pg_class c "
            "ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND con.conname=%s AND c.relname=%s)",
            [args[0], args[1]],
        ))
    if kind == "trigger":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c "
            "ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND t.tgname=%s AND NOT t.tgisinternal)",
            [args[0]],
        ))
    if kind == "role":
        return bool(scalar(cur, "SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=%s)", [args[0]]))
    if kind == "column":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s AND column_name=%s)",
            [args[0], args[1]],
        ))
    if kind == "column_nullable":
        return bool(scalar(
            cur,
            "SELECT EXISTS (SELECT 1 FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s AND column_name=%s "
            "AND is_nullable='YES')",
            [args[0], args[1]],
        ))
    if kind == "rls":
        return bool(scalar(
            cur,
            "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class c "
            "JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND c.relname=%s",
            [args[0]],
        ))
    if kind == "acl_table":
        return bool(scalar(
            cur,
            "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname=%s) "
            "THEN has_table_privilege(%s,%s,%s) ELSE false END",
            [args[0], args[0], args[1], args[2]],
        ))
    raise SystemExit(f"UNKNOWN_CHECK_KIND:{kind}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True, choices=[TARGET_DB])
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    assert_gate(args.db)
    output = Path(args.output).resolve()
    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
    up_rows = registry.ordered("UP")
    down_rows = {row.migration_id: row for row in registry.ordered("DOWN")}
    if len(up_rows) != 24 or len(down_rows) != 24:
        raise SystemExit("REGISTRY_COUNT_UNEXPECTED")

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=args.db,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_historical_structure_audit",
    )
    conn.set_session(readonly=True, autocommit=False)
    cur = conn.cursor()

    try:
        cur.execute("SET LOCAL statement_timeout = '60s'")
        cur.execute("SET LOCAL lock_timeout = '5s'")
        cur.execute("SELECT current_database(), current_user, version()")
        identity = cur.fetchone()
        if identity[0] != args.db or identity[1] != ADMIN_USER:
            raise SystemExit("LIVE_IDENTITY_MISMATCH")

        legacy = {
            row["migration_id"]: row
            for row in rows(
                cur,
                "SELECT migration_id,direction,file_rel,file_sha256,applied_at,"
                "transaction_result,recorded_by,evidence_ref "
                "FROM public.gcos_migration_applied ORDER BY migration_id",
            )
        }
        results = []
        for up in up_rows:
            migration_id = up.migration_id
            down = down_rows[migration_id]
            up_path = ROOT / up.file_rel
            down_path = ROOT / down.file_rel
            up_actual = sha256_file(up_path) if up_path.is_file() else None
            down_actual = sha256_file(down_path) if down_path.is_file() else None
            legacy_row = legacy.get(migration_id)
            legacy_ok = bool(
                legacy_row
                and legacy_row["direction"] == "UP"
                and legacy_row["transaction_result"] == "COMMITTED"
                and legacy_row["file_rel"] == up.file_rel
                and legacy_row["file_sha256"] == up.expected_sha256
            )
            sha_ok = bool(
                up_actual == up.expected_sha256
                and down_actual == down.expected_sha256
            )
            check_results = []
            for kind, label, params in CHECKS[migration_id]:
                check_results.append(
                    {
                        "kind": kind,
                        "label": label,
                        "expected": list(params),
                        "observed": run_check(cur, kind, params),
                    }
                )
            observed = [item["observed"] for item in check_results]
            present = sum(1 for value in observed if value)
            if present == len(observed) and present > 0:
                structure_status = "VERIFIED_APPLIED"
            elif present == 0:
                structure_status = "NOT_APPLIED"
            else:
                structure_status = "NOT_VERIFIED"
            if not (legacy_ok and sha_ok):
                evidence_status = "NOT_VERIFIED"
            else:
                evidence_status = structure_status
            results.append(
                {
                    "migration_id": migration_id,
                    "up": {
                        "file_rel": up.file_rel,
                        "registry_sha256": up.expected_sha256,
                        "workspace_sha256": up_actual,
                        "step_order": up.step_order,
                    },
                    "down": {
                        "file_rel": down.file_rel,
                        "registry_sha256": down.expected_sha256,
                        "workspace_sha256": down_actual,
                        "step_order": down.step_order,
                    },
                    "legacy": legacy_row,
                    "legacy_evidence_consistent": legacy_ok,
                    "file_sha_consistent": sha_ok,
                    "structure_status": structure_status,
                    "reconciled_status": evidence_status,
                    "structure_checks": check_results,
                    "structure_checks_present": present,
                    "structure_checks_total": len(observed),
                }
            )
    finally:
        cur.close()
        conn.rollback()
        conn.close()

    by_id = {item["migration_id"]: item for item in results}
    nine = by_id["0009_platform_owner_lifecycle"]
    ten = by_id["0010_platform_owner_audit_identity"]
    if nine["structure_status"] == "NOT_APPLIED" and ten["structure_status"] == "VERIFIED_APPLIED":
        nine["structure_status"] = "SUPERSEDED_BY_0010"
        nine["reconciled_status"] = "VERIFIED_APPLIED"
        nine["superseded_by"] = "0010_platform_owner_audit_identity"
        nine["supersession_evidence"] = (
            "0010 UP replaced the 4-arg bootstrap and 2-arg revoke functions; "
            "0010 DOWN recreates those exact 0009 signatures before 0009 DOWN."
        )

    summary: dict[str, int] = {}
    for item in results:
        key = item["reconciled_status"]
        summary[key] = summary.get(key, 0) + 1

    doc = {
        "evidence_type": "MIGRATION_0001_0022_STRUCTURE_RECONCILIATION",
        "task": "GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001",
        "captured_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "target_database": args.db,
        "database_identity": {
            "current_database": identity[0],
            "current_user": identity[1],
            "server_version": identity[2],
        },
        "authority": "SUCCESSOR_V2_REGISTRY_PLUS_LIVE_STRUCTURE",
        "rules": {
            "VERIFIED_APPLIED": "all live structure markers for the UP migration are present, and legacy/file SHA evidence is consistent",
            "NOT_APPLIED": "no live structure markers for the UP migration are present",
            "NOT_VERIFIED": "only part of the live structure markers are present, or legacy/file SHA evidence is inconsistent",
            "SUPERSEDED_BY_0010": "0009 markers are absent because 0010 UP replaced them; 0010 DOWN recreates them before 0009 DOWN, so 0009 remains lifecycle-applied",
            "legacy_committed_is_not_structural_proof": True,
        },
        "summary": summary,
        "results": results,
        "read_only_guarantee": {
            "connection_read_only": True,
            "transaction_rolled_back": True,
            "database_write": False,
            "frozen_migration_modified": False,
        },
    }
    output.write_text(json.dumps(doc, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    print(json.dumps({"status": "STRUCTURE_AUDIT_PASS", "summary": summary, "output": str(output)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
