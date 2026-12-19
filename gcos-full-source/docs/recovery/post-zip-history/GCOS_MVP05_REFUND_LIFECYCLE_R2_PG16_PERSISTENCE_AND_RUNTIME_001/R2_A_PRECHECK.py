#!/usr/bin/env python3
"""R2-A read-only precheck: identity, registry state, dependency tables/functions."""
from __future__ import annotations

import os
from pathlib import Path

import psycopg2

TARGET_DB = "gcos_refund_r2_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")


def password() -> str:
    values = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            values[k] = v
    return values["POSTGRES_PASSWORD"]


def main() -> None:
    conn = psycopg2.connect(
        host=HOST, port=PORT, dbname=TARGET_DB, user=ADMIN_USER,
        password=password(), sslmode="disable", connect_timeout=10,
        application_name="gcos_r2_a_precheck",
    )
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("SELECT current_database(), current_user, version()")
    db, user, ver = cur.fetchone()
    print("IDENTITY", db, user, ver.split(",")[0])

    cur.execute("SELECT count(*) FROM public.gcos_migration_registry_v2")
    print("REGISTRY_ROWS", cur.fetchone()[0])
    cur.execute(
        "SELECT migration_id, direction, step_order, enabled "
        "FROM public.gcos_migration_registry_v2 "
        "WHERE migration_id IN ('0023_payment_event_intake','0024_financial_ledger') "
        "ORDER BY migration_id, direction"
    )
    for row in cur.fetchall():
        print("REGISTRY", row)

    cur.execute("SELECT count(*) FROM pg_tables WHERE schemaname='public'")
    print("PUBLIC_TABLES", cur.fetchone()[0])

    # Dependency functions
    for fn in ("gcos_tenant_id", "gcos_migration_attempt_begin_v2"):
        cur.execute(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.proname=%s", (fn,))
        print("FUNCTION", fn, cur.fetchone()[0])

    # Dependency tables
    for tbl in ("tenant", "customer_order", "order_item", "delivery_entitlement",
                "journal", "financial_reversal_state"):
        cur.execute("SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename=%s", (tbl,))
        print("TABLE", tbl, cur.fetchone()[0])

    # Key columns of dependency tables
    for tbl in ("customer_order", "order_item", "delivery_entitlement", "journal", "financial_reversal_state"):
        cur.execute(
            "SELECT column_name, data_type FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s ORDER BY ordinal_position", (tbl,))
        cols = cur.fetchall()
        print("COLS", tbl, ", ".join(f"{c[0]}:{c[1]}" for c in cols))

    # Roles
    for role in ("gcos_app", "gcos_test_app", "gcos_refund_owner",
                 "gcos_refund_platform_reader", "gcos_refund_platform_app"):
        cur.execute("SELECT count(*) FROM pg_roles WHERE rolname=%s", (role,))
        print("ROLE", role, cur.fetchone()[0])

    cur.close()
    conn.close()


if __name__ == "__main__":
    main()
