#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 8 Workstream A: real HTTP API activation of Ops PostgreSQL mode.

All Ops business records are created through running API processes. Database
access in this harness is READ-ONLY evidence collection only. No SQL INSERT is
used to create disputes, tickets, audit rows or outbox entries.
"""
from __future__ import annotations

import http.cookiejar
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P8_A_OPS_RUNTIME.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
BASE = os.environ.get("P8_API_BASE", "http://127.0.0.1:3101")
PREFIX = "/api/v1"
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
STORE_SLUG = "phase3-runtime-store"
PRODUCT_ID = "01M95CWS5WSBXQ1R5TVB7V1706"

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
csrf_token: str | None = None
steps: list[dict] = []


def load_pw() -> str:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out["POSTGRES_PASSWORD"]


def req(method: str, path: str, body: dict | None = None, *, expect: int | None = None,
        csrf: bool = False) -> dict:
    global csrf_token
    url = BASE + PREFIX + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Accept": "application/json",
        "Origin": BASE,
        "Referer": BASE + "/",
        "X-Request-ID": f"p8-a-{int(time.time() * 1000)}",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    if csrf:
        assert csrf_token, "CSRF token is not available"
        headers["x-csrf-token"] = csrf_token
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
    entry = {
        "method": method,
        "path": path,
        "status": status,
        "duration_ms": round((time.time() - started) * 1000, 2),
        "response": payload,
    }
    steps.append(entry)
    if expect is not None and status != expect:
        raise SystemExit(f"UNEXPECTED_STATUS[{method} {path}] got={status} want={expect} body={str(payload)[:1200]}")
    return payload or {}


def data_of(payload: dict) -> dict:
    """Accept both the shared ok() envelope and raw controller payloads."""
    if isinstance(payload.get("data"), dict):
        return payload["data"]
    return payload if isinstance(payload, dict) else {}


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


def main() -> None:
    # 1. Real API creates buyer session; cookies and CSRF are read from the response.
    session = data_of(req("POST", "/buyer/session", {"email": "phase8-ops@example.invalid"}, expect=200))
    global csrf_token
    csrf_token = session.get("csrfToken")
    assert csrf_token and session.get("buyerRef") and session.get("sessionId")
    req("GET", "/buyer/session", expect=200)

    # 2. Real API creates the order and its guest-order trust anchor fixture.
    order = data_of(req(
        "POST", "/buyer/orders",
        {"storeSlug": STORE_SLUG, "productId": PRODUCT_ID,
         "buyerEmail": "phase8-ops@example.invalid"},
        expect=201, csrf=True,
    ))
    order_no = order.get("order_no") or order.get("orderNo")
    assert order_no, f"order_no missing: {order}"

    # 3. Real API creates Ops business records through the Phase 7 atomic path.
    dispute = data_of(req(
        "POST", "/buyer/ops/disputes",
        {"orderNo": order_no, "reason": "Phase 8 runtime activation dispute"},
        expect=201, csrf=True,
    ))
    ticket = data_of(req(
        "POST", "/buyer/ops/tickets",
        {"subject": "Phase 8 runtime ticket", "body": "Created through real HTTP API"},
        expect=201, csrf=True,
    ))
    dispute_id = dispute.get("id") or dispute.get("disputeId")
    ticket_id = ticket.get("id") or ticket.get("ticketId")
    assert dispute_id and ticket_id, f"missing ids: {dispute} / {ticket}"

    req("GET", "/buyer/ops/disputes", expect=200)
    req("GET", "/buyer/ops/tickets", expect=200)

    # 4. Read-only database evidence: business + audit + outbox in the SAME DB.
    db_evidence = {
        "dispute_rows": psql(f"SELECT count(*) FROM public.ops_dispute WHERE id={lit(dispute_id)};"),
        "ticket_rows": psql(f"SELECT count(*) FROM public.ops_ticket WHERE id={lit(ticket_id)};"),
        "audit_rows": psql(
            "SELECT count(*) FROM public.ops_audit_entry "
            f"WHERE target IN ({lit('dispute:' + dispute_id)}, {lit('ticket:' + ticket_id)});"
        ),
        "outbox": psql(
            "SELECT id, status, type, source_id, attempts FROM public.ops_outbox_entry "
            f"WHERE source_id IN ({lit(dispute_id)}, {lit(ticket_id)}) ORDER BY created_at;"
        ),
    }
    assert db_evidence["dispute_rows"] == "1", db_evidence
    assert db_evidence["ticket_rows"] == "1", db_evidence
    assert int(db_evidence["audit_rows"]) >= 2, db_evidence
    assert dispute_id in db_evidence["outbox"] and ticket_id in db_evidence["outbox"], db_evidence

    evidence = {
        "workstream": "A",
        "mode": {
            "OPS_PERSISTENCE_MODE": "postgres",
            "OPS_OUTBOX_MODE": "postgres",
            "ACCOUNT_LIFECYCLE_PERSISTENCE_MODE": "postgres",
            "api_base": BASE,
            "database": DB,
        },
        "principal": {
            "buyerRef": session["buyerRef"],
            "sessionId": session["sessionId"],
        },
        "business_ids": {
            "orderNo": order_no,
            "disputeId": dispute_id,
            "ticketId": ticket_id,
        },
        "steps": steps,
        "db_read_only_evidence": db_evidence,
        "result": "PASS",
    }
    OUT.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "result": "PASS",
        "orderNo": order_no,
        "disputeId": dispute_id,
        "ticketId": ticket_id,
        "evidence": str(OUT),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
