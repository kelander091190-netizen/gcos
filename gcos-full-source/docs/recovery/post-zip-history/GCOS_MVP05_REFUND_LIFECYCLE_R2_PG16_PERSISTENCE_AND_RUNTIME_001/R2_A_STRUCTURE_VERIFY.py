#!/usr/bin/env python3
"""R2-A structural acceptance for 0025 UP: tables, RLS, funcs, roles, grants, seed."""
from __future__ import annotations
from pathlib import Path
import psycopg2
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")
def password() -> str:
    v = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, val = line.split("=", 1); v[k] = val
    return v["POSTGRES_PASSWORD"]
def main() -> None:
    conn = psycopg2.connect(host="127.0.0.1", port=55432, dbname="gcos_refund_r2_pg16_rt_001",
        user="gcos_test_admin", password=password(), sslmode="disable", connect_timeout=10)
    conn.autocommit = True
    cur = conn.cursor()
    fails = []
    def check(label, actual, expected):
        ok = actual == expected
        print(("PASS" if ok else "FAIL"), label, actual, "expected", expected)
        if not ok: fails.append(label)

    tables = ["refund_request","refund_status_transition","refund_evidence_identity",
              "entitlement_revoke_task","refund_audit_log","refund_allowed_transition"]
    cur.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename=ANY(%s) ORDER BY 1", (tables,))
    check("tables_count", len(cur.fetchall()), 6)
    cur.execute("SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE n.nspname='public' AND relname=ANY(%s) AND relrowsecurity AND relforcerowsecurity ORDER BY 1", (tables,))
    check("rls_enable_force_count", len(cur.fetchall()), 6)

    funcs = ["gcos_refund_platform_visible","gcos_refund_assert_tenant","gcos_refund_assert_ulid",
        "gcos_refund_immutable_guard","gcos_refund_occupancy","gcos_refund_load_order_context",
        "gcos_refund_insert_request","gcos_refund_transition","gcos_refund_update_metadata",
        "gcos_refund_record_evidence","gcos_refund_append_audit","gcos_refund_get",
        "gcos_refund_list_by_tenant","gcos_refund_list_by_buyer","gcos_refund_platform_get",
        "gcos_refund_platform_list","gcos_refund_ensure_revoke_task","gcos_refund_claim_revoke_task",
        "gcos_refund_finish_revoke_task"]
    cur.execute("SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
                "WHERE n.nspname='public' AND p.proname=ANY(%s) ORDER BY 1", (funcs,))
    check("functions_count", len(cur.fetchall()), len(funcs))
    cur.execute("SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
                "WHERE n.nspname='public' AND p.proname=ANY(%s) AND p.prosecdef AND "
                "p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp'] ORDER BY 1", (funcs,))
    definer_fixed = [f for f in funcs if f not in ("gcos_refund_immutable_guard","gcos_refund_assert_ulid")]
    check("definer_fixed_search_path_count", len(cur.fetchall()), len(definer_fixed))

    for role in ["gcos_refund_owner","gcos_refund_platform_reader","gcos_refund_platform_app"]:
        cur.execute("SELECT rolbypassrls, rolcanlogin, rolsuper FROM pg_roles WHERE rolname=%s", (role,))
        check("role_"+role, cur.fetchone(), (False, False, False))

    # app roles must not be members of platform reader
    cur.execute("SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid "
                "JOIN pg_roles s ON s.oid=m.member WHERE r.rolname='gcos_refund_platform_reader' "
                "AND s.rolname IN ('gcos_app','gcos_test_app')")
    check("app_not_platform_reader", cur.fetchone()[0], 0)

    # public has no direct DML on tables
    cur.execute("SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='PUBLIC' "
                "AND table_schema='public' AND table_name=ANY(%s)", (tables,))
    check("public_table_grants", cur.fetchone()[0], 0)

    # seed whitelist parity (14 rules)
    cur.execute("SELECT count(*) FROM public.refund_allowed_transition")
    check("allowed_transition_seed", cur.fetchone()[0], 14)

    # occupancy formula sanity on empty domain
    cur.execute("SELECT public.gcos_refund_occupancy(%s, %s)", ("00000000000000000000000000", "x"))
    check("occupancy_empty", cur.fetchone()[0], 0)

    cur.close(); conn.close()
    print("STRUCTURE_VERIFY", "PASS" if not fails else f"FAIL {fails}")
if __name__ == "__main__":
    main()
