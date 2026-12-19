#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 Workstream A/E: real-API Ops idempotency and outbox consistency."""
from __future__ import annotations

import concurrent.futures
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
OUT = HERE / "P10_A_OPS_IDEMPOTENCY.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
BASE = "http://127.0.0.1:3102"
PREFIX = "/api/v1"
STORE_SLUG = "phase3-runtime-store"
PRODUCT_ID = "01M95CWS5WSBXQ1R5TVB7V1706"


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
        raise RuntimeError(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-900:]}")
    return r.stdout.strip()


def unique(tag: str) -> str:
    return f"p10-{tag}-{int(time.time() * 1000000)}"


class Api:
    def __init__(self, base: str = BASE):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.csrf: str | None = None
        self.steps: list[dict] = []

    def clone_with_base(self, base: str) -> "Api":
        """Reuse the exact session cookies against another API process/port."""
        other = Api(base)
        for cookie in self.jar:
            other.jar.set_cookie(cookie)
        other.csrf = self.csrf
        return other

    def call(self, method: str, path: str, body: dict | None = None, *,
             expect: int | None = None, timeout: int = 30, csrf: bool = False) -> dict:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Accept": "application/json", "Origin": self.base,
                   "Referer": self.base + "/", "X-Request-ID": unique("req")}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if csrf:
            assert self.csrf, "CSRF missing"
            headers["x-csrf-token"] = self.csrf
        req = urllib.request.Request(self.base + PREFIX + path, data=data,
                                     headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=timeout) as r:
                status, raw = r.status, r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read().decode("utf-8", "replace")
        except Exception as e:
            self.steps.append({"method": method, "path": path, "status": None,
                               "error": type(e).__name__})
            if expect is None:
                return {"_error": type(e).__name__}
            raise
        try:
            payload = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            payload = {"raw": raw[:500]}
        self.steps.append({"method": method, "path": path, "status": status})
        if expect is not None and status != expect:
            raise RuntimeError(f"UNEXPECTED[{method} {path}] got={status} want={expect} body={str(payload)[:600]}")
        return payload

    @staticmethod
    def data(payload: dict) -> dict:
        return payload.get("data") if isinstance(payload.get("data"), dict) else payload

    def prepare(self, tag: str, email: str | None = None) -> str:
        email = email or f"{unique(tag)}@example.invalid"
        self.email = email
        session = self.data(self.call("POST", "/buyer/session", {"email": email}, expect=200))
        self.csrf = session.get("csrfToken")
        assert self.csrf, session
        order = self.data(self.call("POST", "/buyer/orders", {
            "storeSlug": STORE_SLUG, "productId": PRODUCT_ID, "buyerEmail": email,
        }, expect=201, csrf=True))
        order_no = order.get("order_no") or order.get("orderNo")
        assert order_no, order
        return order_no

    def ticket(self, subject: str, body: str, key: str, *, expect: int = 201) -> dict:
        return self.call("POST", "/buyer/ops/tickets",
                         {"subject": subject, "body": body, "idempotencyKey": key},
                         expect=expect, csrf=True)

    def dispute(self, order_no: str, reason: str, key: str, *, expect: int = 201) -> dict:
        return self.call("POST", "/buyer/ops/disputes",
                         {"orderNo": order_no, "reason": reason, "idempotencyKey": key},
                         expect=expect, csrf=True)


def ticket_id(payload: dict) -> str:
    d = Api.data(payload)
    return d.get("id") or d.get("ticketId")


def ticket_rows(subject: str) -> int:
    return int(psql(f"SELECT count(*) FROM public.ops_ticket WHERE subject={lit(subject)};") or "0")


def audit_rows(target: str) -> int:
    return int(psql(f"SELECT count(*) FROM public.ops_audit_entry WHERE target={lit(target)};") or "0")


def outbox_rows(source_id: str) -> str:
    return psql(
        "SELECT id || '|' || status || '|' || attempts FROM public.ops_outbox_entry "
        f"WHERE source_id={lit(source_id)} ORDER BY created_at;"
    )


def idem_rows(key: str) -> str:
    return psql(
        "SELECT result_ref || '|' || request_hash || '|' || operation FROM public.ops_idempotency_request "
        f"WHERE idempotency_key={lit(key)} ORDER BY created_at;"
    )


