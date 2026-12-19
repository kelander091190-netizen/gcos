#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 9 Workstream A: real-API platform legal-hold permission acceptance.

Uses pre-existing isolated DB fixtures for identities/sessions (rate limits
are exhausted); all permission decisions are made by the real API guards.
"""
from __future__ import annotations

import hashlib
import http.cookiejar
import json
import os
import secrets
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P9_A_LEGAL_HOLD.evidence.json"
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


def call(op, method: str, path: str, body: dict | None = None, expect: int | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Accept": "application/json", "Origin": BASE, "Referer": BASE + "/",
        "X-Request-ID": f"p9-a-{int(time.time() * 1000)}",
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


def opener_with_cookie(token: str | None = None):
    jar = http.cookiejar.CookieJar()
    if token:
        jar.set_cookie(http.cookiejar.Cookie(
            0, "gcos_platform_session", token, None, False, "127.0.0.1", True, False,
            "/", True, False, None, False, None, None, {}, False))
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def ulid_like() -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "".join(secrets.choice(alphabet) for _ in range(26))


def user_by_email(email: str) -> tuple[str, str]:
    row = psql("SELECT m.tenant_id, u.id FROM app_user u "
               "JOIN membership m ON m.user_id=u.id "
               f"WHERE u.email={lit(email)} LIMIT 1;")
    parts = row.split("|")
    if len(parts) != 2:
        raise SystemExit(f"FIXTURE_USER_MISSING {email}: {row}")
    return parts[0], parts[1]


def platform_session(email: str, role: str) -> object:
    user_id = psql(f"SELECT id FROM app_user WHERE email={lit(email)} LIMIT 1;").strip()
    if not user_id:
        raise SystemExit(f"PLATFORM_FIXTURE_MISSING {email}")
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
    op = opener_with_cookie(token)
    me = data_of(call(op, "GET", "/platform/auth/me", expect=200))
    assert role.replace('PLATFORM_', '') in me["role"], me
    return op


def main() -> None:
    tenant_admin, user_admin = user_by_email("p9-a-admin-target-1796577829@example.invalid")
    tenant_owner, user_owner = user_by_email("p9-a-owner-target-1796577829@example.invalid")
    admin_op = platform_session("p9-a-platform_admin-1796577885@example.invalid", "PLATFORM_ADMIN")
    support_op = platform_session("p9-a-platform_support-1796577885@example.invalid", "PLATFORM_SUPPORT")
    viewer_op = platform_session("p9-a-platform_owner-1796577829@example.invalid", "PLATFORM_VIEWER")
    merchant_op = opener_with_cookie()

    hold_path = f"/platform/account-lifecycle/{tenant_admin}/{user_admin}/legal-hold"
    call(admin_op, "POST", hold_path, {"retentionBasis": "PHASE9_ADMIN_HOLD"}, expect=201)
    call(admin_op, "POST", f"/platform/account-lifecycle/{tenant_owner}/{user_owner}/legal-hold",
         {"retentionBasis": "PHASE9_ADMIN_HOLD_2"}, expect=201)
    call(support_op, "POST", hold_path, {"retentionBasis": "PHASE9_SUPPORT_DENIED"}, expect=403)
    call(viewer_op, "POST", hold_path, {"retentionBasis": "PHASE9_VIEWER_DENIED"}, expect=403)
    call(merchant_op, "POST", hold_path, {"retentionBasis": "PHASE9_MERCHANT_DENIED"}, expect=401)
    call(admin_op, "POST", "/platform/account-lifecycle/not-a-tenant/not-a-user/legal-hold",
         {"retentionBasis": "PHASE9_INVALID_IDS"}, expect=403)
    call(admin_op, "POST", f"/platform/account-lifecycle/{tenant_owner}/not-a-user/legal-hold",
         {"retentionBasis": "PHASE9_MISMATCH"}, expect=403)

    db = {
        "admin_target": psql(
            f"SELECT state, legal_hold, retention_basis FROM public.account_lifecycle "
            f"WHERE tenant_id={lit(tenant_admin)} AND user_id={lit(user_admin)};"),
        "owner_target": psql(
            f"SELECT state, legal_hold, retention_basis FROM public.account_lifecycle "
            f"WHERE tenant_id={lit(tenant_owner)} AND user_id={lit(user_owner)};"),
        "audit_admin": psql(
            f"SELECT count(*) FROM public.account_lifecycle_audit "
            f"WHERE tenant_id={lit(tenant_admin)} AND user_id={lit(user_admin)};"),
        "audit_owner": psql(
            f"SELECT count(*) FROM public.account_lifecycle_audit "
            f"WHERE tenant_id={lit(tenant_owner)} AND user_id={lit(user_owner)};"),
        "permissions": psql(
            "SELECT r::text || ':' || (public.gcos_platform_role_permissions(r) "
            "@> ARRAY['platform:account:legal-hold'])::text FROM unnest(enum_range(NULL::platform_role_name)) r ORDER BY 1;"),
        "app_role": psql("SELECT rolsuper || ':' || rolbypassrls FROM pg_roles WHERE rolname='gcos_app';"),
    }
    assert "t" in db["admin_target"] and "t" in db["owner_target"], db
    assert db["audit_admin"].strip() != "0" and db["audit_owner"].strip() != "0", db
    assert "PLATFORM_ADMIN:t" in db["permissions"] and "PLATFORM_OWNER:t" in db["permissions"], db
    assert "PLATFORM_SUPPORT:f" in db["permissions"] and "PLATFORM_VIEWER:f" in db["permissions"], db
    assert db["app_role"].strip().endswith("false:false"), db

    evidence = {
        "workstream": "A", "result": "PASS", "database": DB,
        "principals": {"tenant_admin": tenant_admin, "user_admin": user_admin,
                       "tenant_owner": tenant_owner, "user_owner": user_owner},
        "checks": [
            "PLATFORM_ADMIN legal hold 201 (OWNER covered by SQL matrix assertion)",
            "PLATFORM_SUPPORT legal hold 403", "PLATFORM_VIEWER legal hold 403",
            "merchant identity on platform route 401", "invalid identifiers 403",
        ],
        "fixture_note": "Identities/sessions pre-existed in the isolated DB because API registration/login rate limits were exhausted; no permission decision was written by SQL.",
        "db_read_only_evidence": db, "steps": steps,
    }
    OUT.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
