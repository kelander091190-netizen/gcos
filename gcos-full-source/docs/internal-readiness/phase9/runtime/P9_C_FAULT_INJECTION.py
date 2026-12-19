#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 9 Workstream C: process-level outbox fault injection G-F-06..G-F-10.

Business records are created ONLY through real HTTP API processes. Real Worker
processes perform claim/deliver/mark. SQL is used for READ-ONLY evidence only.
"""
from __future__ import annotations

import http.cookiejar
import json
import os
import signal
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P9_C_FAULT_INJECTION.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
STORE_SLUG = "phase3-runtime-store"
PRODUCT_ID = "01M95CWS5WSBXQ1R5TVB7V1706"
BASE = "http://127.0.0.1:3102"
PREFIX = "/api/v1"
PREFIX_ID = "p9fi"


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


SECRETS = load_env()
PW = SECRETS["POSTGRES_PASSWORD"]


def lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", "gcos_test_admin", "-d", DB,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=90,
    )
    if r.returncode != 0:
        raise RuntimeError(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-800:]}")
    return r.stdout.strip()


def outbox_rows(source_id: str) -> list[dict]:
    raw = psql(
        "SELECT id || '|' || status || '|' || attempts || '|' || generation || '|' || "
        f"coalesce(lease_owner,'') FROM public.ops_outbox_entry WHERE source_id={lit(source_id)};"
    )
    rows = []
    for line in raw.splitlines():
        if not line:
            continue
        oid, status, attempts, generation, owner = line.split("|")
        rows.append({"id": oid, "status": status, "attempts": int(attempts),
                     "generation": int(generation), "leaseOwner": owner})
    return rows


def pending_count() -> int:
    return int(psql("SELECT count(*) FROM public.ops_outbox_entry WHERE status='PENDING';") or "0")


def unique(tag: str) -> str:
    return f"{PREFIX_ID}-{tag}-{int(time.time() * 1000)}"


class Api:
    def __init__(self, base: str = BASE):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.csrf: str | None = None
        self.steps: list[dict] = []

    def call(self, method: str, path: str, body: dict | None = None, *,
             expect: int | None = None, timeout: int = 30, csrf: bool = False) -> dict:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Accept": "application/json", "Origin": self.base,
                   "Referer": self.base + "/", "X-Request-ID": unique("req")}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if csrf:
            assert self.csrf, "CSRF token missing"
            headers["x-csrf-token"] = self.csrf
        req = urllib.request.Request(self.base + PREFIX + path, data=data,
                                     headers=headers, method=method)
        started = time.time()
        try:
            with self.opener.open(req, timeout=timeout) as r:
                status, raw = r.status, r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read().decode("utf-8", "replace")
        except Exception as e:  # timeout / connection reset during injected outage
            self.steps.append({"method": method, "path": path, "status": None,
                               "error": type(e).__name__,
                               "duration_ms": round((time.time() - started) * 1000, 2)})
            if expect is None:
                return {"_error": type(e).__name__}
            raise
        try:
            payload = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            payload = {"raw": raw[:500]}
        self.steps.append({"method": method, "path": path, "status": status,
                           "duration_ms": round((time.time() - started) * 1000, 2)})
        if expect is not None and status != expect:
            raise RuntimeError(f"UNEXPECTED[{method} {path}] got={status} want={expect} body={str(payload)[:600]}")
        return payload

    @staticmethod
    def data(payload: dict) -> dict:
        return payload.get("data") if isinstance(payload.get("data"), dict) else payload

    def prepare(self, tag: str) -> str:
        email = f"{unique(tag)}@example.invalid"
        session = self.data(self.call("POST", "/buyer/session", {"email": email}, expect=200))
        self.csrf = session.get("csrfToken")
        assert self.csrf, session
        order = self.data(self.call("POST", "/buyer/orders", {
            "storeSlug": STORE_SLUG, "productId": PRODUCT_ID, "buyerEmail": email,
        }, expect=201, csrf=True))
        order_no = order.get("order_no") or order.get("orderNo")
        assert order_no, order
        return order_no

    def create_ticket(self, subject: str, body: str) -> str:
        ticket = self.data(self.call("POST", "/buyer/ops/tickets",
                                     {"subject": subject, "body": body}, expect=201, csrf=True))
        tid = ticket.get("id") or ticket.get("ticketId")
        assert tid, ticket
        return tid


def worker_env(worker_id: str, *, hook: str | None, pause_ms: int,
               signal_file: Path | None, interval_ms: int = 3000,
               lease_ms: int = 2000, batch: int = 1) -> dict[str, str]:
    env = os.environ.copy()
    env.update(SECRETS)
    env.update({
        "NODE_OPTIONS": "", "APP_DB_USER": "gcos_app",
        "APP_DB_PASSWORD": SECRETS["APP_PASSWORD"],
        "POSTGRES_HOST": "127.0.0.1", "POSTGRES_PORT": "55432", "POSTGRES_DB": DB,
        "REDIS_HOST": "127.0.0.1", "REDIS_PORT": "16379",
        "OPS_OUTBOX_PERSISTENCE": "postgres", "NOTIFICATION_RELAY_ENABLED": "true",
        "GCOS_P9_RELAY_INTERVAL_MS": str(interval_ms), "GCOS_P9_LEASE_MS": str(lease_ms),
        "NOTIFICATION_RELAY_BATCH_SIZE": str(batch), "WORKER_ID": worker_id,
    })
    for key in ("GCOS_P9_FAULT_HOOK", "GCOS_P9_FAULT_SIGNAL_FILE", "GCOS_P9_FAULT_PAUSE_MS"):
        env.pop(key, None)
    if hook:
        env["GCOS_P9_FAULT_HOOK"] = hook
        env["GCOS_P9_FAULT_PAUSE_MS"] = str(pause_ms)
        if signal_file:
            env["GCOS_P9_FAULT_SIGNAL_FILE"] = str(signal_file)
    return env


def start_worker(worker_id: str, log_name: str, **kwargs) -> tuple[subprocess.Popen, object]:
    log_path = HERE / log_name
    log = log_path.open("w", encoding="utf-8")
    proc = subprocess.Popen(["node", "apps/worker/dist/main.js"], cwd=ROOT,
                            env=worker_env(worker_id, **kwargs),
                            stdout=log, stderr=subprocess.STDOUT)
    return proc, log


def stop_worker(proc: subprocess.Popen | None, log=None, kill: bool = False) -> None:
    if proc and proc.poll() is None:
        if kill:
            proc.kill()
        else:
            proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=12)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=12)
    if log:
        log.close()


def wait_for(predicate, timeout_s: float, interval: float = 0.4) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return False


def drain() -> None:
    if pending_count() == 0:
        return
    proc, log = start_worker(unique("drain"), "P9_FI_DRAIN.log", hook=None,
                             pause_ms=0, signal_file=None, batch=50)
    try:
        wait_for(lambda: pending_count() == 0, 45)
    finally:
        stop_worker(proc, log)


results: list[dict] = []


def gf06() -> None:
    api = Api()
    api.prepare("gf06")
    subject = unique("gf06-duplicate")
    ids = []
    for _ in range(3):
        ids.append(api.create_ticket(subject, "Identical duplicate request body"))
    rows = psql(f"SELECT count(*) FROM public.ops_ticket WHERE subject={lit(subject)};")
    outbox = psql(
        "SELECT count(*) FROM public.ops_outbox_entry o JOIN public.ops_ticket t "
        f"ON o.source_id=t.id WHERE t.subject={lit(subject)};"
    )
    dedupe = psql(
        "SELECT count(DISTINCT dedupe_key) FROM public.ops_outbox_entry o JOIN public.ops_ticket t "
        f"ON o.source_id=t.id WHERE t.subject={lit(subject)};"
    )
    assert rows == "3" and outbox == "3" and dedupe == "3", (rows, outbox, dedupe)
    drain()
    final = [outbox_rows(tid) for tid in ids]
    assert all(r and r[0]["status"] == "SENT" for r in final), final
    results.append({
        "id": "G-F-06", "name": "Duplicate Ops API request idempotency",
        "trigger": "Three identical POST /buyer/ops/tickets through the real API",
        "before": {"pending": 0}, "after": {"ticket_rows": int(rows),
                                            "outbox_rows": int(outbox),
                                            "distinct_dedupe_keys": int(dedupe),
                                            "statuses": [r[0]["status"] for r in final]},
        "worker_process": "real worker drained three independent SENT events",
        "retries": 0, "duplicate_side_effects": True,
        "result": "DOCUMENTED_LIMITATION",
        "note": "Ops create endpoints expose no idempotency key by design; repeated calls create "
                "distinct business rows and distinct outbox dedupe keys. No idempotency claim is made.",
    })


def gf07() -> None:
    drain()
    api = Api()
    api.prepare("gf07")
    subject = unique("gf07-crash")
    tid = api.create_ticket(subject, "Crash after claim before mark")
    before = outbox_rows(tid)
    assert len(before) == 1 and before[0]["status"] == "PENDING", before
    signal = HERE / "P9_FI_GF07.signal"
    signal.write_text("", encoding="utf-8")
    proc, log = start_worker("p9-gf07-victim", "P9_FI_GF07_VICTIM.log",
                             hook="AFTER_CLAIM", pause_ms=20000, signal_file=signal)
    try:
        assert wait_for(lambda: signal.read_text(encoding="utf-8").count("AFTER_CLAIM") >= 1, 25)
        claimed = outbox_rows(tid)[0]
        assert claimed["leaseOwner"] == "p9-gf07-victim" and claimed["generation"] == before[0]["generation"] + 1, claimed
        proc.kill()  # SIGKILL inside claim -> deliver -> mark window
        proc.wait(timeout=12)
        crashed = outbox_rows(tid)[0]
        assert crashed == claimed, (claimed, crashed)
    finally:
        stop_worker(proc, log, kill=True)
    # Lease expiry does not clear lease_owner by itself; it only makes the row
    # reclaimable. The second worker below performs the actual reclaim.
    recover_proc, recover_log = start_worker("p9-gf07-recovery", "P9_FI_GF07_RECOVERY.log",
                                             hook=None, pause_ms=0, signal_file=None)
    try:
        assert wait_for(lambda: outbox_rows(tid)[0]["status"] == "SENT", 30)
        final = outbox_rows(tid)[0]
        assert final["attempts"] == 0 and final["generation"] >= 3, final
        ticket_rows = psql(f"SELECT count(*) FROM public.ops_ticket WHERE subject={lit(subject)};")
        audit_rows = psql(f"SELECT count(*) FROM public.ops_audit_entry WHERE target='ticket:{tid}';")
        assert ticket_rows == "1" and audit_rows == "1", (ticket_rows, audit_rows)
    finally:
        stop_worker(recover_proc, recover_log)
    results.append({
        "id": "G-F-07", "name": "Worker crash after claim, before mark",
        "trigger": "SIGKILL at AFTER_CLAIM hook; 2s lease; second real worker reclaims",
        "before": before, "after": final,
        "worker_process": "victim killed with SIGKILL, p9-gf07-recovery restarted",
        "retries": 1, "duplicate_side_effects": False,
        "result": "PASS",
    })


def gf08() -> None:
    drain()
    api = Api()
    api.prepare("gf08")
    subject = unique("gf08-lease")
    tid = api.create_ticket(subject, "Lease expiry and second worker reclaim")
    before = outbox_rows(tid)
    assert before[0]["status"] == "PENDING", before
    signal = HERE / "P9_FI_GF08.signal"
    signal.write_text("", encoding="utf-8")
    proc_a, log_a = start_worker("p9-gf08-a", "P9_FI_GF08_A.log",
                                 hook="AFTER_DELIVER_BEFORE_MARK", pause_ms=9000,
                                 signal_file=signal)
    proc_b = None
    log_b = None
    try:
        assert wait_for(lambda: signal.read_text(encoding="utf-8").count("AFTER_DELIVER_BEFORE_MARK") >= 1, 25)
        leased_a = outbox_rows(tid)[0]
        assert leased_a["leaseOwner"] == "p9-gf08-a", leased_a
        # Worker A stays alive but its 2s lease expires before it can mark.
        proc_b, log_b = start_worker("p9-gf08-b", "P9_FI_GF08_B.log",
                                     hook=None, pause_ms=0, signal_file=None)
        # B may claim and mark within one 3s schedule tick; observe the final
        # state and the generation bump rather than the transient lease owner.
        assert wait_for(lambda: outbox_rows(tid)[0]["status"] == "SENT", 25)
        final = outbox_rows(tid)[0]
        assert final["generation"] == leased_a["generation"] + 1, (leased_a, final)
        assert final["leaseOwner"] == "" and final["attempts"] == 0, final
        b_log = (HERE / "P9_FI_GF08_B.log").read_text(encoding="utf-8", errors="replace")
        assert '"attempted":1,"sent":1' in b_log, b_log[-600:]
        # Worker A resumes and its stale mark must be fenced by 0031.
        assert wait_for(lambda: "OPS_OUTBOX_MARK_FENCED" in (HERE / "P9_FI_GF08_A.log").read_text(encoding="utf-8", errors="replace"), 20)
        ticket_rows = psql(f"SELECT count(*) FROM public.ops_ticket WHERE subject={lit(subject)};")
        assert ticket_rows == "1", ticket_rows
    finally:
        stop_worker(proc_a, log_a)
        stop_worker(proc_b, log_b)
    results.append({
        "id": "G-F-08", "name": "Lease expiry and re-claim by a second worker",
        "trigger": "Worker A paused AFTER_DELIVER_BEFORE_MARK beyond its 2s lease; worker B reclaims",
        "before": before, "after": {"claimedByA": leased_a, "final": final},
        "worker_process": "p9-gf08-a alive but fenced; p9-gf08-b completed mark",
        "retries": 1, "duplicate_side_effects": False,
        "result": "PASS",
    })


def gf09() -> None:
    drain()
    api = Api()
    api.prepare("gf09")
    subject = unique("gf09-db-outage")
    def docker(action: str) -> None:
        r = subprocess.run(["docker", action, CONTAINER], text=True, capture_output=True, timeout=60)
        assert r.returncode == 0, (action, r.stderr[-400:])
    docker("pause")
    try:
        outage = api.call("GET", "/buyer/ops/tickets", timeout=8)
    except Exception as e:
        outage = {"_error": type(e).__name__}
    finally:
        docker("unpause")
    recovered = api.call("GET", "/buyer/ops/tickets", expect=200)
    tid = api.create_ticket(subject, "Recovered after injected DB outage")
    pending = outbox_rows(tid)
    assert pending and pending[0]["status"] == "PENDING", pending
    drain()
    final = outbox_rows(tid)[0]
    assert final["status"] == "SENT", final
    results.append({
        "id": "G-F-09", "name": "Database temporarily unavailable to API",
        "trigger": "docker pause on isolated PG16 for one API read window, then unpause",
        "before": {"pending": 0}, "after": {"outage_response": outage,
                                            "recovered_http_status": 200,
                                            "outbox": final},
        "worker_process": "real worker drained the post-recovery event",
        "retries": 1, "duplicate_side_effects": False,
        "result": "PASS",
    })


def gf10() -> None:
    drain()
    # Second API process on 3103 with inert-by-default PRE_COMMIT hook enabled.
    env = os.environ.copy()
    env.update(SECRETS)
    env.update({
        "NODE_OPTIONS": "", "API_PORT": "3103", "API_PREFIX": "api/v1",
        "NODE_ENV": "development", "MOCK_PAYMENT_ENABLED": "true",
        "GCOS_DB_PROFILE": "development", "POSTGRES_HOST": "127.0.0.1",
        "POSTGRES_PORT": "55432", "POSTGRES_DB": DB, "APP_DB_USER": "gcos_app",
        "APP_DB_PASSWORD": SECRETS["APP_PASSWORD"],
        "REDIS_HOST": "127.0.0.1", "REDIS_PORT": "16379",
        "RATE_LIMIT_KEY_SECRET": "phase9-local-nonprod-hmac-key",
        "AUTH_MFA_ENCRYPTION_KEY": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "MFA_ENFORCEMENT_MODE": "shadow", "OPS_PERSISTENCE_MODE": "postgres",
        "OPS_OUTBOX_MODE": "postgres", "ACCOUNT_LIFECYCLE_PERSISTENCE_MODE": "postgres",
        "GCOS_P9_API_FAULT_HOOK": "PRE_COMMIT", "GCOS_P9_API_FAULT_PAUSE_MS": "20000",
        "GCOS_P9_API_FAULT_SIGNAL_FILE": str(HERE / "P9_FI_GF10.signal"),
    })
    log_path = HERE / "P9_FI_GF10_API.log"
    log = log_path.open("w", encoding="utf-8")
    signal = HERE / "P9_FI_GF10.signal"
    signal.write_text("", encoding="utf-8")
    api_proc = subprocess.Popen(["node", "apps/api/dist/main.js"], cwd=ROOT, env=env,
                                stdout=log, stderr=subprocess.STDOUT)
    try:
        assert wait_for(lambda: "API listening on port 3103" in log_path.read_text(encoding="utf-8", errors="replace"), 40)
        crash_api = Api("http://127.0.0.1:3103")
        crash_api.prepare("gf10")
        subject = unique("gf10-precommit")
        result_holder: dict = {}
        def fire() -> None:
            try:
                result_holder["response"] = crash_api.create_ticket(subject, "Crash before commit")
            except Exception as e:
                result_holder["error"] = type(e).__name__
        t = threading.Thread(target=fire, daemon=True)
        t.start()
        assert wait_for(lambda: signal.read_text(encoding="utf-8").count("PRE_COMMIT") >= 1, 30)
        api_proc.kill()
        api_proc.wait(timeout=12)
        t.join(timeout=10)
        orphan_ticket = psql(f"SELECT count(*) FROM public.ops_ticket WHERE subject={lit(subject)};")
        orphan_outbox = psql(
            "SELECT count(*) FROM public.ops_outbox_entry o JOIN public.ops_ticket t "
            f"ON o.source_id=t.id WHERE t.subject={lit(subject)};"
        )
        assert orphan_ticket == "0" and orphan_outbox == "0", (orphan_ticket, orphan_outbox)
    finally:
        stop_worker(api_proc, log, kill=True)
    # Retry the same business operation against the survivor API, then drain.
    survivor = Api()
    survivor.prepare("gf10-retry")
    tid = survivor.create_ticket(subject, "Retry after API crash")
    pending = outbox_rows(tid)
    assert pending and pending[0]["status"] == "PENDING", pending
    drain()
    final = outbox_rows(tid)[0]
    assert final["status"] == "SENT", final
    results.append({
        "id": "G-F-10", "name": "API crash before business commit",
        "trigger": "SIGKILL at PRE_COMMIT hook inside real API transaction on isolated port 3103",
        "before": {"pending": 0}, "after": {"orphan_ticket_rows": int(orphan_ticket),
                                            "orphan_outbox_rows": int(orphan_outbox),
                                            "client_result": result_holder,
                                            "retry_outbox": final},
        "worker_process": "survivor API retry + real worker drained SENT",
        "retries": 1, "duplicate_side_effects": False,
        "result": "PASS",
    })


def main() -> None:
    drain()
    for scenario in (gf06, gf07, gf08, gf09, gf10):
        scenario()
        print(f"{scenario.__name__}: {results[-1]['result']}", flush=True)
    summary = {
        "workstream": "C", "database": DB,
        "source": "docs/commercial-readiness/phase8/runtime/P8_C_FAULT_INJECTION.evidence.json gaps G-F-06..G-F-10",
        "api_log": "P9_FI_API_RUNTIME.log",
        "scenarios": results,
        "sql_writes_used_for_business_records": False,
        "result": "PASS_WITH_GAPS" if any(r["result"] != "PASS" for r in results) else "PASS",
    }
    OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": summary["result"], "scenarios": len(results),
                      "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
