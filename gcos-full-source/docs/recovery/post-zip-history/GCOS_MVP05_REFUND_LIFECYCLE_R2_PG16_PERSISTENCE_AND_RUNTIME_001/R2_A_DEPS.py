#!/usr/bin/env python3
"""R2-A read-only dependency-detail precheck for 0025 SQL authoring."""
from __future__ import annotations
from pathlib import Path
import psycopg2

TARGET_DB = "gcos_refund_r2_pg16_rt_001"
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")

def password() -> str:
    v = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, val = line.split("=", 1); v[k] = val
    return v["POSTGRES_PASSWORD"]

def main() -> None:
    conn = psycopg2.connect(host="127.0.0.1", port=55432, dbname=TARGET_DB,
        user="gcos_test_admin", password=password(), sslmode="disable", connect_timeout=10)
    conn.autocommit = True
    cur = conn.cursor()

    cur.execute("SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='tenant' ORDER BY ordinal_position")
    print("tenant_cols", cur.fetchall())

    # Unique/PK constraints on FK targets
    cur.execute("""
      SELECT t.relname, c.conname, c.contype, pg_get_constraintdef(c.oid)
      FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
      WHERE n.nspname='public' AND t.relname IN ('tenant','customer_order','order_item','journal')
      ORDER BY t.relname, c.contype, c.conname
    """)
    for r in cur.fetchall():
        print("CONSTRAINT", r)

    # gcos_tenant_id definition
    cur.execute("SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='gcos_tenant_id'")
    print("gcos_tenant_id_def:\n", cur.fetchone()[0])

    # 0024 controlled function name list + security definer signature pattern
    cur.execute("""
      SELECT p.proname, p.prosecdef, pg_get_function_arguments(p.oid)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND (p.proname ILIKE '%reversal%' OR p.proname ILIKE '%financial%')
      ORDER BY p.proname
    """)
    for r in cur.fetchall():
        print("FN24", r)

    # order status distinct sample
    cur.execute("SELECT status, count(*) FROM public.customer_order GROUP BY status ORDER BY status")
    print("order_status", cur.fetchall())

    # current memberships of app roles
    cur.execute("""
      SELECT r.rolname, m.rolname, am.admin_option
      FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member JOIN pg_roles m ON m.oid=a.roleid
      WHERE r.rolname IN ('gcos_app','gcos_test_app') ORDER BY r.rolname, m.rolname
    """)
    for r in cur.fetchall():
        print("MEMBERSHIP", r)

    cur.close(); conn.close()

if __name__ == "__main__":
    main()
