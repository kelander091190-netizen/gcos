#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 8 Workstream B: real API activation of account lifecycle PG mode.

Merchant accounts, TOTP enrollment, lifecycle transitions and legal hold are
all exercised through a running API process. PostgreSQL is read-only evidence.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import http.cookiejar
import json
import os
import struct
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P8_B_LIFECYCLE_RUNTIME.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
BASE = os.environ.get("P8_API_BASE", "http://127.0.0.1:3101")
PREFIX = "/api/v1"
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"

steps: list[dict] = []


def load_pw() -> str:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out["POSTGRES_PASSWORD"]


def opener_for(jar: http.cookiejar.CookieJar):
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(opener, method: str, path: str, body: dict | None = None, *, expect: int | None = None) -> dict:
    url = BASE + PREFIX + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Accept": "application/json",
        "Origin": BASE,
        "Referer": BASE + "/",
        "X-Request-ID": f"p8-b-{int(time.time() * 1000)}",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    started = time.time()
    try:
        with opener.open(request, timeout=30) as response:
            status = response.status
            raw = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        status = e.code
        raw = e.read().decode("utf-8", "replace")
    try:
        payload = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        payload = {"raw": raw[:2000]}
    steps.append({
        "method": method, "path": path, "status": status,
        "duration_ms": round((time.time() - started) * 1000, 2),
        "response": payload,
    })
    if expect is not None and status != expect:
        raise SystemExit(f"UNEXPECTED_STATUS[{method} {path}] got={status} want={expect} body={str(payload)[:1200]}")
    return payload or {}


def data_of(payload: dict) -> dict:
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload


