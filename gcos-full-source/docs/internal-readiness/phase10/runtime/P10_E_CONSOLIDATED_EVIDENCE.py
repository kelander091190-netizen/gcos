#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 Workstream E: consolidate idempotency and outbox atomicity evidence."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P10_E_CONSOLIDATED_EVIDENCE.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]

SOURCES = {
    "A_ops_idempotency": HERE / "P10_A_OPS_IDEMPOTENCY.evidence.json",
    "A2_merchant_idempotency": HERE / "P10_A2_MERCHANT_IDEMPOTENCY.evidence.json",
    "B_mfa_security": HERE / "P10_B_MFA_SECURITY_AUDIT.evidence.json",
    "C_legal_hold": HERE / "P10_C_LEGAL_HOLD_SECURITY_AUDIT.evidence.json",
    "D_migration_lifecycle": HERE / "P10_D_MIGRATION_33_34_35_LIFECYCLE.evidence.json",
}


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1000:]}")
    return r.stdout.strip()


loaded = {name: load_json(path) for name, path in SOURCES.items()}
for name, payload in loaded.items():
    assert payload.get("result") == "PASS", (name, payload.get("result"))

a = loaded["A_ops_idempotency"]
assert len(a["tests"]) == 14, len(a["tests"])
assert all(t["result"] == "PASS" for t in a["tests"]), a["tests"]
assert a["sql_writes_used_for_business_records"] is False, a

raw_a = SOURCES["A_ops_idempotency"].read_text(encoding="utf-8")
outbox_ids = sorted(set(re.findall(r"\b01[A-Z0-9]{24}\b", raw_a)))
assert len(outbox_ids) == 4, outbox_ids
q = chr(39)
rows = psql(
    "SELECT id||chr(58)||status||chr(58)||attempts||chr(58)||coalesce(last_error,chr(45)) "
    "FROM public.ops_outbox_entry WHERE id IN (" + ",".join(q + i + q for i in outbox_ids) + ") ORDER BY id;")
outbox_states = [line.split(":") for line in rows.splitlines() if line]
assert len(outbox_states) == len(outbox_ids), (len(outbox_states), len(outbox_ids))
for row in outbox_states:
    assert row[1] == "SENT", row
    assert row[2] == "0", row
    assert row[3] == "-", row

store = (ROOT / "apps/api/src/ops/persistence/postgres-ops-store.ts").read_text(encoding="utf-8")
assert "ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key)" in store
assert "DO NOTHING" in store
assert store.count("const claim = await this.claimIdempotency({") == 2
assert "await client.query('COMMIT');" in store
assert "await this.postCommitFaultHook();" in store
assert store.index("await client.query('COMMIT');") < store.index("await this.postCommitFaultHook();")

summary = {
    "workstream": "E",
    "result": "PASS",
    "database": DB,
    "sources": {name: str(path.relative_to(ROOT).as_posix()) for name, path in SOURCES.items()},
    "source_results": {name: payload.get("result") for name, payload in loaded.items()},
    "ops_idempotency_tests": 14,
    "merchant_idempotency_checks": len(loaded["A2_merchant_idempotency"].get("checks", [])),
    "mfa_security_checks": len(loaded["B_mfa_security"].get("checks", [])),
    "legal_hold_checks": len(loaded["C_legal_hold"].get("checks", [])),
    "migration_steps": len(loaded["D_migration_lifecycle"].get("steps", [])),
    "outbox_atomicity": {
        "outbox_ids": outbox_ids,
        "states": rows,
        "result": "PASS",
        "claim_business_audit_outbox_one_transaction": True,
        "post_commit_hook_after_commit": True,
        "business_rows_written_by_sql": False,
    },
    "note": "All legal-hold, idempotency and recovery decisions were made through the real API; SQL was used only for isolated fixtures and read-only verification.",
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": "PASS", "outbox_events": len(outbox_ids),
                  "evidence": str(OUT)}, ensure_ascii=False))
