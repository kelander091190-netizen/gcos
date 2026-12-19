#!/usr/bin/env python3
"""R2-A read-only: memberships + quote/entitlement lookup surfaces."""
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
    cur.execute("""
      SELECT s.rolname AS member, r.rolname AS role
      FROM pg_auth_members a
      JOIN pg_roles s ON s.oid=a.member JOIN pg_roles r ON r.oid=a.roleid
      WHERE s.rolname IN ('gcos_app','gcos_test_app') ORDER BY 1,2
    """)
    print("MEMBERSHIPS", cur.fetchall())
    cur.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename ILIKE '%quote%' ORDER BY 1")
    print("QUOTE_TABLES", [r[0] for r in cur.fetchall()])
    cur.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename ILIKE '%entitle%' ORDER BY 1")
    print("ENT_TABLES", [r[0] for r in cur.fetchall()])
    cur.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' AND (tablename ILIKE '%event%' OR tablename ILIKE '%payment%') ORDER BY 1")
    print("EVENT_TABLES", [r[0] for r in cur.fetchall()])
    cur.close(); conn.close()
if __name__ == "__main__":
    main()
