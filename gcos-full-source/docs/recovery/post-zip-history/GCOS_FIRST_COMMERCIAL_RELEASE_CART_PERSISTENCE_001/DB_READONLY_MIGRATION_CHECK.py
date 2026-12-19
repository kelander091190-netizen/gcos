from __future__ import annotations

import hashlib
import json
from pathlib import Path

import psycopg2

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
OUT = ROOT / "docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_CART_PERSISTENCE_001"
ENV = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")

TARGET_HOST = "127.0.0.1"
TARGET_PORT = 55432
TARGET_DB = "gcos_mvp05_s2_test"
ADMIN_USER = "gcos_test_admin"
APPLICATION_NAME = "gcos-cart-persistence-migration-check"

FILES = {
    "0014_cart": ROOT / "infrastructure/db/0014_cart.sql",
    "0014a_cart_guard_fix": ROOT / "infrastructure/db/0014a_cart_guard_fix.sql",
}


def read_env_value(key: str) -> str:
    for line in ENV.read_text(encoding="utf-8-sig").splitlines():
        if "=" not in line:
            continue
        name, value = line.split("=", 1)
        if name.strip() == key:
            return value
    raise RuntimeError("required env key absent: " + key)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().lower()


def main() -> None:
    password = read_env_value("POSTGRES_PASSWORD")
    conn = psycopg2.connect(
        host=TARGET_HOST,
        port=TARGET_PORT,
        dbname=TARGET_DB,
        user=ADMIN_USER,
        password=password,
        application_name=APPLICATION_NAME,
        connect_timeout=10,
        sslmode="prefer",
        options="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=5000",
    )
    result: dict[str, object] = {}
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT current_setting('transaction_read_only')::boolean, current_database(), "
                "current_user, version(), pg_is_in_recovery()"
            )
            ro, db, user, version, in_recovery = cur.fetchone()
            if not bool(ro) or db != TARGET_DB:
                raise RuntimeError("READONLY_OR_DB_ASSERTION_FAILED")
            result["identity"] = {
                "transaction_read_only": bool(ro),
                "current_database": db,
                "current_user": user,
                "server_version": version,
                "in_recovery": bool(in_recovery),
            }

            cur.execute(
                "SELECT to_regclass('public.cart')::text, "
                "to_regclass('public.cart_item')::text, "
                "to_regclass('public.gcos_migration_applied')::text, "
                "to_regclass('public.gcos_migration_sha_registry')::text, "
                "to_regclass('public.gcos_migration_attempt')::text"
            )
            r = cur.fetchone()
            objects = {
                "public.cart": r[0],
                "public.cart_item": r[1],
                "public.gcos_migration_applied": r[2],
                "public.gcos_migration_sha_registry": r[3],
                "public.gcos_migration_attempt": r[4],
            }
            result["objects"] = objects
            ledger_available = all(
                objects[name] is not None
                for name in (
                    "public.gcos_migration_applied",
                    "public.gcos_migration_sha_registry",
                    "public.gcos_migration_attempt",
                )
            )
            result["ledger_available"] = ledger_available

            if ledger_available:
                cur.execute(
                    "SELECT migration_id, direction, file_rel, file_sha256, applied_at, "
                    "transaction_result, recorded_by "
                    "FROM public.gcos_migration_applied "
                    "WHERE migration_id = ANY(%s) ORDER BY migration_id, direction",
                    (list(FILES),),
                )
                result["applied"] = [
                    {
                        "migration_id": row[0],
                        "direction": row[1],
                        "file_rel": row[2],
                        "file_sha256": row[3],
                        "applied_at": row[4].isoformat() if row[4] else None,
                        "transaction_result": row[5],
                        "recorded_by": row[6],
                    }
                    for row in cur.fetchall()
                ]

                cur.execute(
                    "SELECT migration_key, expected_sha256, step_order, enabled "
                    "FROM public.gcos_migration_sha_registry "
                    "WHERE migration_id = ANY(%s) ORDER BY migration_key",
                    (list(FILES),),
                )
                result["registry"] = [
                    {
                        "migration_key": row[0],
                        "expected_sha256": row[1],
                        "step_order": row[2],
                        "enabled": bool(row[3]),
                    }
                    for row in cur.fetchall()
                ]

                cur.execute(
                    "SELECT migration_id, direction, attempt_status, transaction_result, count(*) "
                    "FROM public.gcos_migration_attempt "
                    "WHERE migration_id = ANY(%s) "
                    "GROUP BY migration_id, direction, attempt_status, transaction_result "
                    "ORDER BY migration_id, direction, attempt_status",
                    (list(FILES),),
                )
                result["attempts"] = [
                    {
                        "migration_id": row[0],
                        "direction": row[1],
                        "attempt_status": row[2],
                        "transaction_result": row[3],
                        "count": int(row[4]),
                    }
                    for row in cur.fetchall()
                ]
            else:
                result["applied"] = []
                result["registry"] = []
                result["attempts"] = []
                result["ledger_note"] = (
                    "migration control tables absent; live migration history unavailable"
                )

            result["local_file_sha256"] = {key: sha256(path) for key, path in FILES.items()}

            if ledger_available:
                registered = {
                    row["migration_key"]: row["expected_sha256"] for row in result["registry"]
                }
                applied = {row["migration_id"]: row for row in result["applied"]}
                result["sha_match"] = {
                    key: {
                        "local": result["local_file_sha256"][key],
                        "registry_up": registered.get(key + ":UP"),
                        "applied": applied.get(key, {}).get("file_sha256"),
                        "match": (
                            registered.get(key + ":UP") == result["local_file_sha256"][key]
                            and applied.get(key, {}).get("file_sha256")
                            == result["local_file_sha256"][key]
                        ),
                    }
                    for key in FILES
                }
            else:
                result["sha_match"] = {
                    key: {
                        "local": result["local_file_sha256"][key],
                        "registry_up": None,
                        "applied": None,
                        "match": None,
                    }
                    for key in FILES
                }

            attempts = result["attempts"]
            result["stop_condition"] = {
                "database_identity_confirmed": True,
                "cart_tables_present": all(
                    objects[name] is not None for name in ("public.cart", "public.cart_item")
                ),
                "migration_ledger_available": ledger_available,
                "migration_already_applied_by_live_ledger": bool(result["applied"]),
                "any_unknown_attempt": (
                    any(row["attempt_status"] == "UNKNOWN" for row in attempts)
                    if ledger_available
                    else None
                ),
                "sha_consistent": (
                    all(value["match"] for value in result["sha_match"].values())
                    if ledger_available
                    else None
                ),
                "stop_required": not ledger_available or bool(result["applied"]),
            }
        conn.rollback()
    finally:
        conn.close()

    (OUT / "DB_READONLY_MIGRATION_CHECK.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("READONLY_ASSERTION=PASS")
    print("DATABASE_ASSERTION=PASS")
    print("CONNECTION_CLOSED=YES")
    print("OUTPUT=DB_READONLY_MIGRATION_CHECK.json")
    print("STOP=" + json.dumps(result["stop_condition"], ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
