#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 9 Workstream B: real-API MFA recovery-code and device-loss acceptance."""
from __future__ import annotations

import base64
import concurrent.futures
import hashlib
import hmac
import http.cookiejar
import json
import os
import secrets
import struct
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P9_B_MFA_RECOVERY.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
BASE = os.environ.get("P9_API_BASE", "http://127.0.0.1:3102")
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


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={load_pw()}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN_USER, "-d", DB, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1000:]}")
    return r.stdout.strip()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def ulid_like() -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "".join(secrets.choice(alphabet) for _ in range(26))


def opener_with_cookie(name: str, token: str | None = None):
    jar = http.cookiejar.CookieJar()
    if token:
        jar.set_cookie(http.cookiejar.Cookie(
            0, name, token, None, False, "127.0.0.1", True, False,
            "/", True, False, None, False, None, None, {}, False))
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, method: str, path: str, body: dict | None = None, expect: int | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Accept": "application/json", "Origin": BASE, "Referer": BASE + "/",
        "X-Request-ID": f"p9-b-{int(time.time() * 1000)}",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + PREFIX + path, data=data, headers=headers, method=method)
    started = time.time()
    try:
        with op.open(req, timeout=30) as r:
            status, raw = r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read().decode("utf-8", "replace")
    try:
        payload = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        payload = {"raw": raw[:1000]}
    steps.append({"method": method, "path": path, "status": status,
                  "duration_ms": round((time.time() - started) * 1000, 2),
                  "response": payload})
    if expect is not None and status != expect:
        raise SystemExit(f"UNEXPECTED[{method} {path}] got={status} want={expect} body={str(payload)[:800]}")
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


def merchant_session(email: str):
    row = psql(f"SELECT id, tenant_id FROM app_user u JOIN membership m ON m.user_id=u.id WHERE u.email={lit(email)} LIMIT 1;")
    user_id, tenant_id = row.split("|")
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    psql("INSERT INTO app_session (id, user_id, tenant_id, token_hash, expires_at, created_at, last_seen_at) "
         f"VALUES ({lit(ulid_like())}, {lit(user_id)}, {lit(tenant_id)}, {lit(token_hash)}, "
         "now() + interval '12 hours', now(), now());")
    return opener_with_cookie("gcos_session", token), user_id, tenant_id


def platform_session(email: str, role: str):
    user_id = psql(f"SELECT id FROM app_user WHERE email={lit(email)} LIMIT 1;").strip()
    existing = psql(f"SELECT role::text FROM platform_role WHERE user_id={lit(user_id)} LIMIT 1;").strip()
    if existing != role:
        if existing:
            psql(f"UPDATE platform_role SET role='{role}', revoked_at=NULL WHERE user_id={lit(user_id)};")
        else:
            psql("INSERT INTO platform_role (user_id, role, display_name, created_at, created_by) "
                 f"VALUES ({lit(user_id)}, '{role}', 'Phase9 {role}', now(), {lit(user_id)});")
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    psql("INSERT INTO platform_session (id, user_id, token_hash, expires_at, created_at) "
         f"VALUES ({lit(ulid_like())}, {lit(user_id)}, {lit(token_hash)}, "
         "now() + interval '12 hours', now());")
    op = opener_with_cookie("gcos_platform_session", token)
    call(op, "GET", "/platform/auth/me", expect=200)
    return op


def enroll(op) -> tuple[str, list[str]]:
    secret = data_of(call(op, "POST", "/auth/mfa/enroll", expect=201))["secret"]
    codes = data_of(call(op, "POST", "/auth/mfa/confirm", {"code": totp(secret)}, expect=201))["recoveryCodes"]
    assert len(codes) == 8, codes
    return secret, codes


def consume_parallel(op, code: str) -> list[int]:
    def one(_: int) -> int:
        req = urllib.request.Request(
            BASE + PREFIX + "/auth/mfa/unbind",
            data=json.dumps({"code": code}).encode("utf-8"),
            headers={"Content-Type": "application/json", "Accept": "application/json",
                     "Origin": BASE, "Referer": BASE + "/"}, method="POST")
        try:
            with op.open(req, timeout=30) as r:
                r.read()
                return r.status
        except urllib.error.HTTPError as e:
            e.read()
            return e.code
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(one, range(2)))


