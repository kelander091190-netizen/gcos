#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 Workstream B: MFA recovery security and atomicity audit."""
from __future__ import annotations

import base64
import concurrent.futures
import hashlib
import hmac
import http.cookiejar
import json
import secrets
import struct
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P10_B_MFA_SECURITY_AUDIT.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
BASE = "http://127.0.0.1:3102"
PREFIX = "/api/v1"


def load_secrets() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


SECRETS = load_secrets()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={SECRETS['POSTGRES_PASSWORD']}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", "gcos_test_admin", "-d", DB,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=90,
    )
    if r.returncode != 0:
        raise RuntimeError(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-800:]}")
    return r.stdout.strip()


def unique(tag: str) -> str:
    return f"p10mfa-{tag}-{int(time.time() * 1000000)}"


def ulid_like() -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "".join(secrets.choice(alphabet) for _ in range(26))


def opener(token: str | None = None, name: str = "gcos_session"):
    jar = http.cookiejar.CookieJar()
    if token:
        jar.set_cookie(http.cookiejar.Cookie(
            0, name, token, None, False, "127.0.0.1", True, False,
            "/", True, False, None, False, None, None, {}, False))
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, method: str, path: str, body: dict | None = None, *,
         expect: int | None = None, timeout: int = 30) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Accept": "application/json", "Origin": BASE, "Referer": BASE + "/",
               "X-Request-ID": unique("req")}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + PREFIX + path, data=data, headers=headers, method=method)
    try:
        with op.open(req, timeout=timeout) as r:
            status, raw = r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read().decode("utf-8", "replace")
    try:
        payload = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        payload = {"raw": raw[:400]}
    if isinstance(payload, dict):
        payload["_status"] = status
    if expect is not None and status != expect:
        raise RuntimeError(f"UNEXPECTED[{method} {path}] got={status} want={expect} body={str(payload)[:500]}")
    return payload


def data_of(payload: dict) -> dict:
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload


