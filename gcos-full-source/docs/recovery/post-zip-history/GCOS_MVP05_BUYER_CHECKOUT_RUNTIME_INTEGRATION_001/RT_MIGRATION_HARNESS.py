#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GCOS runtime-integration migration harness.

Only targets explicitly allowlisted local isolated databases.
Never prints credentials or DSNs.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import os
import re
import sys
from pathlib import Path

import psycopg2

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")
CONTROL = ROOT / "infrastructure/db/postgres_migration_ledger_control.sql"
ALLOWED_DBS = {"gcos_mvp05_s2_test", "gcos_mvp05_rt_test", "gcos_mvp05_rt_down_test"}
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432

PREREQ_UP = [
    ("0001_auth_tenant", "infrastructure/db/0001_auth_tenant.sql"),
    ("0002_store", "infrastructure/db/0002_store.sql"),
    ("0003_file_object", "infrastructure/db/0003_file_object.sql"),
    ("0004_product", "infrastructure/db/0004_product.sql"),
    ("0005_file_scan_security", "infrastructure/db/0005_file_scan_security.sql"),
    ("0006_orders_delivery", "infrastructure/db/0006_orders_delivery.sql"),
    ("0007_platform_admin", "infrastructure/db/0007_platform_admin.sql"),
    ("0008_platform_owner_uniqueness", "infrastructure/db/0008_platform_owner_uniqueness.sql"),
    ("0009_platform_owner_lifecycle", "infrastructure/db/0009_platform_owner_lifecycle.sql"),
    ("0010_platform_owner_audit_identity", "infrastructure/db/0010_platform_owner_audit_identity.sql"),
    ("0011_website_builder", "infrastructure/db/0011_website_builder.sql"),
    ("0012_website_public_index_acl", "infrastructure/db/0012_website_public_index_acl.sql"),
    ("0013_quote_fee", "infrastructure/db/0013_quote_fee.sql"),
    ("0013_quote_access_write.patch", "infrastructure/db/0013_quote_access_write.patch.sql"),
    ("0014a_cart_guard_fix", "infrastructure/db/0014a_cart_guard_fix.sql"),
    ("0014_cart", "infrastructure/db/0014_cart.sql"),
    ("0015_security_definer_owner_hardening", "infrastructure/db/0015_security_definer_owner_hardening.sql"),
]

NEW_UP = [
    ("0016_buyer_session", "infrastructure/db/0016_buyer_session.sql", 18),
    ("0017_buyer_identity", "infrastructure/db/0017_buyer_identity.sql", 19),
    ("0018_quote_line", "infrastructure/db/0018_quote_line.sql", 20),
    ("0019_checkout_attempt", "infrastructure/db/0019_checkout_attempt.sql", 21),
    ("0020_guest_order_trust_anchor", "infrastructure/db/0020_guest_order_trust_anchor.sql", 22),
    ("0021_order_fulfillment_bridge", "infrastructure/db/0021_order_fulfillment_bridge.sql", 23),
    ("0022_bridge_quote_optional", "infrastructure/db/0022_bridge_quote_optional.sql", 24),
]

NEW_DOWN = [
    ("0022_bridge_quote_optional", "infrastructure/db/0022_bridge_quote_optional.down.sql", 976),
    ("0021_order_fulfillment_bridge", "infrastructure/db/0021_order_fulfillment_bridge.down.sql", 977),
    ("0020_guest_order_trust_anchor", "infrastructure/db/0020_guest_order_trust_anchor.down.sql", 982),
    ("0019_checkout_attempt", "infrastructure/db/0019_checkout_attempt.down.sql", 981),
    ("0018_quote_line", "infrastructure/db/0018_quote_line.down.sql", 980),
    ("0017_buyer_identity", "infrastructure/db/0017_buyer_identity.down.sql", 979),
    ("0016_buyer_session", "infrastructure/db/0016_buyer_session.down.sql", 978),
]


def env_password() -> str:
    values = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def connect(dbname: str, autocommit: bool):
    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=dbname,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_rt_migration_harness",
    )
    conn.autocommit = autocommit
    return conn


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def strip_txn(sql: str) -> str:
    lines = sql.splitlines()
    out = []
    for line in lines:
        if line.strip() in {"BEGIN;", "COMMIT;"} and line == line.strip():
            continue
        out.append(line)
    return "\n".join(out) + "\n"


LOG_LINES: list[str] = []


def log(_log_path: Path, message: str) -> None:
    stamp = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    line = f"{stamp} {message}"
    LOG_LINES.append(line)
    print(line)


def assert_identity(dbname: str, log_path: Path) -> None:
    if dbname not in ALLOWED_DBS:
        raise RuntimeError("DB_NOT_ALLOWED")
    conn = connect(dbname, False)
    try:
        conn.set_session(readonly=True, autocommit=False)
        cur = conn.cursor()
        cur.execute(
            "SELECT current_database(), current_user, inet_server_port(), "
            "current_setting('is_superuser')"
        )
        row = cur.fetchone()
        log(log_path, f"IDENTITY db={row[0]} user={row[1]} server_port={row[2]} superuser={row[3]}")
        if row[0] != dbname or row[1] != ADMIN_USER or row[2] != 5432:
            raise RuntimeError("DB_IDENTITY_MISMATCH")
        cur.close()
        conn.rollback()
    finally:
        conn.close()