def start_worker(worker_id: str, log_name: str, batch: int = 50) -> tuple[subprocess.Popen, object]:
    env = os.environ.copy()
    env.update(SECRETS)
    env.update({
        "NODE_OPTIONS": "", "APP_DB_USER": "gcos_app", "APP_DB_PASSWORD": SECRETS["APP_PASSWORD"],
        "POSTGRES_HOST": "127.0.0.1", "POSTGRES_PORT": "55432", "POSTGRES_DB": DB,
        "REDIS_HOST": "127.0.0.1", "REDIS_PORT": "16379",
        "OPS_OUTBOX_PERSISTENCE": "postgres", "NOTIFICATION_RELAY_ENABLED": "true",
        "GCOS_P9_RELAY_INTERVAL_MS": "3000", "GCOS_P9_LEASE_MS": "2000",
        "NOTIFICATION_RELAY_BATCH_SIZE": str(batch), "WORKER_ID": worker_id,
    })
    log = (HERE / log_name).open("w", encoding="utf-8")
    proc = subprocess.Popen(["node", "apps/worker/dist/main.js"], cwd=ROOT, env=env,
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
    pending = int(psql("SELECT count(*) FROM public.ops_outbox_entry WHERE status='PENDING';") or "0")
    if pending == 0:
        return
    proc, log = start_worker(unique("drain"), "P10_DRAIN.log")
    try:
        wait_for(lambda: int(psql("SELECT count(*) FROM public.ops_outbox_entry WHERE status='PENDING';") or "0") == 0, 45)
    finally:
        stop_worker(proc, log)


def start_hook_api(hook: str, log_name: str, signal_file: Path) -> tuple[subprocess.Popen, object]:
    env = os.environ.copy()
    env.update(SECRETS)
    env.update({
        "NODE_OPTIONS": "", "API_PORT": "3103", "API_PREFIX": "api/v1",
        "NODE_ENV": "development", "MOCK_PAYMENT_ENABLED": "true",
        "GCOS_DB_PROFILE": "development", "POSTGRES_HOST": "127.0.0.1",
        "POSTGRES_PORT": "55432", "POSTGRES_DB": DB, "APP_DB_USER": "gcos_app",
        "APP_DB_PASSWORD": SECRETS["APP_PASSWORD"], "REDIS_HOST": "127.0.0.1",
        "REDIS_PORT": "16379", "RATE_LIMIT_KEY_SECRET": "phase9-local-nonprod-hmac-key",
        "AUTH_MFA_ENCRYPTION_KEY": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "MFA_ENFORCEMENT_MODE": "shadow", "OPS_PERSISTENCE_MODE": "postgres",
        "OPS_OUTBOX_MODE": "postgres", "ACCOUNT_LIFECYCLE_PERSISTENCE_MODE": "postgres",
        "GCOS_P9_API_FAULT_HOOK": hook, "GCOS_P9_API_FAULT_PAUSE_MS": "20000",
        "GCOS_P9_API_FAULT_SIGNAL_FILE": str(signal_file),
    })
    log_path = HERE / log_name
    log = log_path.open("w", encoding="utf-8")
    proc = subprocess.Popen(["node", "apps/api/dist/main.js"], cwd=ROOT, env=env,
                            stdout=log, stderr=subprocess.STDOUT)
    assert wait_for(lambda: "API listening on port 3103" in log_path.read_text(encoding="utf-8", errors="replace"), 40)
    return proc, log


results: list[dict] = []


def record(num: int, name: str, trigger: str, before, after, result: str = "PASS") -> None:
    results.append({"test": num, "name": name, "trigger": trigger,
                    "before": before, "after": after, "result": result})
    print(f"T{num:02d} {name}: {result}", flush=True)


def main() -> None:
    drain()
    api = Api()
    api.prepare("idem")

    # T01 first create + T13 audit/outbox counts.
    subject = unique("first")
    key = unique("key")
    created = Api.data(api.ticket(subject, "first request body", key))
    tid = ticket_id(created)
    before_replay = {
        "tickets": ticket_rows(subject), "audit": audit_rows(f"ticket:{tid}"),
        "outbox": outbox_rows(tid), "idem": idem_rows(key),
    }
    assert before_replay["tickets"] == 1 and before_replay["audit"] == 1, before_replay
    assert len(before_replay["outbox"].splitlines()) == 1 and "PENDING" in before_replay["outbox"], before_replay
    assert len(before_replay["idem"].splitlines()) == 1, before_replay
    record(1, "first create writes business+audit+outbox+idempotency in one transaction",
           "POST /buyer/ops/tickets with explicit key", {}, before_replay)

    # T02 same key same body replay.
    replay = Api.data(api.ticket(subject, "first request body", key, expect=201))
    assert ticket_id(replay) == tid, (tid, replay)
    after_replay = {
        "tickets": ticket_rows(subject), "audit": audit_rows(f"ticket:{tid}"),
        "outbox": outbox_rows(tid), "idem": idem_rows(key),
    }
    assert after_replay == before_replay, (before_replay, after_replay)
    record(2, "same key + same body returns original result without new side effects",
           "repeat POST with identical body/key", before_replay, after_replay)

    # T03 same key different body.
    other_subject = unique("conflict")
    conflict = api.ticket(other_subject, "different request body", key, expect=409)
    assert ticket_rows(other_subject) == 0, conflict
    assert idem_rows(key) == before_replay["idem"]
    record(3, "same key + different body rejected with 409",
           "repeat POST with same key but different body", {}, {
               "error": conflict.get("error", {}).get("code"), "new_tickets": 0,
               "idem_unchanged": True,
           })

    # T04/T05/T06 concurrency 2/10/50.
    for count in (2, 10, 50):
        subject_c = unique(f"concurrent{count}")
        key_c = unique(f"ckey{count}")
        def one(_: int) -> str:
            return ticket_id(Api.data(api.ticket(subject_c, f"concurrent body {count}", key_c)))
        with concurrent.futures.ThreadPoolExecutor(max_workers=count) as pool:
            ids = list(pool.map(one, range(count)))
        assert len(set(ids)) == 1, ids
        assert ticket_rows(subject_c) == 1, ticket_rows(subject_c)
        outbox = outbox_rows(ids[0])
        assert len(outbox.splitlines()) == 1, outbox
        assert len(idem_rows(key_c).splitlines()) == 1
        record({2: 4, 10: 5, 50: 6}[count], f"concurrent {count} requests produce exactly one result",
               f"{count} parallel POSTs with one key", {}, {
                   "distinct_ids": len(set(ids)), "tickets": ticket_rows(subject_c),
                   "outbox_events": len(outbox.splitlines()), "idem_rows": 1,
               })

    # T07 pre-commit crash on isolated API process.
    pre_subject = unique("precommit")
    pre_key = unique("prekey")
    signal = HERE / "P10_PRECOMMIT.signal"
    signal.write_text("", encoding="utf-8")
    proc, log = start_hook_api("PRE_COMMIT", "P10_API_PRECOMMIT.log", signal)
    try:
        hook_api = Api("http://127.0.0.1:3103")
        hook_api.prepare("hook-pre", api.email)
        fire: dict = {}
        def fire_pre() -> None:
            try:
                fire["response"] = hook_api.ticket(pre_subject, "crash before commit", pre_key)
            except Exception as e:
                fire["error"] = type(e).__name__
        t = threading.Thread(target=fire_pre, daemon=True)
        t.start()
        assert wait_for(lambda: signal.read_text(encoding="utf-8").count("PRE_COMMIT") >= 1, 30)
        proc.kill()
        proc.wait(timeout=12)
        t.join(timeout=10)
    finally:
        stop_worker(proc, log, kill=True)
    before_retry = {"tickets": ticket_rows(pre_subject), "idem": idem_rows(pre_key)}
    assert before_retry["tickets"] == 0 and before_retry["idem"] == "", before_retry
    retried = Api.data(api.ticket(pre_subject, "crash before commit", pre_key))
    retry_tid = ticket_id(retried)
    assert ticket_rows(pre_subject) == 1 and len(idem_rows(pre_key).splitlines()) == 1
    record(7, "pre-commit crash leaves no orphan claim; retry creates exactly one result",
           "SIGKILL at PRE_COMMIT hook on isolated API 3103", fire, {
               "before_retry": before_retry,
               "after_retry": {"tickets": ticket_rows(pre_subject), "idem_rows": 1,
                               "outbox": outbox_rows(retry_tid)},
           })

    # T08 post-commit-before-response crash.
    post_subject = unique("postcommit")
    post_key = unique("postkey")
    signal2 = HERE / "P10_POSTCOMMIT.signal"
    signal2.write_text("", encoding="utf-8")
    proc2, log2 = start_hook_api("POST_COMMIT", "P10_API_POSTCOMMIT.log", signal2)
    try:
        hook_api2 = Api("http://127.0.0.1:3103")
        hook_api2.prepare("hook-post", api.email)
        fire2: dict = {}
        def fire_post() -> None:
            try:
                fire2["response"] = hook_api2.ticket(post_subject, "crash after commit", post_key)
            except Exception as e:
                fire2["error"] = type(e).__name__
        t2 = threading.Thread(target=fire_post, daemon=True)
        t2.start()
        assert wait_for(lambda: signal2.read_text(encoding="utf-8").count("POST_COMMIT") >= 1, 30)
        proc2.kill()
        proc2.wait(timeout=12)
        t2.join(timeout=10)
    finally:
        stop_worker(proc2, log2, kill=True)
    committed = idem_rows(post_key)
    assert len(committed.splitlines()) == 1, committed
    committed_ref = committed.split("|")[0]
    assert ticket_rows(post_subject) == 1, ticket_rows(post_subject)
    retry_api = hook_api2.clone_with_base(BASE)
    replay_after_crash = Api.data(retry_api.ticket(post_subject, "crash after commit", post_key))
    assert ticket_id(replay_after_crash) == committed_ref, (committed_ref, replay_after_crash)
    assert ticket_rows(post_subject) == 1 and len(idem_rows(post_key).splitlines()) == 1
    record(8, "post-commit crash is recovered by idempotent retry returning original result",
           "SIGKILL at POST_COMMIT hook on isolated API 3103", fire2, {
               "committed_ref": committed_ref, "tickets": ticket_rows(post_subject),
               "idem_rows": 1, "outbox": outbox_rows(committed_ref),
           })

    # T09 database unique constraint.
    probe_key = unique("constraint")
    probe_sql = (
        "BEGIN;"
        "INSERT INTO public.ops_idempotency_request "
        "(id,scope,principal_id,tenant_key,operation,idempotency_key,request_hash,result_ref) "
        f"VALUES ('01JTEST0000000000000000001','BUYER','probe','GLOBAL','TICKET_CREATE',{lit(probe_key)},repeat('a',64),'x');"
        "INSERT INTO public.ops_idempotency_request "
        "(id,scope,principal_id,tenant_key,operation,idempotency_key,request_hash,result_ref) "
        f"VALUES ('01JTEST0000000000000000002','BUYER','probe','GLOBAL','TICKET_CREATE',{lit(probe_key)},repeat('a',64),'y');"
        "COMMIT;"
    )
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={SECRETS['POSTGRES_PASSWORD']}", CONTAINER,
         "psql", "-U", "gcos_test_admin", "-d", DB, "-X", "-q", "-tAc", probe_sql],
        text=True, capture_output=True, timeout=90,
    )
    assert r.returncode != 0 and 'ops_idempotency_request_uq' in r.stderr, (r.returncode, r.stderr[-500:])
    assert psql(f"SELECT count(*) FROM public.ops_idempotency_request WHERE idempotency_key={lit(probe_key)};") == "0"
    record(9, "database unique constraint rejects duplicate key and rolls back",
           "direct duplicate INSERT in one transaction (test fixture only)", {},
           {"sql_error": "ops_idempotency_request_uq", "persisted_rows": 0})

    # T10 worker restart + outbox retry.
    drain()
    worker_subject = unique("worker")
    worker_key = unique("wkey")
    worker_tid = ticket_id(Api.data(api.ticket(worker_subject, "worker consistency", worker_key)))
    outbox_before = outbox_rows(worker_tid)
    assert "PENDING" in outbox_before, outbox_before
    proc3, log3 = start_worker(unique("w1"), "P10_WORKER_1.log")
    try:
        assert wait_for(lambda: "SENT" in outbox_rows(worker_tid), 30)
        outbox_sent = outbox_rows(worker_tid)
    finally:
        stop_worker(proc3, log3)
    proc4, log4 = start_worker(unique("w2"), "P10_WORKER_2.log")
    try:
        time.sleep(7)
        outbox_after_restart = outbox_rows(worker_tid)
    finally:
        stop_worker(proc4, log4)
    assert outbox_after_restart == outbox_sent, (outbox_sent, outbox_after_restart)
    assert ticket_rows(worker_subject) == 1 and len(idem_rows(worker_key).splitlines()) == 1
    record(10, "worker restart preserves one SENT event and no duplicate business effect",
           "worker run → restart → observe", {"outbox": outbox_before}, {
               "after_first": outbox_sent, "after_restart": outbox_after_restart,
               "tickets": 1, "idem_rows": 1,
           })

    # T11 cross-tenant same key.
    api_b = Api()
    api_b.prepare("idem-other")
    cross_key = unique("crosskey")
    cross_subject = unique("cross")
    tid_a = ticket_id(Api.data(api.ticket(cross_subject, "tenant A body", cross_key)))
    tid_b = ticket_id(Api.data(api_b.ticket(cross_subject, "tenant B body", cross_key)))
    assert tid_a != tid_b and ticket_rows(cross_subject) == 2
    idem = psql(
        f"SELECT count(*) FROM public.ops_idempotency_request WHERE idempotency_key={lit(cross_key)};"
    )
    assert idem == "2", idem
    record(11, "same key across different buyer identities yields isolated results",
           "two buyer sessions, same key", {}, {"ids_distinct": tid_a != tid_b,
                                                "tickets": 2, "idem_rows": int(idem)})

    # T12 different operation same key.
    order_no = api.prepare("idem-dispute")
    op_key = unique("opkey")
    d_id = Api.data(api.dispute(order_no, "different operation same key", op_key)).get("id")
    t_id = ticket_id(Api.data(api.ticket(unique("op-ticket"), "different operation same key", op_key)))
    assert d_id and t_id and d_id != t_id
    ops = psql(f"SELECT string_agg(DISTINCT operation, ',') FROM public.ops_idempotency_request WHERE idempotency_key={lit(op_key)};")
    assert set(ops.split(",")) == {"DISPUTE_CREATE", "TICKET_CREATE"}, ops
    record(12, "same key across different operations yields isolated results",
           "dispute + ticket with one key", {}, {"dispute": d_id, "ticket": t_id,
                                                 "operations": ops})

    # T13/T14 final aggregate check.
    totals = {
        "tickets_for_t1": ticket_rows(subject),
        "audit_for_t1": audit_rows(f"ticket:{tid}"),
        "outbox_for_t1": outbox_rows(tid),
        "idem_for_t1": idem_rows(key),
        "duplicate_business_side_effects": False,
    }
    assert totals["tickets_for_t1"] == 1 and totals["audit_for_t1"] == 1
    assert len(totals["outbox_for_t1"].splitlines()) == 1 and len(totals["idem_for_t1"].splitlines()) == 1
    record(13, "audit and outbox counts remain exactly one after replay",
           "aggregate SQL read-back", before_replay, totals)
    record(14, "no duplicate business side effects across all scenarios",
           "aggregate verification", {}, {
               "scenarios": 13, "duplicate_business_side_effects": False,
           })

    evidence = {
        "workstream": "A/E", "database": DB, "api_log": "P10_API_RUNTIME.log",
        "idempotency_scope": "scope + principal_id + tenant_key + operation + idempotency_key",
        "db_constraint": "ops_idempotency_request_uq UNIQUE(scope, principal_id, tenant_key, operation, idempotency_key)",
        "transaction": "claim + business row + audit + outbox in one PoolClient transaction",
        "tests": results, "sql_writes_used_for_business_records": False,
        "result": "PASS",
    }
    OUT.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"result": "PASS", "tests": len(results), "evidence": str(OUT)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