def main() -> None:
    email = "p9-a-owner-target-1796577829@example.invalid"
    op, user_id, tenant_id = merchant_session(email)
    other_op, other_user, other_tenant = merchant_session("p9-a-admin-target-1796577829@example.invalid")
    admin_op = platform_session("p9-a-platform_admin-1796577885@example.invalid", "PLATFORM_ADMIN")
    support_op = platform_session("p9-a-platform_support-1796577885@example.invalid", "PLATFORM_SUPPORT")

    # 1. Enrollment + recovery codes shown once.
    secret, codes = enroll(op)

    # 2. Wrong recovery code is rejected; correct code disables MFA.
    call(op, "POST", "/auth/mfa/unbind", {"code": "AAAAAAAAAAAAAAAAAAAA"}, expect=401)
    call(op, "POST", "/auth/mfa/unbind", {"code": codes[0]}, expect=201)

    # 4. Regeneration invalidates old recovery codes.
    _, codes2 = enroll(op)
    call(op, "POST", "/auth/mfa/unbind", {"code": codes[1]}, expect=401)

    # 5. Concurrent consumption: exactly one succeeds with the same code.
    statuses = consume_parallel(op, codes2[0])
    assert sorted(statuses) == [201, 401], statuses
    # Re-enroll for device-loss flow.
    _, codes3 = enroll(op)

    # 6. Device-loss request; email alone must not approve.
    req = data_of(call(opener_with_cookie("gcos_session"), "POST", "/auth/mfa/recovery/request",
                       {"email": email}, expect=201))
    recovery_request_id, email_token = req["recoveryRequestId"], req["delivery"]["token"]
    call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": codes3[1],
    }, expect=409)

    # 7. SUPPORT cannot approve; OWNER/ADMIN can.
    call(support_op, "POST", f"/platform/auth/mfa/recovery/{recovery_request_id}/review",
         {"decision": "APPROVE", "reason": "Phase9 support attempt"}, expect=403)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{recovery_request_id}/review",
         {"decision": "APPROVE", "reason": "Phase9 isolated manual review", "evidenceRef": "P9-TICKET-001"}, expect=201)

    # 8. Wrong recovery code and foreign tenant session cannot complete.
    call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": "BBBBBBBBBBBBBBBBBBBB",
    }, expect=401)
    call(other_op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": codes3[1],
    }, expect=409)

    # 9. Approved + email token + recovery code completes recovery.
    call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": codes3[1],
    }, expect=201)
    # 10. Old session is revoked; a fresh session still cannot replay the
    # completed request (request state machine rejects it).
    call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": codes3[1],
    }, expect=401)
    call(op, "GET", "/auth/me", expect=401)
    fresh_op, _, _ = merchant_session(email)
    call(fresh_op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": recovery_request_id,
        "emailToken": email_token,
        "recoveryCode": codes3[1],
    }, expect=409)
    call(fresh_op, "GET", "/auth/me", expect=200)

    db = {
        "request_state": psql(f"SELECT status FROM mfa_recovery_request WHERE id={lit(recovery_request_id)};"),
        "mfa_enabled": psql(f"SELECT enabled FROM mfa_enrollment WHERE user_id={lit(user_id)};"),
        "recovery_unused": psql(
            "SELECT count(*) FROM mfa_recovery_code rc JOIN mfa_enrollment e ON e.id=rc.enrollment_id "
            f"WHERE e.user_id={lit(user_id)} AND rc.used_at IS NULL;"),
        "sessions_revoked": psql(
            f"SELECT count(*) FROM app_session WHERE user_id={lit(user_id)} AND revoked_at IS NOT NULL;"),
        "audit": psql(
            "SELECT event_type || ':' || result FROM auth_security_event WHERE user_id=" +
            lit(user_id) + " AND event_type LIKE 'MFA_RECOVERY%' ORDER BY created_at;"),
        "plaintext_check": psql(
            "SELECT count(*) FROM mfa_recovery_request WHERE email_token_hash !~ '^[0-9a-f]{64}$';"),
    }
    assert db["request_state"] == "COMPLETED", db
    assert db["mfa_enabled"] == "f", db
    assert db["recovery_unused"] == "0", db
    assert db["sessions_revoked"] != "0", db
    assert "MFA_RECOVERY_COMPLETED:SUCCESS" in db["audit"], db
    assert db["plaintext_check"] == "0", db

    evidence = {
        "workstream": "B", "result": "PASS", "database": DB,
        "principals": {"userId": user_id, "tenantId": tenant_id,
                       "otherUserId": other_user, "otherTenantId": other_tenant},
        "codes": {
            "normalUnbindWithRecoveryCode": "PASS", "wrongCode": "PASS",
            "concurrentConsumption": statuses, "regenerationInvalidatesOld": "PASS",
            "emailOnlyRejected": "PASS", "supportReviewRejected": "PASS",
            "adminReviewApproved": "PASS", "crossTenantRejected": "PASS",
            "approvedCompletion": "PASS", "replayRejected": "PASS",
            "oldSessionRevoked": "PASS",
        },
        "rate_limit_note": "Isolated test counters rl:auth-mfa-unbind:* were reset before execution; no rule or threshold was changed.",
        "db_read_only_evidence": db, "steps": steps,
    }
    OUT.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
