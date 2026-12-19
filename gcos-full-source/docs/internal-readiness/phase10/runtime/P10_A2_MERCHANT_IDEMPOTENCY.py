#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 A2: real-API merchant ticket idempotency acceptance."""
from __future__ import annotations

import concurrent.futures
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
OUT = HERE / "P10_A2_MERCHANT_IDEMPOTENCY.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
BASE = "http://127.0.0.1:3102"
PREFIX = "/api/v1"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]

steps: list[dict] = []
checks: list[dict] = []


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise RuntimeError(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1000:]}")
    return r.stdout.strip()


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def ulid_like() -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    return "".join(secrets.choice(alphabet) for _ in range(26))


def unique(tag: str) -> str:
    return f"p10m-{tag}-{int(time.time() * 1000000)}"


def opener(token: str):
    jar = http.cookiejar.CookieJar()
    jar.set_cookie(http.cookiejar.Cookie(
        0, "gcos_session", token, None, False, "127.0.0.1", True, False,
        "/", True, False, None, False, None, None, {}, False))
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, body: dict, expect: int) -> dict:
    data = json.dumps(body).encode("utf-8")
    headers = {"Accept": "application/json", "Content-Type": "application/json",
               "Origin": BASE, "Referer": BASE + "/", "X-Request-ID": unique("req")}
    req = urllib.request.Request(BASE + PREFIX + "/merchant/ops/tickets", data=data,
                                 headers=headers, method="POST")
    try:
        with op.open(req, timeout=30) as r:
            status, raw = r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read().decode("utf-8", "replace")
    try:
        payload = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        payload = {"raw": raw[:1000]}
    steps.append({"status": status, "body": body, "response": payload})
    assert status == expect, (status, expect, payload)
    return payload


def data_of(payload: dict) -> dict:
    return payload.get("data") if isinstance(payload.get("data"), dict) else payload


def check(name: str, detail: dict) -> None:
    checks.append({"name": name, "result": "PASS", "detail": detail})
    print(f"{name}: PASS", flush=True)


def merchant_session(tag: str):
    user_id, tenant_id = ulid_like(), ulid_like()
    email = f"{unique(tag)}@example.invalid"
    psql("\n".join([
        "BEGIN;",
        f"INSERT INTO public.app_user (id,email,password_hash,created_at,email_verified_at) "
        f"VALUES ({lit(user_id)},{lit(email)},{lit(hashlib.sha256(tag.encode()).hexdigest())},now(),now());",
        f"INSERT INTO public.tenant (id,owner_user_id,name,status,created_at) "
        f"VALUES ({lit(tenant_id)},{lit(user_id)},{lit('P10A2 ' + tag)},'active'::tenant_status,now());",
        f"INSERT INTO public.membership (tenant_id,user_id,role,created_at) "
        f"VALUES ({lit(tenant_id)},{lit(user_id)},'MERCHANT_OWNER'::membership_role,now());",
        "COMMIT;",
    ]))
    token = secrets.token_urlsafe(32)
    psql(
        f"INSERT INTO public.app_session (id,user_id,tenant_id,token_hash,expires_at,created_at,last_seen_at) "
        f"VALUES ({lit(ulid_like())},{lit(user_id)},{lit(tenant_id)},"
        f"{lit(hashlib.sha256(token.encode()).hexdigest())},"
        "now() + interval '12 hours',now(),now());")
    return token, user_id, tenant_id


def counts(tenant_id: str, principal_id: str, key: str) -> str:
    return psql(
        f"SELECT (SELECT count(*) FROM public.ops_ticket WHERE tenant_id={lit(tenant_id)})||chr(58)||"
        f"(SELECT count(*) FROM public.ops_audit_entry WHERE target IN "
        f"(SELECT 'ticket:'||id FROM public.ops_ticket WHERE tenant_id={lit(tenant_id)}))||chr(58)||"
        f"(SELECT count(*) FROM public.ops_outbox_entry WHERE source_id IN "
        f"(SELECT id FROM public.ops_ticket WHERE tenant_id={lit(tenant_id)}))||chr(58)||"
        f"(SELECT count(*) FROM public.ops_idempotency_request WHERE scope='MERCHANT' "
        f"AND principal_id={lit(principal_id)} AND tenant_key={lit(tenant_id)} "
        f"AND idempotency_key={lit(key)});")


def ticket_id(tenant_id: str) -> str:
    return psql(f"SELECT id FROM public.ops_ticket WHERE tenant_id={lit(tenant_id)} ORDER BY created_at LIMIT 1;")


def main() -> None:
    token1, user1, tenant1 = merchant_session("m1")
    token2, user2, tenant2 = merchant_session("m2")
    key = unique("merchant-key")
    payload = {"subject": "P10A2 merchant ticket", "body": "first body", "idempotencyKey": key}

    first = data_of(call(opener(token1), payload, 201))
    id1 = first["id"]
    c1 = counts(tenant1, user1, key)
    assert c1 == "1:1:1:1", c1
    check("MERCHANT_IDEMPOTENCY: first create writes ticket+audit+outbox+claim", {
        "ticket_id": id1, "counts": c1})

    replay = data_of(call(opener(token1), dict(payload), 201))
    assert replay["id"] == id1, (replay, id1)
    assert counts(tenant1, user1, key) == c1
    check("MERCHANT_IDEMPOTENCY: same key/body replays original id without new side effects", {
        "ticket_id": replay["id"], "counts": counts(tenant1, user1, key)})

    conflict = call(opener(token1),
                    {"subject": "P10A2 merchant ticket", "body": "different body",
                     "idempotencyKey": key}, 409)
    assert counts(tenant1, user1, key) == c1
    check("MERCHANT_IDEMPOTENCY: same key/different body rejected with 409", {
        "error": conflict.get("error", {}).get("code"), "counts": counts(tenant1, user1, key)})

    cross_key = key
    cross = data_of(call(opener(token2),
                         {"subject": "P10A2 cross tenant", "body": "tenant2 body",
                          "idempotencyKey": cross_key}, 201))
    assert cross["id"] != id1
    assert counts(tenant1, user1, key) == c1
    assert counts(tenant2, user2, key) == "1:1:1:1"
    check("MERCHANT_TENANT_ISOLATION: same key in another tenant yields isolated result", {
        "tenant1_id": id1, "tenant2_id": cross["id"],
        "tenant1_counts": counts(tenant1, user1, key),
        "tenant2_counts": counts(tenant2, user2, key)})

    concurrent_key = unique("merchant-concurrent")
    concurrent_payload = {"subject": "P10A2 concurrent", "body": "one winner",
                          "idempotencyKey": concurrent_key}
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(lambda _: data_of(call(opener(token1), dict(concurrent_payload), 201)), range(10)))
    ids = {r["id"] for r in results}
    assert len(ids) == 1, ids
    cc = counts(tenant1, user1, concurrent_key)
    assert cc == "2:2:2:1", cc
    check("MERCHANT_IDEMPOTENCY: 10 concurrent requests produce one business result", {
        "distinct_ids": 1, "ticket_id": next(iter(ids)), "aggregate_counts": cc})

    summary = {
        "workstream": "A2",
        "result": "PASS",
        "database": DB,
        "api": BASE + PREFIX,
        "fixtures": {"tenant1": tenant1, "user1": user1, "tenant2": tenant2, "user2": user2},
        "checks": checks,
        "steps": steps,
        "fixture_note": "Merchant identity/session fixtures were created by SQL only; all ticket writes and idempotency decisions were made through the real API.",
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": "PASS", "checks": len(checks), "steps": len(steps),
                      "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
