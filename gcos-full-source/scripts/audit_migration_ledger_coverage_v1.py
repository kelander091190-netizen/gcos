#!/usr/bin/env python3
"""Migration ledger coverage auditor (READ-ONLY).

Purpose
-------
`infrastructure/db/postgres_migration_ledger_control_v2.sql` registers migration
IDs 0001..0026 only. Files 0027..0044 exist on disk and were applied to isolated
PG16 databases without a registry row. This tool MEASURES that gap; it never
writes to the ledger, never executes a migration and never touches a database.

Hard rules honoured here:
  * no DDL / DML: every query is SELECT-only against pg_catalog / information_schema;
  * no migration execution, no `--apply`, no implicit registration;
  * the frozen control SQL and all migration files are opened READ-ONLY;
  * nothing is inferred as "applied" unless the registry row says so. A file
    present on disk is reported as PRESENT_UNREGISTERED, never as APPLIED.

Exit codes
----------
  0  report produced, no unrecoverable problem
  2  report produced, but a governance finding exists (unregistered files)
  3  environment problem (psql / container unavailable, ledger table missing)

Usage
-----
  python scripts/audit_migration_ledger_coverage_v1.py \
      --container gcos-mvp05-s2-pg16-test \
      --database gcos_phase8_e2e_pg16_rt_001 \
      --out docs/second-unified-implementation/GCOS_LEDGER_COVERAGE_0027_0044.csv
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import os
import subprocess
import sys
from typing import Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_DIR = os.path.join(REPO_ROOT, "infrastructure", "db")


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def psql(container: str, database: str, sql: str) -> Tuple[int, str, str]:
    """Run a READ-ONLY query inside the isolated container."""
    cmd = [
        "docker",
        "exec",
        container,
        "psql",
        "-U",
        "gcos_test_admin",
        "-d",
        database,
        "-tAF",
        "\t",
        "-c",
        sql,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def load_files() -> List[Dict[str, object]]:
    rows: List[Dict[str, object]] = []
    for name in sorted(os.listdir(DB_DIR)):
        if not name.endswith(".sql"):
            continue
        if not name[:4].isdigit():
            continue
        if ".down." in name:
            continue
        migration_id = name[:-4]
        up_path = os.path.join(DB_DIR, name)
        down_name = f"{migration_id}.down.sql"
        down_path = os.path.join(DB_DIR, down_name)
        rows.append(
            {
                "migration_id": migration_id,
                "up_file": f"infrastructure/db/{name}",
                "up_sha256": sha256_of(up_path),
                "down_file": f"infrastructure/db/{down_name}" if os.path.exists(down_path) else "",
                "down_sha256": sha256_of(down_path) if os.path.exists(down_path) else "",
                "has_down": "YES" if os.path.exists(down_path) else "NO",
            }
        )
    return rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--container", required=True)
    ap.add_argument("--database", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    files = load_files()

    rc, out, err = psql(
        args.container,
        args.database,
        "SELECT count(*) FROM public.gcos_migration_registry_v2;",
    )
    if rc != 0 or not out.isdigit():
        print(f"ENV_ERROR: ledger not readable: {err or out}", file=sys.stderr)
        return 3

    rc, out, err = psql(
        args.container,
        args.database,
        "SELECT migration_id, direction, expected_sha256 FROM public.gcos_migration_registry_v2 "
        "WHERE direction='UP' ORDER BY migration_id;",
    )
    if rc != 0:
        print(f"ENV_ERROR: registry read failed: {err}", file=sys.stderr)
        return 3
    registered: Dict[str, str] = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 3:
            registered[parts[0]] = parts[2]

    rc, out, err = psql(
        args.container,
        args.database,
        "SELECT migration_id, direction FROM public.gcos_migration_current_v2 ORDER BY migration_id;",
    )
    current: Dict[str, str] = {}
    if rc == 0:
        for line in out.splitlines():
            parts = line.split("\t")
            if len(parts) >= 2:
                current[parts[0]] = parts[1]

    out_rows: List[Dict[str, str]] = []
    unregistered = 0
    hash_mismatch = 0
    for f in files:
        mid = str(f["migration_id"])
        reg = "YES" if mid in registered else "NO"
        if reg == "NO":
            unregistered += 1
            state, note = "PRESENT_UNREGISTERED", "no registry row; applied evidence not assertable"
        else:
            reg_sha = registered[mid]
            if reg_sha and reg_sha.lower() != str(f["up_sha256"]).lower():
                hash_mismatch += 1
                state, note = "REGISTERED_HASH_MISMATCH", "file changed after registration"
            else:
                state = "REGISTERED_CURRENT_" + current.get(mid, "UNKNOWN")
                note = "registry row present"
        out_rows.append(
            {
                "migration_id": mid,
                "up_file": str(f["up_file"]),
                "up_sha256": str(f["up_sha256"]),
                "has_down": str(f["has_down"]),
                "down_sha256": str(f["down_sha256"]),
                "registered_v2": reg,
                "current_v2_direction": current.get(mid, ""),
                "audit_state": state,
                "note": note,
            }
        )

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with io.open(args.out, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(out_rows[0].keys()))
        writer.writeheader()
        writer.writerows(out_rows)

    print(f"files={len(files)} registered={len(registered)} unregistered={unregistered} "
          f"hash_mismatch={hash_mismatch}")
    print(f"report={args.out}")
    return 2 if unregistered or hash_mismatch else 0


if __name__ == "__main__":
    sys.exit(main())
