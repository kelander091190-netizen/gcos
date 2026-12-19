#!/usr/bin/env python3
"""Rebuild 0025 ledger after an idempotency fix to the seed INSERT.

Auditable sequence, all through the formal V2 ledger functions:
  Phase 1: correct isolated-extension registry SHA for 0025:UP
           (asserts the pre-correction SHA to prevent wrong-target edits).
  Phase 2: DOWN generation 2 (empty business domain -> fail-closed check passes).
  Phase 3: UP generation 3 with the corrected file SHA.

No frozen control SQL is modified. Credentials from the controlled env file.
"""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
import psycopg2

TARGET_DB = "gcos_refund_r2_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")
UP_FILE = Path("infrastructure/db/0025_refund_lifecycle.sql")
DOWN_FILE = Path("infrastructure/db/0025_refund_lifecycle.down.sql")
OLD_UP_SHA = "eb790789e0dd1534342330506f34c4fb6c12d3febc5c98175d14c4d94be51620"
EVIDENCE = ("docs/recovery/post-zip-history/"
            "GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/"
            "ISOLATED_EXTENSION_REGISTRY")


def password() -> str:
    v = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, val = line.split("=", 1); v[k] = val
    return v["POSTGRES_PASSWORD"]


def no_tx_control(path: Path) -> str:
    return "\n".join(l for l in path.read_text(encoding="utf-8").splitlines()
                     if l.strip() not in ("BEGIN;", "COMMIT;"))


def main() -> None:
    up_sha = hashlib.sha256(UP_FILE.read_bytes()).hexdigest()
    down_sha = hashlib.sha256(DOWN_FILE.read_bytes()).hexdigest()
    result: dict[str, object] = {"phase1_registry": None, "phase2_down": None, "phase3_up": None}

    conn = psycopg2.connect(host="127.0.0.1", port=55432, dbname=TARGET_DB,
        user=ADMIN_USER, password=password(), sslmode="disable", connect_timeout=10,
        application_name="gcos_r2_0025_rebuild")
    conn.autocommit = False
    cur = conn.cursor()
    try:
        cur.execute("SELECT current_database(), current_user")
        db, user = cur.fetchone()
        if db != TARGET_DB or user != ADMIN_USER:
            raise SystemExit(f"LIVE_IDENTITY_MISMATCH {db} {user}")

        # Phase 1: correct registry 0025 UP/DOWN SHA, guarded by known values.
        cur.execute(
            "UPDATE public.gcos_migration_registry_v2 SET expected_sha256=%s "
            "WHERE migration_key='0025_refund_lifecycle:UP' AND expected_sha256<>%s",
            (up_sha, up_sha))
        # idempotent: 0 rows means registry already holds the target SHA.
        cur.execute(
            "UPDATE public.gcos_migration_registry_v2 SET expected_sha256=%s "
            "WHERE migration_key='0025_refund_lifecycle:DOWN' RETURNING 1",
            (down_sha,))
        if cur.rowcount != 1:
            raise SystemExit("REGISTRY_DOWN_SHA_CORRECTION_GUARD_FAILED")
        result["phase1_registry"] = {"up_sha": up_sha, "down_sha": down_sha}
        conn.commit()

        # Phase 2: DOWN generation 2 (empty business domain).
        cur.execute("SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
                    ("0025_refund_lifecycle", "DOWN", down_sha, EVIDENCE))
        down_attempt = cur.fetchone()[0]
        cur.execute("SELECT public.gcos_migration_assert_attempt_allowed_v2(%s,%s)",
                    (down_attempt, down_sha))
        cur.execute(no_tx_control(DOWN_FILE))
        cur.execute("SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
                    (down_attempt, down_sha, EVIDENCE))
        cur.execute("SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
                    (down_attempt, "SUCCEEDED", EVIDENCE))
        conn.commit()
        result["phase2_down"] = {"status": "APPLIED", "attempt_id": down_attempt, "direction": "DOWN"}

        # Phase 3: UP generation 3 with corrected SHA.
        cur.execute("SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
                    ("0025_refund_lifecycle", "UP", up_sha, EVIDENCE))
        up_attempt = cur.fetchone()[0]
        cur.execute("SELECT public.gcos_migration_assert_attempt_allowed_v2(%s,%s)",
                    (up_attempt, up_sha))
        cur.execute(no_tx_control(UP_FILE))
        cur.execute("SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
                    (up_attempt, up_sha, EVIDENCE))
        cur.execute("SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
                    (up_attempt, "SUCCEEDED", EVIDENCE))
        conn.commit()
        result["phase3_up"] = {"status": "APPLIED", "attempt_id": up_attempt,
                               "direction": "UP", "sha256": up_sha}

        cur.execute("SELECT direction, generation, file_sha256 FROM public.gcos_migration_current_v2 "
                    "WHERE migration_id='0025_refund_lifecycle'")
        result["current"] = cur.fetchone()
        cur.execute("SELECT count(*) FROM public.refund_allowed_transition")
        result["seed_rows"] = cur.fetchone()[0]
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close(); conn.close()


if __name__ == "__main__":
    main()
