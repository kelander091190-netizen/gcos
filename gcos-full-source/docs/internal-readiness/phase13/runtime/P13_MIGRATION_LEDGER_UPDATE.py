#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Register Phase 13 migrations in the mutable derived execution ledger."""
from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
LEDGER = ROOT / "docs/MIGRATION_EXECUTION_LEDGER.md"

MIGRATIONS = [
    ("0037_phase13_merchant_rbac_settlement", 22, 978),
    ("0038_phase13_reporting_governance", 23, 977),
    ("0039_phase13_w3_template_registry", 24, 976),
]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


text = LEDGER.read_text(encoding="utf-8")
added = []
for base, up_step, down_step in MIGRATIONS:
    for direction, suffix, step in (
        ("UP", ".sql", up_step),
        ("DOWN", ".down.sql", down_step),
    ):
        key = f"{base}:{direction}"
        if key in text:
            continue
        rel = f"infrastructure/db/{base}{suffix}" if direction == "UP" else f"infrastructure/db/{base}.down.sql"
        path = ROOT / rel
        if not path.exists():
            raise SystemExit(f"MISSING_MIGRATION_FILE {rel}")
        text += f"| `{key}` | `{rel}` | {step} | `{sha256(path)}` |\n"
        added.append(key)

if added:
    LEDGER.write_text(text, encoding="utf-8")

verify = subprocess.run(
    ["node", "scripts/verify-migration-ledger.mjs"],
    cwd=ROOT, text=True, capture_output=True,
)
(HERE / "P13_LEDGER.log").write_text(
    verify.stdout + verify.stderr + f"\nEXIT_CODE={verify.returncode}\n", encoding="utf-8",
)
print({
    "added": added,
    "verify_exit": verify.returncode,
    "verify_output": verify.stdout.strip(),
})
if verify.returncode != 0:
    raise SystemExit(verify.returncode)
