from __future__ import annotations

import psycopg2
from pathlib import Path

ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")
values = {}
for raw in ENV_FILE.read_text(encoding="utf-8-sig").splitlines():
    line = raw.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()

conn = psycopg2.connect(
    host="127.0.0.1",
    port=55432,
    dbname="gcos_mvp05_s2_test",
    user="gcos_test_admin",
    password=values["POSTGRES_PASSWORD"],
    application_name="gcos-pg-readonly-verify",
    connect_timeout=10,
    sslmode="prefer",
    options="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=5000",
)
try:
    with conn.cursor() as cur:
        cur.execute("SELECT current_setting('transaction_read_only')::boolean, current_database()")
        ro, db = cur.fetchone()
        print(f"READONLY={bool(ro)} DATABASE={db}")
        cur.execute("SELECT * FROM pg_hba_file_rules LIMIT 0")
        print("COLUMNS=" + repr([d[0] for d in cur.description]))
finally:
    conn.rollback()
    conn.close()
    print("CONNECTION_CLOSED=YES")
