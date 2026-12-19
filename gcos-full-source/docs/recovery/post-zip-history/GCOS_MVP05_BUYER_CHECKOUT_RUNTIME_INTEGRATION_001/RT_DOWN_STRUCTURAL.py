#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Structural Down verification on the allowlisted disposable DB.

This deliberately does not use the migration ledger: the current control
function rejects a DOWN attempt whenever the same migration_id has an UP row.
The Down files are executed directly against a freshly built empty clone and
the resulting absence of objects is asserted.
"""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from RT_MIGRATION_HARNESS import ROOT, connect  # noqa: E402

DB = "gcos_mvp05_rt_down_test"
STEPS = [
    # Reverse ledger order: 0021's bridge has an FK to the 0020 anchor, so the
    # bridge must be dropped before the anchor. 0022 precedes 0021 because it
    # restores the bridge quote_id NOT NULL state.
    ("0022_bridge_quote_optional", None, None),
    ("0021_order_fulfillment_bridge", "order_fulfillment_bridge", None),
    ("0020_guest_order_trust_anchor", "guest_order_trust_anchor",
     "public.gcos_guest_order_trust_anchor_create(CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26))"),
    ("0019_checkout_attempt", "checkout_attempt", None),
    ("0018_quote_line", "quote_line", None),
    ("0017_buyer_identity", "buyer_identity_link", None),
    ("0016_buyer_session", "buyer_session", None),
]

FAILURES: list[str] = []


def check(condition: bool, label: str, detail: str = "") -> None:
    if condition:
        print(f"PASS {label}")
    else:
        msg = f"FAIL {label}" + (f" detail={detail}" if detail else "")
        FAILURES.append(msg)
        print(msg)


def main() -> int:
    conn = connect(DB, True)
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT current_database(), current_user, inet_server_port(), current_setting('is_superuser')"
        )
        row = cur.fetchone()
        check(row[0] == DB and row[1] == "gcos_test_admin" and row[2] == 5432,
              "IDENTITY", f"db={row[0]} user={row[1]} port={row[2]}")

        cur.execute(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.prosecdef"
        )
        before = cur.fetchone()[0]
        check(before == 30, "DEFINER_BEFORE_DOWN", f"count={before}")

        for mid, table, func_sig in STEPS:
            if table is not None:
                cur.execute(f"SELECT count(*) FROM public.{table}")
                live_rows = cur.fetchone()[0]
                check(live_rows == 0, f"EMPTY_BEFORE_DOWN_{table}", f"rows={live_rows}")

            path = ROOT / "infrastructure/db" / f"{mid}.down.sql"
            cur.execute(path.read_text(encoding="utf-8"))
            print(f"PASS SQL_DOWN_{mid}")

            if mid == "0022_bridge_quote_optional":
                cur.execute(
                    """SELECT is_nullable FROM information_schema.columns
                      WHERE table_schema = 'public'
                        AND table_name = 'order_fulfillment_bridge'
                        AND column_name = 'quote_id'"""
                )
                nullable = cur.fetchone()
                check(nullable is not None and nullable[0] == 'NO',
                      'RESTORED_BRIDGE_QUOTE_NOT_NULL', f'nullable={nullable}')
            if table is not None:
                cur.execute("SELECT to_regclass(%s)", (f"public.{table}",))
                check(cur.fetchone()[0] is None, f"DROPPED_TABLE_{table}")
            if func_sig:
                cur.execute("SELECT to_regprocedure(%s)", (func_sig,))
                check(cur.fetchone()[0] is None, f"DROPPED_FUNCTION_{mid}")

        cur.execute("SELECT to_regclass('public.customer_order_id_no_tenant_uq')")
        check(cur.fetchone()[0] is None, "DROPPED_INDEX_customer_order_id_no_tenant_uq")

        cur.execute(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.prosecdef"
        )
        after = cur.fetchone()[0]
        check(after == 27, "DEFINER_AFTER_DOWN", f"count={after}")
        print(f"SUMMARY failures={len(FAILURES)} definer_before={before} definer_after={after}")
        return 0 if not FAILURES else 1
    except Exception as exc:  # noqa: BLE001 - sanitized output only
        sqlstate = getattr(exc, "pgcode", None) or "PYTHON_ERROR"
        message = str(exc).splitlines()[0][:300]
        print(f"FAIL DOWN_EXECUTION sqlstate={sqlstate} message={message}")
        return 1
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