def ensure_control(dbname: str, log_path: Path) -> None:
    conn = connect(dbname, True)
    try:
        cur = conn.cursor()
        cur.execute("SELECT to_regclass('public.gcos_migration_sha_registry')")
        exists = cur.fetchone()[0] is not None
        if not exists:
            sql = CONTROL.read_text(encoding="utf-8")
            cur.execute(sql)
            log(log_path, "CONTROL_INSTALLED")
        else:
            log(log_path, "CONTROL_ALREADY_PRESENT")
        cur.close()
    finally:
        conn.close()


def register_new(dbname: str, log_path: Path) -> None:
    rows = []
    for mid, rel, up_order in NEW_UP:
        rows.append((f"{mid}:UP", mid, "UP", rel, sha256(ROOT / rel), up_order))
    for mid, rel, down_order in NEW_DOWN:
        rows.append((f"{mid}:DOWN", mid, "DOWN", rel, sha256(ROOT / rel), down_order))
    conn = connect(dbname, False)
    try:
        cur = conn.cursor()
        for key, mid, direction, rel, digest, order in rows:
            cur.execute(
                """
                INSERT INTO public.gcos_migration_sha_registry
                  (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
                VALUES (%s,%s,%s,%s,%s,%s,TRUE)
                ON CONFLICT (migration_key) DO NOTHING
                """,
                (key, mid, direction, rel, digest, order),
            )
            cur.execute(
                "SELECT expected_sha256 FROM public.gcos_migration_sha_registry WHERE migration_key=%s",
                (key,),
            )
            stored = cur.fetchone()
            if not stored or stored[0] != digest:
                raise RuntimeError(f"REGISTRY_SHA_CONFLICT {key}")
        conn.commit()
        log(log_path, f"REGISTERED_NEW_ROWS {len(rows)}")
        cur.close()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def already_applied(dbname: str, mid: str) -> bool:
    conn = connect(dbname, True)
    try:
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM public.gcos_migration_applied WHERE migration_id=%s", (mid,))
        found = cur.fetchone() is not None
        cur.close()
        return found
    finally:
        conn.close()


def apply_one(dbname: str, mid: str, rel: str, direction: str, log_path: Path) -> None:
    path = ROOT / rel
    digest = sha256(path)
    evidence = f"RT-INTEGRATION-001:{mid}:{direction}"

    conn = connect(dbname, True)
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT public.gcos_migration_attempt_begin(%s,%s,%s,%s)",
            (mid, direction, digest, evidence),
        )
        attempt_id = cur.fetchone()[0]
        cur.close()
        log(log_path, f"ATTEMPT_BEGIN {mid}:{direction} attempt={attempt_id}")
    finally:
        conn.close()

    conn = connect(dbname, False)
    try:
        cur = conn.cursor()
        cur.execute("SELECT public.gcos_migration_assert_allowed(%s,%s,%s)", (mid, direction, digest))
        sql = strip_txn(path.read_text(encoding="utf-8"))
        cur.execute(sql)
        cur.execute(
            "SELECT public.gcos_migration_mark_applied(%s,%s,%s,%s)",
            (mid, direction, digest, evidence),
        )
        conn.commit()
        cur.close()
        log(log_path, f"APPLIED {mid}:{direction}")
    except Exception as exc:
        conn.rollback()
        sqlstate = getattr(exc, "pgcode", None) or "PYTHON_ERROR"
        message = str(exc).splitlines()[0][:300]
        conn2 = connect(dbname, True)
        try:
            cur2 = conn2.cursor()
            cur2.execute(
                "SELECT public.gcos_migration_attempt_finish(%s,%s,%s,%s,%s)",
                (attempt_id, "FAILED", sqlstate, message, evidence),
            )
            cur2.close()
        finally:
            conn2.close()
        log(log_path, f"ATTEMPT_FAILED {mid}:{direction} sqlstate={sqlstate}")
        raise
    finally:
        conn.close()

    conn = connect(dbname, True)
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT public.gcos_migration_attempt_finish(%s,%s,NULL,NULL,%s)",
            (attempt_id, "SUCCEEDED", evidence),
        )
        cur.close()
        log(log_path, f"ATTEMPT_SUCCEEDED {mid}:{direction}")
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True, choices=sorted(ALLOWED_DBS))
    parser.add_argument("--action", required=True, choices=["up", "down-new"])
    parser.add_argument("--log", required=True)
    args = parser.parse_args()

    log_path = Path(args.log)
    if not log_path.is_absolute():
        log_path = ROOT / "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001" / log_path
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log(log_path, f"START db={args.db} action={args.action}")
    assert_identity(args.db, log_path)
    ensure_control(args.db, log_path)
    register_new(args.db, log_path)

    if args.action == "up":
        for mid, rel in PREREQ_UP:
            if already_applied(args.db, mid):
                log(log_path, f"SKIP_ALREADY_APPLIED {mid}")
                continue
            apply_one(args.db, mid, rel, "UP", log_path)
        for mid, rel, _order in NEW_UP:
            if already_applied(args.db, mid):
                log(log_path, f"SKIP_ALREADY_APPLIED {mid}")
                continue
            apply_one(args.db, mid, rel, "UP", log_path)
    else:
        for mid, rel, _order in NEW_DOWN:
            apply_one(args.db, mid, rel, "DOWN", log_path)

    log(log_path, f"COMPLETE db={args.db} action={args.action}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
