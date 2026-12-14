#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate the derived V2 ledger view from the successor registry."""

from __future__ import annotations

from pathlib import Path

from migration_ledger_successor import Registry, SUCCESSOR_SQL, ROOT

OUT = ROOT / "docs/MIGRATION_EXECUTION_LEDGER_V2.md"

registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
lines = [
    "# GCOS Migration Execution Ledger V2",
    "",
    "**Authority:** `SUCCESSOR_V2` under `DR-MLR-ROUNDTRIP-001` Option B  ",
    "**Control source:** `infrastructure/db/postgres_migration_ledger_control_v2.sql`  ",
    "**Nature:** derived read-only view of the authoritative registry seed; not database state",
    "",
    "| migration_id | direction | step_order | file_rel | expected_sha256 |",
    "|---|---|---:|---|---|",
]
for row in registry.rows:
    lines.append(
        f"| {row.migration_id} | {row.direction} | {row.step_order} | "
        f"`{row.file_rel}` | `{row.expected_sha256}` |"
    )
lines.extend(
    [
        "",
        "UP executes by ascending `step_order`; DOWN executes by ascending direction-local "
        "`step_order`, which is the exact reverse of UP. This view is not a database query "
        "and does not prove Phase B runtime state.",
        "",
    ]
)
OUT.write_text("\n".join(lines), encoding="utf-8")
print(f"OUTPUT={OUT}")
print(f"ROWS={len(registry.rows)}")
