#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 11 isolated PG16 run for provider account/webhook/outbox persistence.

Uses the gcos_app least-privilege role and real RLS context. NO real Provider,
NO production DB, NO external network call. The scratch DB is reset with 0036
DOWN/UP before the run; the source snapshot DB is never written.
"""
from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P11_A_POSTGRES_PROVIDER_STORE.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
TARGET_DB = "gcos_phase11_migration_safety_001"
ADMIN = "gcos_test_admin"
APP = "gcos_app"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
ADMIN_PW = env["POSTGRES_PASSWORD"]
APP_PW = env["APP_PASSWORD"]

steps: list[dict] = []


def psql(user: str, password: str, sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={password}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", user, "-d", TARGET_DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED[{user}] rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def apply(relative: str) -> None:
    path = ROOT / relative
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={ADMIN_PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", TARGET_DB, "-X", "-q"],
        input=path.read_text(encoding="utf-8"), text=True, capture_output=True, timeout=240,
    )
    if r.returncode != 0:
        raise SystemExit(f"APPLY_FAILED {relative} rc={r.returncode} err={r.stderr[-1200:]}")
    steps.append({"step": "apply", "file": relative, "result": "PASS"})


def app_tx(tenant: str, user: str, sql: str) -> str:
    return psql(APP, APP_PW, "\n".join([
        "BEGIN;",
        f"SET LOCAL app.tenant_id = '{tenant}';",
        f"SET LOCAL app.user_id = '{user}';",
        sql,
        "COMMIT;",
    ]))


# 0. Reset only the scratch DB.
apply("infrastructure/db/0036_phase11_provider_foundation.down.sql")
apply("infrastructure/db/0036_phase11_provider_foundation.sql")

pairs = psql(
    ADMIN, ADMIN_PW,
    "SELECT tenant_id||':'||user_id FROM public.membership ORDER BY tenant_id,user_id LIMIT 2;",
).splitlines()
assert len(pairs) == 2, pairs
tenant_a, user_a = pairs[0].split(":")
tenant_b, _ = pairs[1].split(":")

# 1. Provider-neutral account write as gcos_app under real tenant context.
app_tx(tenant_a, user_a, f"""
INSERT INTO public.provider_merchant_account
  (tenant_id, provider_id, provider_account_id, gcos_merchant_id, legal_entity_type,
   country_code, onboarding_status, provider_status_source)
VALUES
  ('{tenant_a}','airwallex','ca_p11_runtime_001','{user_a}','MAINLAND_CHINA_COMPANY','CN',
   'PENDING_PROVIDER_CONFIRMATION','PROVIDER_SUBMISSION_UNVERIFIED');
""")
steps.append({"step": "account_insert", "result": "PASS", "tenant": tenant_a})

resolved = psql(
    ADMIN, ADMIN_PW,
    "SELECT public.gcos_provider_account_tenant('airwallex','ca_p11_runtime_001')::text;",
)
assert resolved == tenant_a, (resolved, tenant_a)
steps.append({"step": "tenant_resolver", "result": "PASS", "tenant": resolved})

# 2. Webhook event + outbox insert in one transaction; dedupe on replay.
outbox_before = int(psql(ADMIN, ADMIN_PW, "SELECT count(*) FROM public.ops_outbox_entry;"))
PAYLOAD_SHA = "a1b2c3d4" * 8
REPLAY_SHA = "b" * 64
EVENT_ID = f"evt_p11_{uuid.uuid4().hex}"
OUTBOX_ID = f"01JP11OUTBOX{uuid.uuid4().hex[:14]}"
event_sql = f"""
INSERT INTO public.provider_webhook_event
  (id, tenant_id, provider_id, provider_account_id, provider_event_id,
   event_type, payload_sha256, signature_verified, sequence_hint)
VALUES
  ('01JP11WEBHOOK0000000000001','{tenant_a}','airwallex','ca_p11_runtime_001',
   '{EVENT_ID}','account.active','{PAYLOAD_SHA}',TRUE,'7');
INSERT INTO public.ops_outbox_entry
  (id, dedupe_key, scope, principal_id, type, title, body, source_id)
VALUES
  ('{OUTBOX_ID}','provider:airwallex:event:{EVENT_ID}','MERCHANT','{tenant_a}',
   'PROVIDER_WEBHOOK_EVENT','Provider event received','Provider state requires authoritative review',
   '01JP11WEBHOOK0000000000001');
"""
app_tx(tenant_a, user_a, event_sql)
outbox_after_first = int(psql(ADMIN, ADMIN_PW, "SELECT count(*) FROM public.ops_outbox_entry;"))
assert outbox_after_first == outbox_before + 1, (outbox_before, outbox_after_first)
steps.append({"step": "webhook_and_outbox_same_transaction", "result": "PASS",
              "before": outbox_before, "after": outbox_after_first})

# Replay with same provider_event_id: ON CONFLICT DO NOTHING, no second outbox.
replay_sql = f"""
INSERT INTO public.provider_webhook_event
  (id, tenant_id, provider_id, provider_account_id, provider_event_id,
   event_type, payload_sha256, signature_verified)
VALUES
  ('01JP11WEBHOOK0000000000002','{tenant_a}','airwallex','ca_p11_runtime_001',
   '{EVENT_ID}','account.active','{REPLAY_SHA}',TRUE)
ON CONFLICT (provider_id, provider_event_id) DO NOTHING;
"""
app_tx(tenant_a, user_a, replay_sql)
outbox_after_replay = int(psql(ADMIN, ADMIN_PW, "SELECT count(*) FROM public.ops_outbox_entry;"))
assert outbox_after_replay == outbox_after_first, (outbox_after_first, outbox_after_replay)
events = int(psql(ADMIN, ADMIN_PW, "SELECT count(*) FROM public.provider_webhook_event;"))
assert events == 1, events
steps.append({"step": "webhook_replay_dedupe", "result": "PASS", "events": events,
              "outbox": outbox_after_replay})

# 3. RLS cross-tenant read returns zero rows.
cross = app_tx(
    tenant_b, user_a,
    f"SELECT count(*)::text FROM public.provider_webhook_event WHERE provider_event_id='{EVENT_ID}';",
)
assert cross == "0", cross
steps.append({"step": "cross_tenant_rls_denied", "result": "PASS", "rows": cross})

# 4. Append-only trigger blocks mutation even for admin.
trigger_blocked = subprocess.run(
    ["docker", "exec", "-e", f"PGPASSWORD={ADMIN_PW}", CONTAINER, "psql",
     "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", TARGET_DB, "-X", "-q", "-tAc",
     f"UPDATE public.provider_webhook_event SET processing_status='PROCESSED' WHERE provider_event_id='{EVENT_ID}';"],
    text=True, capture_output=True, timeout=180,
)
assert trigger_blocked.returncode != 0 and "PHASE1_APPEND_ONLY_VIOLATION" in trigger_blocked.stderr
steps.append({"step": "append_only_trigger", "result": "PASS"})

OUT.write_text(json.dumps({
    "task": "GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001",
    "scope": "isolated_pg16_provider_account_webhook_outbox_rls",
    "target_db": TARGET_DB,
    "source_written": False,
    "provider_calls": 0,
    "steps": steps,
    "result": "PASS",
}, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))