def totp(secret: str, at: float | None = None) -> str:
    secret = secret.strip().upper()
    pad = "=" * ((8 - len(secret) % 8) % 8)
    key = base64.b32decode(secret + pad, casefold=True)
    counter = int((time.time() if at is None else at) // 30)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    off = mac[-1] & 0x0F
    code = struct.unpack(">I", mac[off:off + 4])[0] & 0x7FFFFFFF
    return f"{code % 1_000_000:06d}"


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={load_pw()}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN_USER, "-d", DB,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def enroll_mfa(opener, label: str, base_path: str = "/auth") -> tuple[str, str]:
    challenge = data_of(call(opener, "POST", f"{base_path}/mfa/enroll", expect=201))
    secret = challenge["secret"]
    confirmed = data_of(call(opener, "POST", f"{base_path}/mfa/confirm", {"code": totp(secret)}, expect=201))
    codes = confirmed["recoveryCodes"]
    assert codes, f"{label}: no recovery codes"
    return secret, codes[0]


def main() -> None:
    stamp = str(int(time.time()))
    merchant_opener = opener_for(http.cookiejar.CookieJar())

    # 1. Merchant A: full lifecycle through real API with real MFA step-up.
    reg_a = data_of(call(merchant_opener, "POST", "/auth/register", {
        "email": f"p8-life-a-{stamp}@example.invalid",
        "password": "Phase8-Lifecycle-A-2026",
        "merchantName": "Phase8 Lifecycle A",
    }, expect=201))
    tenant_a, user_a = reg_a["tenant_id"], reg_a["user_id"]
    secret_a, recovery_a = enroll_mfa(merchant_opener, "merchant-a")

    current = data_of(call(merchant_opener, "GET", "/merchant/account-lifecycle/current", expect=200))
    assert current["state"] == "ACTIVE" and current["permanentDeleteAllowed"] is False
    call(merchant_opener, "POST", "/merchant/account-lifecycle/export-request",
         {"reason": "Phase 8 export request"}, expect=201)
    call(merchant_opener, "POST", "/merchant/account-lifecycle/closure-request",
         {"reason": "Phase 8 closure request", "mfaCode": totp(secret_a)}, expect=201)
    call(merchant_opener, "POST", "/merchant/account-lifecycle/verify", expect=201)
    call(merchant_opener, "POST", "/merchant/account-lifecycle/grace", expect=201)
    closed = data_of(call(merchant_opener, "POST", "/merchant/account-lifecycle/close", expect=201))
    assert closed["state"] == "CLOSED" and closed["permanentDeleteAllowed"] is False

    # 2. Merchant B: legal hold applied through the real platform API.
    merchant_b_opener = opener_for(http.cookiejar.CookieJar())
    reg_b = data_of(call(merchant_b_opener, "POST", "/auth/register", {
        "email": f"p8-life-b-{stamp}@example.invalid",
        "password": "Phase8-Lifecycle-B-2026",
        "merchantName": "Phase8 Lifecycle B",
    }, expect=201))
    tenant_b, user_b = reg_b["tenant_id"], reg_b["user_id"]
    current_b = data_of(call(merchant_b_opener, "GET", "/merchant/account-lifecycle/current", expect=200))
    assert current_b["state"] == "ACTIVE"

    # A dedicated PLATFORM_ADMIN fixture is created by real API register, then
    # role-granted by a one-row isolated SQL fixture. No lifecycle business
    # state is written by SQL.
    platform_email = f"p8-life-platform-{stamp}@example.invalid"
    platform_password = "Phase8-Platform-Admin-2026"
    platform_reg = data_of(call(opener_for(http.cookiejar.CookieJar()), "POST", "/auth/register", {
        "email": platform_email,
        "password": platform_password,
        "merchantName": "Phase8 Platform Fixture",
    }, expect=201))
    platform_user = platform_reg["user_id"]
    psql(
        "INSERT INTO public.platform_role (user_id, role, display_name, created_at, created_by) "
        f"VALUES ({lit(platform_user)}, 'PLATFORM_ADMIN', 'Phase8 Platform Fixture', now(), {lit(platform_user)}) "
        "ON CONFLICT DO NOTHING;"
    )
    platform_opener = opener_for(http.cookiejar.CookieJar())
    call(platform_opener, "POST", "/platform/auth/login", {
        "email": platform_email, "password": platform_password,
    }, expect=201)
    call(platform_opener, "GET", "/platform/auth/me", expect=200)

    # Observed wiring gap: PlatformAccountLifecycleController requires
    # 'platform:account:legal-hold', but gcos_platform_role_permissions()
    # grants that permission to no platform role. Record the real API 403 and
    # keep the account ACTIVE; no SQL lifecycle write is used as a substitute.
    hold_attempt = call(platform_opener, "POST",
                        f"/platform/account-lifecycle/{tenant_b}/{user_b}/legal-hold",
                        {"retentionBasis": "PHASE8_LEGAL_HOLD_TEST"})
    legal_hold_gap = {
        "status": hold_attempt.get("status") if "status" in hold_attempt else None,
        "api_result": hold_attempt,
        "conclusion": (
            "BLOCKED_NO_ROLE_PERMISSION: 'platform:account:legal-hold' is required by "
            "the controller but absent from gcos_platform_role_permissions()"
        ),
    }
    # locate the recorded HTTP status from the last step
    legal_hold_gap["status"] = steps[-1]["status"]
    assert steps[-1]["status"] == 403, legal_hold_gap

    # 3. Read-only evidence of durable state + append-only audit.
    db_evidence = {
        "merchant_a": psql(
            "SELECT state, legal_hold, retention_basis IS NULL FROM public.account_lifecycle "
            f"WHERE tenant_id={lit(tenant_a)} AND user_id={lit(user_a)};"
        ),
        "merchant_b": psql(
            "SELECT state, legal_hold, retention_basis IS NULL FROM public.account_lifecycle "
            f"WHERE tenant_id={lit(tenant_b)} AND user_id={lit(user_b)};"
        ),
        "audit_a": psql(
            "SELECT count(*) FROM public.account_lifecycle_audit "
            f"WHERE tenant_id={lit(tenant_a)} AND user_id={lit(user_a)};"
        ),
        "audit_b": psql(
            "SELECT count(*) FROM public.account_lifecycle_audit "
            f"WHERE tenant_id={lit(tenant_b)} AND user_id={lit(user_b)};"
        ),
    }
    assert db_evidence["merchant_a"].startswith("CLOSED|f|t"), db_evidence
    assert db_evidence["merchant_b"].startswith("ACTIVE|f|t"), db_evidence
    assert int(db_evidence["audit_a"]) >= 5, db_evidence

    evidence = {
        "workstream": "B",
        "mode": {
            "ACCOUNT_LIFECYCLE_PERSISTENCE_MODE": "postgres",
            "MFA_ENFORCEMENT_MODE": "shadow",
            "api_base": BASE,
            "database": DB,
        },
        "principals": {
            "merchantA": {"tenantId": tenant_a, "userId": user_a},
            "merchantB": {"tenantId": tenant_b, "userId": user_b},
            "platformAdmin": {"email": platform_email, "userId": platform_user},
        },
        "steps": steps,
        "db_read_only_evidence": db_evidence,
        "gaps": [legal_hold_gap],
        "result": "PASS_WITH_GAP",
    }
    OUT.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "result": "PASS_WITH_GAP",
        "gap": legal_hold_gap["conclusion"],
        "merchantA": f"{tenant_a}:{user_a}",
        "merchantB": f"{tenant_b}:{user_b}",
        "evidence": str(OUT),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