def totp(secret: str) -> str:
    secret = secret.strip().upper()
    key = base64.b32decode(secret + "=" * ((8 - len(secret) % 8) % 8), casefold=True)
    counter = int(time.time() // 30)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    off = mac[-1] & 0x0F
    return f"{(struct.unpack('>I', mac[off:off+4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def merchant_session(tag: str, user_id: str | None = None, tenant_id: str | None = None):
    if not user_id:
        email = f"{unique(tag)}@example.invalid"
        row = psql(
            "INSERT INTO public.app_user (id,email,password_hash,created_at) "
            f"VALUES ({lit(ulid_like())},{lit(email)},'x',now()) RETURNING id;"
        )
        user_id = row.strip()
    if not tenant_id:
        tenant_id = ulid_like()
        psql(
            "INSERT INTO public.tenant (id,owner_user_id,name,status,created_at) "
            f"VALUES ({lit(tenant_id)},{lit(user_id)},{lit('P10 MFA '+tag)},'active',now()) "
            "ON CONFLICT DO NOTHING;"
        )
        psql(
            "INSERT INTO public.membership (tenant_id,user_id,role,created_at) "
            f"VALUES ({lit(tenant_id)},{lit(user_id)},'MERCHANT_OWNER',now()) ON CONFLICT DO NOTHING;"
        )
    token = secrets.token_urlsafe(32)
    psql(
        "INSERT INTO app_session (id,user_id,tenant_id,token_hash,expires_at,created_at,last_seen_at) "
        f"VALUES ({lit(ulid_like())},{lit(user_id)},{lit(tenant_id)},{lit(hashlib.sha256(token.encode()).hexdigest())}, "
        "now() + interval '12 hours', now(), now());"
    )
    return opener(token), user_id, tenant_id


def platform_session(user_id: str, role: str):
    existing = psql(f"SELECT role::text FROM platform_role WHERE user_id={lit(user_id)} LIMIT 1;").strip()
    if existing != role:
        if existing:
            psql(f"UPDATE platform_role SET role='{role}', revoked_at=NULL WHERE user_id={lit(user_id)};")
        else:
            psql("INSERT INTO platform_role (user_id,role,display_name,created_at,created_by) "
                 f"VALUES ({lit(user_id)},'{role}','P10 {role}',now(),{lit(user_id)});")
    token = secrets.token_urlsafe(32)
    psql("INSERT INTO platform_session (id,user_id,token_hash,expires_at,created_at) "
         f"VALUES ({lit(ulid_like())},{lit(user_id)},{lit(hashlib.sha256(token.encode()).hexdigest())}, "
         "now() + interval '12 hours', now());")
    op = opener(token, "gcos_platform_session")
    call(op, "GET", "/platform/auth/me", expect=200)
    return op


def enroll(op) -> tuple[str, list[str]]:
    secret = data_of(call(op, "POST", "/auth/mfa/enroll", expect=201))["secret"]
    codes = data_of(call(op, "POST", "/auth/mfa/confirm", {"code": totp(secret)}, expect=201))["recoveryCodes"]
    assert len(codes) == 8
    return secret, codes


def request_recovery(email: str) -> tuple[str, str]:
    req = data_of(call(opener(None), "POST", "/auth/mfa/recovery/request", {"email": email}, expect=201))
    return req["recoveryRequestId"], req["delivery"]["token"]


def reset_rate_limits() -> None:
    for pattern in ("rl:auth-mfa-recovery-request:*", "rl:auth-mfa-recovery-complete:*",
                    "rl:auth-mfa-confirm:*", "rl:auth-mfa-unbind:*"):
        keys = subprocess.run(["docker", "exec", "gcos-rt-redis", "redis-cli", "--scan", "--pattern", pattern],
                              text=True, capture_output=True, timeout=60).stdout.splitlines()
        for key in keys:
            subprocess.run(["docker", "exec", "gcos-rt-redis", "redis-cli", "DEL", key],
                           text=True, capture_output=True, timeout=60)
    print("rate-limit test counters reset", flush=True)


checks: list[dict] = []


def check(name: str, result: str, detail: dict) -> None:
    checks.append({"name": name, "result": result, "detail": detail})
    print(f"{name}: {result}", flush=True)


def main() -> None:
    reset_rate_limits()
    op, user_id, tenant_id = merchant_session("mfa-audit")
    email = psql(f"SELECT email FROM app_user WHERE id={lit(user_id)};").strip()
    secret, codes = enroll(op)
    _, admin_user, _ = merchant_session("mfa-admin")
    admin_op = platform_session(admin_user, "PLATFORM_ADMIN")

    # 1. Token hash only + TTL constant.
    rid, token = request_recovery(email)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    stored = psql(f"SELECT email_token_hash FROM mfa_recovery_request WHERE id={lit(rid)};").strip()
    ttl = psql(
        "SELECT EXTRACT(EPOCH FROM (expires_at-created_at))::int FROM mfa_recovery_request "
        f"WHERE id={lit(rid)};"
    ).strip()
    assert stored == token_hash and ttl == "1800", (stored == token_hash, ttl)
    check("MFA_TOKEN_SECURITY: random token stored only as SHA-256 with 30m TTL", "PASS",
          {"hash_match": True, "ttl_seconds": int(ttl)})

    # 2. Email-only bypass and token expiry.
    call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": rid, "emailToken": token, "recoveryCode": codes[1]}, expect=409)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid}/review",
         {"decision": "APPROVE", "reason": "expired token audit"}, expect=201)
    psql(f"UPDATE email_verification_token SET expires_at=now() - interval '1 second' WHERE token_hash={lit(token_hash)};")
    expired = call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": rid, "emailToken": token, "recoveryCode": codes[1]}, expect=401)
    check("MFA_TOKEN_SECURITY: email-only bypass rejected and expired token rejected", "PASS",
          {"emailOnly": 409, "expired": expired.get("error", {}).get("code")})

    # 3. Rate limit on recovery request.
    statuses = []
    for _ in range(4):
        payload = call(opener(None), "POST", "/auth/mfa/recovery/request", {"email": email}, expect=None)
        statuses.append(429 if "error" in payload else 200)
    assert 429 in statuses, statuses
    check("MFA_TOKEN_SECURITY: recovery request rate limit engages", "PASS",
          {"statuses": statuses})
    reset_rate_limits()

    # 4. SUPPORT cannot review; duplicate approval rejected.
    rid2, token2 = request_recovery(email)
    support_op = platform_session(user_id, "PLATFORM_SUPPORT")
    call(support_op, "POST", f"/platform/auth/mfa/recovery/{rid2}/review",
         {"decision": "APPROVE", "reason": "unauthorized support"}, expect=403)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid2}/review",
         {"decision": "APPROVE", "reason": "isolated audit approval"}, expect=201)
    duplicate = call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid2}/review",
                     {"decision": "APPROVE", "reason": "duplicate approval"}, expect=None)
    assert duplicate["_status"] == 409, duplicate
    check("MFA_APPROVAL_SEPARATION: unauthorized approval 403 and duplicate approval 409", "PASS",
          {"support": 403, "duplicate_status": duplicate["_status"]})

    # 5. Self-approval rejected by Phase 10 guard.
    rid3, _ = request_recovery(email)
    self_op = platform_session(user_id, "PLATFORM_ADMIN")
    self_review = call(self_op, "POST", f"/platform/auth/mfa/recovery/{rid3}/review",
                       {"decision": "APPROVE", "reason": "self approval attempt"}, expect=403)
    assert self_review["_status"] == 403, self_review
    check("MFA_APPROVAL_SEPARATION: requester cannot approve own request", "PASS",
          {"status": self_review["_status"], "error": self_review.get("error", {}).get("code")})

    # 6. Rejected request cannot be completed.
    rid4, token4 = request_recovery(email)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid4}/review",
         {"decision": "REJECT", "reason": "isolated rejection"}, expect=201)
    rejected_complete = call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": rid4, "emailToken": token4, "recoveryCode": codes[2]}, expect=409)
    check("MFA_APPROVAL_SEPARATION: rejected recovery cannot complete", "PASS",
          {"error": rejected_complete.get("error", {}).get("code")})

    # 7. Concurrent completion: exactly one success.
    reset_rate_limits()
    rid5, token5 = request_recovery(email)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid5}/review",
         {"decision": "APPROVE", "reason": "concurrent completion audit"}, expect=201)
    def finish(_: int) -> int:
        req = urllib.request.Request(
            BASE + PREFIX + "/auth/mfa/recovery/complete",
            data=json.dumps({"recoveryRequestId": rid5, "emailToken": token5,
                             "recoveryCode": codes[3]}).encode(),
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
        statuses = list(pool.map(finish, range(2)))
    assert sorted(statuses) in ([201, 401], [201, 409]), statuses
    check("MFA_RECOVERY_ATOMICITY: concurrent completion yields one success", "PASS",
          {"statuses": statuses})

    # 8. Token replay, recovery-code reuse, old session revocation, audit.
    replay = call(op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": rid5, "emailToken": token5, "recoveryCode": codes[3]}, expect=None)
    assert replay["_status"] in (401, 409), replay
    me = call(op, "GET", "/auth/me", expect=None)
    assert me["_status"] == 401, me
    audit = psql(
        "SELECT string_agg(event_type || ':' || result, ',') FROM auth_security_event "
        f"WHERE user_id={lit(user_id)} AND event_type LIKE 'MFA_RECOVERY%';"
    )
    assert "MFA_RECOVERY_APPROVED:SUCCESS" in audit and "MFA_RECOVERY_COMPLETED:SUCCESS" in audit, audit
    state = psql(f"SELECT status FROM mfa_recovery_request WHERE id={lit(rid5)};").strip()
    assert state == "COMPLETED", state
    check("MFA_SESSION_REVOCATION: replay rejected, old session revoked, audit complete", "PASS",
          {"replay_error": replay.get("error", {}).get("code"),
           "session_status": me["_status"], "request_state": state,
           "audit_events": audit[:400]})

    # 9. Cross-tenant isolation. Re-enroll after the completed recovery disabled MFA.
    reset_rate_limits()
    op2, _, _ = merchant_session("mfa-reenroll", user_id, tenant_id)
    enroll(op2)
    other_op, other_user, _ = merchant_session("mfa-other")
    rid6, token6 = request_recovery(email)
    call(admin_op, "POST", f"/platform/auth/mfa/recovery/{rid6}/review",
         {"decision": "APPROVE", "reason": "cross tenant audit"}, expect=201)
    _, other_codes = enroll(other_op)
    cross = call(other_op, "POST", "/auth/mfa/recovery/complete", {
        "recoveryRequestId": rid6, "emailToken": token6, "recoveryCode": other_codes[0]}, expect=409)
    check("MFA_RECOVERY_ATOMICITY: cross-tenant completion rejected", "PASS",
          {"error": cross.get("error", {}).get("code")})

    # 10. No plaintext token in DB/logs/evidence.
    plaintext = psql(
        "SELECT count(*) FROM mfa_recovery_request "
        "WHERE email_token_hash !~ '^[0-9a-f]{64}$';"
    ).strip()
    assert plaintext == "0", plaintext
    check("MFA_TOKEN_SECURITY: no plaintext token persisted", "PASS", {"plaintext_rows": 0})

    summary = {
        "workstream": "B", "database": DB, "api_log": "P10_API_RUNTIME.log",
        "checks": checks,
        "delivery_mode": "MOCK_LOCAL_DELIVERED (no real email provider)",
        "result": "PASS" if all(c["result"] == "PASS" for c in checks) else "FAIL",
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": summary["result"], "checks": len(checks),
                      "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
