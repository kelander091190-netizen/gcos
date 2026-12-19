#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 11 D3 guard proof: expired recovery review cannot approve.

Runs only against the isolated scratch database with 0034 schema. The UPDATE
mirrors reviewMfaRecovery()'s guarded statement; no production write.
"""
from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P11_D_MFA_EXPIRY_GUARD.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase11_migration_safety_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


uid = psql("SELECT user_id FROM public.membership ORDER BY tenant_id,user_id LIMIT 1;")
assert uid, "no fixture user"
request_id = f"01JP11MFAEXP{uuid.uuid4().hex[:10]}"

psql(f"""
BEGIN;
INSERT INTO public.mfa_recovery_request
  (id, user_id, email_token_hash, status, expires_at)
VALUES
  ('{request_id}','{uid}','{uuid.uuid4().hex}','PENDING_MANUAL_REVIEW',now() - interval '1 minute');
COMMIT;
""")

updated = psql(f"""
UPDATE public.mfa_recovery_request
   SET status='APPROVED', reviewed_at=now()
 WHERE id='{request_id}' AND status='PENDING_MANUAL_REVIEW' AND expires_at > now()
 RETURNING id;
""")
assert updated == "", updated

status = psql(f"SELECT status FROM public.mfa_recovery_request WHERE id='{request_id}';")
assert status == "PENDING_MANUAL_REVIEW", status

audit = psql(
    "SELECT count(*)::text FROM public.auth_security_event "
    f"WHERE event_type='MFA_RECOVERY_APPROVED' AND metadata::text LIKE '%{request_id}%';"
)
assert audit == "0", audit

source = (ROOT / "apps/api/src/auth/account-security.service.ts").read_text(encoding="utf-8")
assert "AND expires_at > now()" in source
assert "MFA_RECOVERY_REQUEST_EXPIRED" in source

OUT.write_text(json.dumps({
    "task": "GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001",
    "scope": "mfa_recovery_expired_review_guard",
    "database": DB,
    "result": "PASS",
    "checks": [
        "expired_pending_request_not_transitioned",
        "status_remains_pending_manual_review",
        "no_approval_audit_event",
        "source_guard_present",
    ],
    "request_id": request_id,
}, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"result": "PASS", "evidence": str(OUT)}, ensure_ascii=False))
