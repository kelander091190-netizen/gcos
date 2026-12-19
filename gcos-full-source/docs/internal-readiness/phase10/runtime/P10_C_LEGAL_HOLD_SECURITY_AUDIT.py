#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 Workstream C: legal-hold target validation and platform isolation audit.

All permission decisions and legal-hold state changes go through the real API.
SQL is used only to create isolated identity/session fixtures and to read
verification evidence afterwards.
"""
from __future__ import annotations

import hashlib
import http.cookiejar
import json
import secrets
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P10_C_LEGAL_HOLD_SECURITY_AUDIT.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
BASE = "http://127.0.0.1:3102"
PREFIX = "/api/v1"
ADMIN_USER = "gcos_test_admin"
STEPS: list[dict] = []
CHECKS: list[dict] = []
FIXTURES: dict[str, dict] = {}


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
        raise RuntimeError(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def ulid_like() -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "".join(secrets.choice(alphabet) for _ in range(26))


def unique(tag: str) -> str:
    return f"p10c-{tag}-{int(time.time() * 1000000)}"


def opener_with_cookie(token: str | None = None):
    jar = http.cookiejar.CookieJar()
    if token:
        jar.set_cookie(http.cookiejar.Cookie(
            0, "gcos_platform_session", token, None, False, "127.0.0.1", True, False,
            "/", True, False, None, False, None, None, {}, False))
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, method: str, path: str, body: dict | None = None, expect: int | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Accept": "application/json", "Origin": BASE, "Referer": BASE + "/",
               "X-Request-ID": unique("req")}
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
        payload = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        payload = {"raw": raw[:1000]}
    STEPS.append({"method": method, "path": path, "status": status,
                  "duration_ms": round((time.time() - started) * 1000, 2),
                  "response": payload})
    if expect is not None and status != expect:
        raise AssertionError(f"UNEXPECTED[{method} {path}] got={status} want={expect} body={str(payload)[:800]}")
    return payload if isinstance(payload, dict) else {}


def data_of(payload: dict) -> dict:
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload


def check(name: str, detail: dict) -> None:
    CHECKS.append({"name": name, "result": "PASS", "detail": detail})
    print(f"{name}: PASS")


def create_identity(tag: str, *, membership: bool = False, session: bool = False,
                    lifecycle: bool = False, deleted_user: bool = False,
                    deleted_tenant: bool = False) -> dict:
    tenant_id, user_id = ulid_like(), ulid_like()
    email = f"{unique(tag)}@example.invalid"
    password_hash = hashlib.sha256(f"p10c-fixture-{tag}".encode("utf-8")).hexdigest()
    stmts = [
        "BEGIN;",
        f"INSERT INTO public.app_user (id,email,password_hash,created_at,email_verified_at) "
        f"VALUES ({lit(user_id)},{lit(email)},{lit(password_hash)},now(),now());",
        f"INSERT INTO public.tenant (id,owner_user_id,name,status,created_at) "
        f"VALUES ({lit(tenant_id)},{lit(user_id)},{lit('P10C ' + tag)},'active'::tenant_status,now());",
    ]
    if membership:
        stmts.append(
            f"INSERT INTO public.membership (tenant_id,user_id,role,created_at) "
            f"VALUES ({lit(tenant_id)},{lit(user_id)},'MERCHANT_OWNER'::membership_role,now());")
    if session:
        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        stmts.append(
            f"INSERT INTO public.app_session (id,user_id,tenant_id,token_hash,expires_at,created_at) "
            f"VALUES ({lit(ulid_like())},{lit(user_id)},{lit(tenant_id)},{lit(token_hash)},"
            "now() + interval '12 hours',now());")
    if lifecycle:
        stmts.append(
            f"INSERT INTO public.account_lifecycle (tenant_id,user_id,state,legal_hold,created_at,updated_at) "
            f"VALUES ({lit(tenant_id)},{lit(user_id)},'ACTIVE',false,now(),now());")
    if deleted_user:
        stmts.append(f"UPDATE public.app_user SET deleted_at=now() WHERE id={lit(user_id)};")
    if deleted_tenant:
        stmts.append(f"UPDATE public.tenant SET deleted_at=now() WHERE id={lit(tenant_id)};")
    stmts.append("COMMIT;")
    psql("\n".join(stmts))
    fixture = {"tenantId": tenant_id, "userId": user_id, "email": email,
               "membership": membership, "session": session, "lifecycle": lifecycle,
               "deletedUser": deleted_user, "deletedTenant": deleted_tenant}
    FIXTURES[tag] = fixture
    return fixture


def platform_principal(tag: str, role: str):
    user_id = ulid_like()
    email = f"{unique(tag)}@example.invalid"
    psql("\n".join([
        "BEGIN;",
        f"INSERT INTO public.app_user (id,email,password_hash,created_at,email_verified_at) "
        f"VALUES ({lit(user_id)},{lit(email)},{lit(hashlib.sha256(tag.encode()).hexdigest())},now(),now());",
        f"INSERT INTO public.platform_role (user_id,role,display_name,created_at,created_by) "
        f"VALUES ({lit(user_id)},{lit(role)},{lit('P10C ' + role)},now(),{lit(user_id)});",
        "COMMIT;",
    ]))
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    psql(
        f"INSERT INTO public.platform_session (id,user_id,token_hash,expires_at,created_at) "
        f"VALUES ({lit(ulid_like())},{lit(user_id)},{lit(token_hash)},"
        "now() + interval '12 hours',now());")
    op = opener_with_cookie(token)
    me = data_of(call(op, "GET", "/platform/auth/me", expect=200))
    assert role.replace("PLATFORM_", "") in me["role"], me
    return op, user_id


def hold_path(f: dict) -> str:
    return f"/platform/account-lifecycle/{f['tenantId']}/{f['userId']}/legal-hold"


def relation_counts(f: dict) -> str:
    return psql(
        f"SELECT (SELECT count(*) FROM public.membership WHERE tenant_id={lit(f['tenantId'])} AND user_id={lit(f['userId'])})"
        f"||chr(58)||(SELECT count(*) FROM public.app_session WHERE tenant_id={lit(f['tenantId'])} AND user_id={lit(f['userId'])})"
        f"||chr(58)||(SELECT count(*) FROM public.account_lifecycle WHERE tenant_id={lit(f['tenantId'])} AND user_id={lit(f['userId'])})"
        f"||chr(58)||(SELECT count(*) FROM public.account_lifecycle_audit WHERE tenant_id={lit(f['tenantId'])} AND user_id={lit(f['userId'])});")


def main() -> None:
    admin_op, admin_id = platform_principal("admin", "PLATFORM_ADMIN")
    support_op, support_id = platform_principal("support", "PLATFORM_SUPPORT")

    hist_session = create_identity("hist-session", session=True)
    hist_lifecycle = create_identity("hist-lifecycle", lifecycle=True)
    arbitrary = create_identity("arbitrary")
    deleted_user = create_identity("deleted-user", session=True, deleted_user=True)
    deleted_tenant = create_identity("deleted-tenant", session=True, deleted_tenant=True)

    pre_session = relation_counts(hist_session)
    pre_lifecycle = relation_counts(hist_lifecycle)
    assert pre_session == "0:1:0:0", pre_session
    assert pre_lifecycle == "0:0:1:0", pre_lifecycle
    check("LEGAL_HOLD_HISTORICAL: fixtures have no active membership before API calls", {
        "session_evidence_counts": pre_session,
        "lifecycle_evidence_counts": pre_lifecycle,
        "membership_count": 0,
    })

    support_payload = call(support_op, "POST", hold_path(hist_session),
                           {"retentionBasis": "P10C_SUPPORT_DENIED"}, expect=403)
    check("LEGAL_HOLD_PERMISSION: PLATFORM_SUPPORT cannot hold a historical account", {
        "status": 403, "error": support_payload.get("error", {}).get("code"),
    })

    mismatched = dict(hist_session)
    mismatched["tenantId"] = arbitrary["tenantId"]
    mismatch_payload = call(admin_op, "POST", hold_path(mismatched),
                            {"retentionBasis": "P10C_MISMATCH_DENIED"}, expect=403)
    check("LEGAL_HOLD_TENANT_BOUNDARY: tenant/user pair must have durable relationship", {
        "status": 403, "error": mismatch_payload.get("error", {}).get("code"),
    })

    arbitrary_payload = call(admin_op, "POST", hold_path(arbitrary),
                             {"retentionBasis": "P10C_ARBITRARY_DENIED"}, expect=403)
    deleted_user_payload = call(admin_op, "POST", hold_path(deleted_user),
                                {"retentionBasis": "P10C_DELETED_USER_DENIED"}, expect=403)
    deleted_tenant_payload = call(admin_op, "POST", hold_path(deleted_tenant),
                                  {"retentionBasis": "P10C_DELETED_TENANT_DENIED"}, expect=403)
    check("LEGAL_HOLD_TARGET: arbitrary and deleted targets rejected", {
        "arbitrary": arbitrary_payload.get("error", {}).get("code"),
        "deleted_user": deleted_user_payload.get("error", {}).get("code"),
        "deleted_tenant": deleted_tenant_payload.get("error", {}).get("code"),
    })

    post_arbitrary = relation_counts(arbitrary)
    post_deleted_user = relation_counts(deleted_user)
    post_deleted_tenant = relation_counts(deleted_tenant)
    assert post_arbitrary == "0:0:0:0", post_arbitrary
    assert post_deleted_user == "0:1:0:0", post_deleted_user
    assert post_deleted_tenant == "0:1:0:0", post_deleted_tenant
    check("LEGAL_HOLD_FAIL_CLOSED: rejected targets create no lifecycle or audit rows", {
        "arbitrary": post_arbitrary, "deleted_user": post_deleted_user,
        "deleted_tenant": post_deleted_tenant,
    })

    session_hold = data_of(call(admin_op, "POST", hold_path(hist_session),
                                {"retentionBasis": "P10C_SESSION_EVIDENCE_HOLD"}, expect=201))
    assert session_hold["state"] == "RETAINED" and session_hold["legalHold"] is True, session_hold
    assert session_hold["retentionBasis"] == "P10C_SESSION_EVIDENCE_HOLD", session_hold
    post_session = relation_counts(hist_session)
    assert post_session == "0:1:1:1", post_session
    db_session = psql(
        f"SELECT state||chr(58)||legal_hold::text||chr(58)||retention_basis "
        f"FROM public.account_lifecycle WHERE tenant_id={lit(hist_session['tenantId'])} "
        f"AND user_id={lit(hist_session['userId'])};")
    assert db_session == "RETAINED:true:P10C_SESSION_EVIDENCE_HOLD", db_session
    audit_session = psql(
        f"SELECT string_agg(action||chr(58)||to_state,',') FROM public.account_lifecycle_audit "
        f"WHERE tenant_id={lit(hist_session['tenantId'])} AND user_id={lit(hist_session['userId'])};")
    assert "LEGAL_HOLD_APPLIED:RETAINED" in audit_session, audit_session
    check("LEGAL_HOLD_HISTORICAL: app_session evidence permits real API legal hold", {
        "response_state": session_hold["state"], "db_row": db_session,
        "relations_after": post_session, "audit": audit_session[:300],
    })

    lifecycle_hold = data_of(call(admin_op, "POST", hold_path(hist_lifecycle),
                                  {"retentionBasis": "P10C_LIFECYCLE_EVIDENCE_HOLD"}, expect=201))
    assert lifecycle_hold["state"] == "RETAINED" and lifecycle_hold["legalHold"] is True, lifecycle_hold
    assert lifecycle_hold["retentionBasis"] == "P10C_LIFECYCLE_EVIDENCE_HOLD", lifecycle_hold
    post_lifecycle = relation_counts(hist_lifecycle)
    assert post_lifecycle == "0:0:1:1", post_lifecycle
    db_lifecycle = psql(
        f"SELECT state||chr(58)||legal_hold::text||chr(58)||retention_basis "
        f"FROM public.account_lifecycle WHERE tenant_id={lit(hist_lifecycle['tenantId'])} "
        f"AND user_id={lit(hist_lifecycle['userId'])};")
    assert db_lifecycle == "RETAINED:true:P10C_LIFECYCLE_EVIDENCE_HOLD", db_lifecycle
    audit_lifecycle = psql(
        f"SELECT string_agg(action||chr(58)||to_state,',') FROM public.account_lifecycle_audit "
        f"WHERE tenant_id={lit(hist_lifecycle['tenantId'])} AND user_id={lit(hist_lifecycle['userId'])};")
    assert "LEGAL_HOLD_APPLIED:RETAINED" in audit_lifecycle, audit_lifecycle
    check("LEGAL_HOLD_HISTORICAL: account_lifecycle evidence permits real API legal hold", {
        "response_state": lifecycle_hold["state"], "db_row": db_lifecycle,
        "relations_after": post_lifecycle, "audit": audit_lifecycle[:300],
    })

    active = create_identity("active-membership", membership=True)
    active_hold = data_of(call(admin_op, "POST", hold_path(active),
                               {"retentionBasis": "P10C_ACTIVE_MEMBERSHIP_HOLD"}, expect=201))
    assert active_hold["state"] == "RETAINED" and active_hold["legalHold"] is True, active_hold
    check("LEGAL_HOLD_REGRESSION: active membership remains accepted", {
        "response_state": active_hold["state"], "relations_after": relation_counts(active),
    })

    permissions = psql(
        "SELECT r::text||chr(58)||(public.gcos_platform_role_permissions(r) "
        "@> ARRAY['platform:account:legal-hold'])::text "
        "FROM unnest(enum_range(NULL::platform_role_name)) r ORDER BY 1;")
    assert "PLATFORM_ADMIN:t" in permissions and "PLATFORM_OWNER:t" in permissions, permissions
    assert "PLATFORM_SUPPORT:f" in permissions and "PLATFORM_VIEWER:f" in permissions, permissions
    app_role = psql("SELECT rolsuper::text||chr(58)||rolbypassrls::text FROM pg_roles WHERE rolname='gcos_app';")
    assert app_role == "false:false", app_role
    check("LEGAL_HOLD_LEAST_PRIVILEGE: role matrix and gcos_app RLS posture unchanged", {
        "permissions": permissions, "gcos_app_superuser_bypassrls": app_role,
    })

    summary = {
        "workstream": "C",
        "result": "PASS" if all(c["result"] == "PASS" for c in CHECKS) else "FAIL",
        "database": DB,
        "api": BASE + PREFIX,
        "principals": {"platform_admin": admin_id, "platform_support": support_id},
        "fixtures": FIXTURES,
        "checks": CHECKS,
        "steps": STEPS,
        "fixture_note": "Identity/session/relationship fixtures were created by SQL in the isolated DB only; every legal-hold decision and state change was made through the real API.",
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": summary["result"], "checks": len(CHECKS),
                      "steps": len(STEPS), "evidence": str(OUT)}, ensure_ascii=False))
    if summary["result"] != "PASS":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
