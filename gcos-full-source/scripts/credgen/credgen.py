"""GCOS credgen 最小源码实现（恢复与认证定向修复版）。

固定锁常量不接受环境变量、CLI、配置文件覆盖。
本文件不直接连接数据库；生产 adapter 在 production_adapter.py，离线测试通过内部依赖注入。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import uuid
from dataclasses import replace
from pathlib import Path

from production_adapter import Adapter as ProductionAdapter
from state import (
    AuthLedger,
    COMMIT_RECOVERY_STATES,
    FencingError,
    GCOS_LOCK_DB,
    Journal,
    RecoveryEvidence,
    WindowsNamedMutex as StateWindowsNamedMutex,
    build_journal,
    check_phase_transition,
    emit_safe_pgcode,
    fail,
    file_sha256,
    five_way_equal,
    four_way_equal,
    journal_binding_digest,
    make_publish_receipt,
    make_recovery_evidence,
    normalize_pgcode,
    parse_op_from_name,
    publish_intent_digest,
    publish_receipt_path,
    publish_target_path,
    rebuild_intent_journal,
    read_publish_receipt,
    read_recovery_evidence,
    safe_delete_tmp,
    safe_error_code,
    validate_nonce,
    validate_op,
    validate_publish_intent,
    validate_publish_receipt_binding,
    write_publish_receipt,
    write_recovery_evidence,
    write_recovery_evidence_atomic,
)


GCOS_LOCK_KEY = 5135035219162842436
KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF
TEST_ADAPTER_PATH = Path(__file__).resolve().parents[2] / "tests" / "credgen" / "fake_adapter.py"
FORBIDDEN_CLI_PREFIXES = (
    "--lock-db", "--lock-key", "--database", "--dsn", "--config",
    "--adapter-path", "--counter-path", "--test-adapter", "--auth-ledger",
)
SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")
TEST_ADAPTER_ENABLED = False


class SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        fail("P0001")
        raise AssertionError("unreachable")


def validate_cli_no_override(argv: list[str]) -> None:
    for item in argv:
        if any(item.startswith(prefix) for prefix in FORBIDDEN_CLI_PREFIXES):
            fail("P0001")


def validate_four_tuple(host: str, port: int, database: str, role: str) -> None:
    if not isinstance(host, str) or not host:
        fail("P0001")
    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
        fail("P0001")
    if database != GCOS_LOCK_DB:
        fail("P0001")
    if not isinstance(role, str) or not role:
        fail("P0001")


def load_adapter():
    return ProductionAdapter()


def connect_direct(adapter, host: str, port: int, role: str, password: str, application_name: str):
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    if not isinstance(password, str) or not password:
        fail("P0001")
    conn = adapter.connect(
        host=host,
        port=port,
        database=GCOS_LOCK_DB,
        user=role,
        password=password,
        application_name=application_name,
    )
    if getattr(conn, "uses_pool", False):
        fail("P0001")
    if getattr(conn, "is_direct", lambda: False)() is not True:
        fail("P0001")
    if conn.current_database() != GCOS_LOCK_DB:
        fail("P0001")
    oid = conn.database_oid()
    if isinstance(oid, bool) or not isinstance(oid, int) or oid <= 0:
        fail("P0001")
    return conn


class WindowsNamedMutex(StateWindowsNamedMutex):
    NAME = "Local\\GCOS_credgen_v1"

    def __init__(self) -> None:
        super().__init__(self.NAME)


class L1Guard:
    def __enter__(self) -> "L1Guard":
        self.mutex = WindowsNamedMutex()
        self.mutex.__enter__()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.mutex.__exit__(exc_type, exc, tb)


class LockSession:
    def __init__(self, conn) -> None:
        self.conn = conn
        self.acquire_count = 0
        self.release_count = 0
        self.held = False
        self.pid = None

    def acquire(self, timeout_seconds: float) -> None:
        if self.acquire_count != 0 or self.held:
            fail("55P03")
        try:
            ok = self.conn.try_advisory_lock(GCOS_LOCK_KEY, timeout_seconds)
        except BaseException as exc:
            fail(safe_error_code(exc))
            raise AssertionError("unreachable")
        if ok is not True:
            fail("55P03")
        self.acquire_count = 1
        self.held = True
        self.pid = self.conn.backend_pid()

    def assert_held(self) -> None:
        if self.acquire_count != 1 or not self.held:
            fail("55P03")
        if self.conn.current_database() != GCOS_LOCK_DB:
            fail("P0001")
        if self.conn.backend_pid() != self.pid:
            fail("55P03")
        rows = self.conn.query_pg_locks(GCOS_LOCK_KEY)
        if not isinstance(rows, list) or len(rows) != 1:
            fail("55P03")
        row = rows[0]
        expected = {
            "locktype": "advisory",
            "objsubid": 1,
            "database": self.conn.database_oid(),
            "pid": self.pid,
            "granted": True,
            "mode": "ExclusiveLock",
            "classid": KEY_HIGH,
            "objid": KEY_LOW,
        }
        for key, value in expected.items():
            if row.get(key) != value:
                fail("55P03")

    def release(self) -> None:
        if self.release_count != 0 or not self.held:
            fail("55P03")
        try:
            ok = self.conn.advisory_unlock(GCOS_LOCK_KEY)
        except BaseException as exc:
            fail(safe_error_code(exc))
            raise AssertionError("unreachable")
        if ok is not True:
            fail("55P03")
        if self.conn.lock_count(GCOS_LOCK_KEY) != 0:
            fail("55P03")
        self.release_count = 1
        self.held = False

    @property
    def released(self) -> bool:
        return self.release_count == 1


def read_baseline_after_lock(session: LockSession, conn) -> tuple[int, str, int]:
    if session.acquire_count != 1 or not session.held:
        fail("55P03")
    session.assert_held()
    baseline = conn.read_baseline()
    if not isinstance(baseline, tuple) or len(baseline) != 3:
        fail("P0001")
    generation, base_op, role_oid = baseline
    if isinstance(generation, bool) or not isinstance(generation, int) or generation < 0:
        fail("P0001")
    validate_op(base_op)
    if isinstance(role_oid, bool) or not isinstance(role_oid, int) or role_oid < 0:
        fail("P0001")
    return generation, base_op, role_oid


def commit_generation(conn, op: str, target_generation: int) -> dict:
    validate_op(op)
    try:
        result = conn.commit_generation(op, target_generation)
    except BaseException as exc:
        return {"status": "UNKNOWN", "code": safe_error_code(exc)}
    if not isinstance(result, dict):
        fail("P0001")
    status = result.get("status")
    if status in ("UNKNOWN", "FAILED"):
        return {"status": status, "code": normalize_pgcode(result.get("code", "P0001"))}
    if status != "COMMITTED":
        fail("P0001")
    if result.get("op_db") != op or result.get("generation") != target_generation:
        fail("P0001")
    return {"status": "COMMITTED", "code": "00000"}


def stage_candidate(tmp_dir: str | Path, op: str, candidate_ref: str) -> Path:
    validate_op(op)
    if not isinstance(candidate_ref, str) or not candidate_ref:
        fail("P0001")
    directory = Path(tmp_dir)
    directory.mkdir(parents=True, exist_ok=True)
    tmp_path = directory / ("gcos_credgen_" + op + ".tmp")
    tmp_path.write_text(candidate_ref, encoding="utf-8")
    return tmp_path


def publish_candidate(tmp_path: str | Path, target_dir: str | Path, op: str) -> Path:
    validate_op(op)
    path = Path(tmp_path)
    if parse_op_from_name(path.name) != op:
        fail("P0001")
    target = Path(target_dir) / ("src5_" + op + ".cred")
    os.replace(path, target)
    return target


def auth_ledger_path(target_dir: str | Path, op: str) -> Path:
    validate_op(op)
    return Path(target_dir) / ("gcos_auth_" + op + ".ledger")


def validate_auth_ledger_path(journal: Journal, target_dir: str | Path, op: str) -> Path:
    expected = auth_ledger_path(target_dir, op)
    if not journal.auth_ledger_path or Path(journal.auth_ledger_path) != expected:
        fail("P0001")
    return expected


def auth_precheck(adapter, host: str, port: int, role: str, candidate_ref: str, l2_conn, ledger: AuthLedger, nonce: str) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    validate_nonce(nonce)
    new_conn = connect_direct(adapter, host, port, role, candidate_ref, "gcos-credgen-precheck")
    if new_conn is l2_conn:
        fail("P0001")
    try:
        result = new_conn.auth_probe()
    except BaseException as exc:
        fail(safe_error_code(exc))
        raise AssertionError("unreachable")
    finally:
        new_conn.close()
    if not isinstance(result, dict) or result.get("auth_ok") is not True:
        fail("28P01")
    ledger.record_precheck_once(nonce)
    return {
        "auth_ok": True,
        "pgcode": normalize_pgcode(result.get("pgcode", "00000")),
        "current_user": result.get("current_user", "") if isinstance(result.get("current_user", ""), str) else "",
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def run_t08(host: str, port: int, role: str, target: Path, ledger_path: str | Path, nonce: str, op: str) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    validate_nonce(nonce)
    validate_op(op)
    t08_path = Path(__file__).with_name("t08_auth_gate.py")
    if not t08_path.is_file():
        fail("08006")
    command = [
        sys.executable, str(t08_path),
        "--host", host,
        "--port", str(port),
        "--role", role,
        "--target", str(target),
        "--op", op,
        "--ledger", str(ledger_path),
        "--nonce", nonce,
    ]
    if TEST_ADAPTER_ENABLED:
        if not TEST_ADAPTER_PATH.is_file():
            fail("08006")
        command.extend(["--test-adapter", str(TEST_ADAPTER_PATH)])
    proc = subprocess.run(command, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        lines = [line for line in proc.stderr.strip().splitlines() if line]
        fail(normalize_pgcode(lines[0] if lines else "P0001"))
    result = json.loads(proc.stdout)
    if not isinstance(result, dict):
        fail("P0001")
    if any(key not in SAFE_OUTPUT_FIELDS for key in result):
        fail("P0001")
    if result.get("auth_ok") is not True:
        fail("28P01")
    return {
        "auth_ok": True,
        "pgcode": normalize_pgcode(result.get("pgcode", "00000")),
        "current_user": result.get("current_user", "") if isinstance(result.get("current_user", ""), str) else "",
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def write_journal(path: str | Path, journal: Journal) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8")


def read_journal(path: str | Path) -> Journal:
    return Journal.from_dict(json.loads(Path(path).read_text(encoding="utf-8")))


def validate_recovery_evidence(
    journal: Journal,
    evidence: RecoveryEvidence,
    target: Path,
    published: bool,
    receipt_exists: bool = False,
    receipt_match: bool | None = None,
    target_match: bool | None = None,
) -> None:
    """恢复入口证据门禁。

    正常态：Evidence 与 Journal 完全同步，沿用原有严格校验。
    合法落后态（A-P4-01）：Journal 已 S0.7/PUBLISHED、Receipt 与 Target 均通过验证，
    但 Evidence 仍停在 PUBLISH_INTENT/published=false（进程在重绑前被杀）。
    该状态只有在 receipt_match/target_match 均为 True 且绑定字段全部一致时
    才被放行进入重建分支；其它任何不一致一律 Fail-Closed。
    """
    if evidence.op != journal.op:
        fail("P0001")
    if evidence.recovery_id != journal.recovery_id:
        fail("P0001")

    # ---- 合法落后态判定（严格限定，不得放宽其它组合）----
    if (
        journal.publish_state == "PUBLISHED"
        and journal.phase == "S0.7"
        and evidence.publish_state == "PUBLISH_INTENT"
        and evidence.published is False
    ):
        # 前置硬证据：receipt 与 target 必须由调用方实际读取并验证通过。
        if not receipt_exists or not published:
            fail("P0001")
        if receipt_match is not True or target_match is not True:
            fail("P0001")
        # 身份与绑定字段必须完全一致。
        if evidence.target_sha256 != journal.target_sha256:
            fail("P0001")
        if evidence.publish_nonce != journal.publish_nonce:
            fail("P0001")
        if evidence.publish_intent_sha256 != journal.publish_intent_sha256:
            fail("P0001")
        if Path(evidence.target) != target:
            fail("P0001")
        # Evidence 的 journal_sha256 必须绑定 intent 前驱 journal，
        # 而不是放宽为跳过校验。
        if evidence.journal_sha256 != journal_binding_digest(rebuild_intent_journal(journal)):
            fail("P0001")
        return

    # ---- 正常态：原有严格校验 ----
    if evidence.journal_sha256 != journal_binding_digest(journal):
        fail("P0001")
    if journal.publish_state == "NONE":
        if journal.phase in ("S0.6", "S0.7"):
            fail("P0001")
        if evidence.published is not published:
            fail("P0001")
        if evidence.published and Path(evidence.target) != target:
            fail("P0001")
        return
    if evidence.publish_state != journal.publish_state:
        fail("P0001")
    if evidence.target_sha256 != journal.target_sha256:
        fail("P0001")
    if evidence.publish_nonce != journal.publish_nonce:
        fail("P0001")
    if evidence.publish_intent_sha256 != journal.publish_intent_sha256:
        fail("P0001")
    if Path(evidence.target) != target:
        fail("P0001")
    if evidence.publish_state == "PUBLISH_INTENT":
        if evidence.published:
            fail("P0001")
    elif evidence.publish_state == "PUBLISH_RECEIPT":
        if evidence.published or not published or not receipt_exists:
            fail("P0001")
    elif evidence.publish_state == "PUBLISHED":
        if not evidence.published or not published or not receipt_exists:
            fail("P0001")
    else:
        fail("P0001")


def rebind_recovery_evidence(
    path: str | Path,
    evidence: RecoveryEvidence,
    journal: Journal,
    published: bool,
    target: Path,
    note: str,
    failed_phase: str | None = None,
    code: object | None = None,
    publish_state: str | None = None,
    target_sha256: str | None = None,
    publish_nonce: str | None = None,
    publish_receipt_path: str | None = None,
    publish_receipt_sha256: str | None = None,
    publish_intent_sha256: str | None = None,
) -> RecoveryEvidence | None:
    evidence_path = Path(path)
    if not evidence_path.exists():
        return None
    updated = make_recovery_evidence(
        evidence.op,
        failed_phase if failed_phase is not None else evidence.failed_phase,
        code if code is not None else evidence.code,
        published,
        str(target),
        journal_binding_digest(journal),
        evidence.recovery_id,
        note,
        publish_state=evidence.publish_state if publish_state is None else publish_state,
        target_sha256=evidence.target_sha256 if target_sha256 is None else target_sha256,
        publish_nonce=evidence.publish_nonce if publish_nonce is None else publish_nonce,
        publish_receipt_path=(
            evidence.publish_receipt_path if publish_receipt_path is None else publish_receipt_path
        ),
        publish_receipt_sha256=(
            evidence.publish_receipt_sha256 if publish_receipt_sha256 is None else publish_receipt_sha256
        ),
        publish_intent_sha256=(
            evidence.publish_intent_sha256 if publish_intent_sha256 is None else publish_intent_sha256
        ),
    )
    write_recovery_evidence_atomic(evidence_path, updated)
    return updated


def evidence_published_for_recovery(journal: Journal, target_exists: bool) -> bool:
    if journal.publish_state in ("PUBLISH_INTENT", "PUBLISH_RECEIPT"):
        return False
    if journal.publish_state == "PUBLISHED":
        return True
    return target_exists


def prepare_publish_intent(
    journal_path: str | Path,
    journal: Journal,
    tmp_path: Path,
    target: Path,
    evidence: RecoveryEvidence | None,
    recovery_path: str | Path,
    note: str,
) -> tuple[Journal, RecoveryEvidence | None]:
    if journal.publish_state == "PUBLISHED":
        fail("P0001")
    if journal.publish_state == "PUBLISH_INTENT":
        validate_publish_intent(journal, journal.op, target, tmp_path)
        return journal, evidence
    if journal.publish_state != "NONE":
        fail("P0001")
    if not tmp_path.is_file():
        fail("08006")
    candidate_sha256 = file_sha256(tmp_path)
    if journal.recovery_id and evidence is not None and evidence.recovery_id != journal.recovery_id:
        fail("P0001")
    recovery_id = journal.recovery_id or (evidence.recovery_id if evidence is not None else uuid.uuid4().hex)
    publish_nonce = uuid.uuid4().hex
    intent = replace(
        journal,
        phase="S0.6",
        publish_state="PUBLISH_INTENT",
        target_path=str(target),
        target_name=target.name,
        target_sha256=candidate_sha256,
        publish_nonce=publish_nonce,
        publish_receipt_path="",
        publish_receipt_sha256="",
        recovery_id=recovery_id,
        publish_intent_sha256="",
    )
    intent = replace(intent, publish_intent_sha256=publish_intent_digest(intent))
    write_journal(journal_path, intent)
    if evidence is None:
        evidence = make_recovery_evidence(
            intent.op, "", "00000", False, str(target),
            journal_binding_digest(intent), recovery_id, note + " publish intent",
            publish_state="PUBLISH_INTENT",
            target_sha256=candidate_sha256,
            publish_nonce=publish_nonce,
            publish_intent_sha256=intent.publish_intent_sha256,
        )
        write_recovery_evidence(recovery_path, evidence)
    else:
        evidence = rebind_recovery_evidence(
            recovery_path, evidence, intent, False, target, note + " publish intent",
            publish_state="PUBLISH_INTENT",
            target_sha256=candidate_sha256,
            publish_nonce=publish_nonce,
            publish_intent_sha256=intent.publish_intent_sha256,
        )
    return intent, evidence


def advance_to_published(
    journal_path: str | Path,
    journal: Journal,
    target: Path,
    evidence: RecoveryEvidence | None,
    recovery_path: str | Path,
    receipt_path: Path,
    receipt,
    note: str,
) -> tuple[Journal, RecoveryEvidence | None]:
    published = replace(
        journal,
        phase="S0.7",
        publish_state="PUBLISHED",
        publish_receipt_path=str(receipt_path),
        publish_receipt_sha256=receipt.content_sha256,
    )
    write_journal(journal_path, published)
    if evidence is not None:
        evidence = rebind_recovery_evidence(
            recovery_path, evidence, published, True, target, note + " published",
            publish_state="PUBLISHED",
            target_sha256=journal.target_sha256,
            publish_nonce=journal.publish_nonce,
            publish_receipt_path=str(receipt_path),
            publish_receipt_sha256=receipt.content_sha256,
            publish_intent_sha256=journal.publish_intent_sha256,
        )
    return published, evidence


def finalize_publish(
    journal_path: str | Path,
    journal: Journal,
    target: Path,
    evidence: RecoveryEvidence | None,
    recovery_path: str | Path,
    receipt_path: Path,
    note: str,
) -> tuple[Journal, RecoveryEvidence | None]:
    if not target.is_file():
        fail("08006")
    if parse_op_from_name(target.name) != journal.op:
        fail("P0001")
    target_sha256 = file_sha256(target)
    if target_sha256 != journal.target_sha256:
        fail("P0001")
    receipt = make_publish_receipt(
        journal.op, target, target_sha256,
        journal.publish_nonce, journal.publish_intent_sha256, journal.recovery_id,
    )
    write_publish_receipt(receipt_path, receipt)
    if read_publish_receipt(receipt_path) != receipt:
        fail("P0001")
    return advance_to_published(
        journal_path, journal, target, evidence, recovery_path, receipt_path, receipt, note
    )


def recover_publish_state(
    journal_path: str | Path,
    journal: Journal,
    tmp_path: Path,
    target: Path,
    evidence: RecoveryEvidence | None,
    recovery_path: str | Path,
    receipt_path: Path,
    note: str,
) -> tuple[Journal, RecoveryEvidence | None, Path]:
    receipt_exists = receipt_path.is_file()
    target_exists = target.is_file()
    if target_exists and journal.publish_state == "NONE" and not receipt_exists:
        fail("P0001")
    if not target_exists:
        if not tmp_path.is_file():
            fail("08006")
        if journal.publish_state == "NONE":
            journal, evidence = prepare_publish_intent(
                journal_path, journal, tmp_path, target, evidence, recovery_path, note
            )
        candidate_sha256 = file_sha256(tmp_path)
        validate_publish_intent(journal, journal.op, target, tmp_path, candidate_sha256)
        target = publish_candidate(tmp_path, target.parent, journal.op)
        if not target.is_file():
            fail("08006")
        journal, evidence = finalize_publish(
            journal_path, journal, target, evidence, recovery_path, receipt_path, note
        )
        return journal, evidence, target
    if evidence is None:
        fail("P0001")
    if journal.publish_state == "NONE":
        fail("P0001")
    if not receipt_exists:
        validate_publish_intent(journal, journal.op, target)
        if file_sha256(target) != journal.target_sha256:
            fail("P0001")
        receipt = make_publish_receipt(
            journal.op, target, journal.target_sha256,
            journal.publish_nonce, journal.publish_intent_sha256, journal.recovery_id,
        )
        write_publish_receipt(receipt_path, receipt)
        if read_publish_receipt(receipt_path) != receipt:
            fail("P0001")
        journal, evidence = advance_to_published(
            journal_path, journal, target, evidence, recovery_path, receipt_path, receipt, note
        )
        return journal, evidence, target
    receipt = read_publish_receipt(receipt_path)
    validate_publish_receipt_binding(receipt, journal, target, evidence)
    if file_sha256(target) != journal.target_sha256:
        fail("P0001")
    if journal.phase != "S0.7":
        journal, evidence = advance_to_published(
            journal_path, journal, target, evidence, recovery_path, receipt_path, receipt, note
        )
        return journal, evidence, target
    if evidence.publish_state != "PUBLISHED":
        evidence = rebind_recovery_evidence(
            recovery_path, evidence, journal, True, target, note + " evidence rebind",
            publish_state="PUBLISHED",
            target_sha256=journal.target_sha256,
            publish_nonce=journal.publish_nonce,
            publish_receipt_path=journal.publish_receipt_path,
            publish_receipt_sha256=journal.publish_receipt_sha256,
            publish_intent_sha256=journal.publish_intent_sha256,
        )
    return journal, evidence, target


def enter_recovery(
    journal_path: str | Path,
    recovery_path: str | Path,
    journal: Journal | None,
    phase: str,
    code: object,
    published: bool,
    target: str,
    note: str = "",
) -> Journal:
    if journal is None:
        fail("P0001")
    candidate = replace(
        journal,
        phase="S6",
        failed_phase=phase,
        commit_status=journal.commit_status,
    )
    digest = journal_binding_digest(candidate)
    evidence_path = Path(recovery_path)
    evidence_published = evidence_published_for_recovery(journal, bool(published))
    if evidence_path.exists():
        existing = read_recovery_evidence(evidence_path)
        if existing.op != journal.op:
            fail("P0001")
        if journal.recovery_id and existing.recovery_id != journal.recovery_id:
            fail("P0001")
        effective_publish_state = (
            journal.publish_state if journal.publish_state != "NONE" else existing.publish_state
        )
        if journal.publish_state == "PUBLISHED":
            effective_target_sha256 = journal.target_sha256
            effective_publish_nonce = journal.publish_nonce
            effective_receipt_path = journal.publish_receipt_path
            effective_receipt_sha256 = journal.publish_receipt_sha256
            effective_intent_sha256 = journal.publish_intent_sha256
        else:
            effective_target_sha256 = existing.target_sha256
            effective_publish_nonce = existing.publish_nonce
            effective_receipt_path = existing.publish_receipt_path
            effective_receipt_sha256 = existing.publish_receipt_sha256
            effective_intent_sha256 = existing.publish_intent_sha256
        updated = make_recovery_evidence(
            existing.op, phase, code, evidence_published,
            str(target) if target else existing.target, digest, existing.recovery_id, note,
            publish_state=effective_publish_state,
            target_sha256=effective_target_sha256,
            publish_nonce=effective_publish_nonce,
            publish_receipt_path=effective_receipt_path,
            publish_receipt_sha256=effective_receipt_sha256,
            publish_intent_sha256=effective_intent_sha256,
        )
        write_recovery_evidence_atomic(evidence_path, updated)
        candidate = replace(candidate, recovery_id=existing.recovery_id)
    else:
        recovery_id = journal.recovery_id or uuid.uuid4().hex
        evidence = make_recovery_evidence(
            journal.op, phase, code, evidence_published, target, digest, recovery_id, note,
            publish_state=journal.publish_state,
            target_sha256=journal.target_sha256,
            publish_nonce=journal.publish_nonce,
            publish_receipt_path=journal.publish_receipt_path,
            publish_receipt_sha256=journal.publish_receipt_sha256,
            publish_intent_sha256=journal.publish_intent_sha256,
        )
        write_recovery_evidence(evidence_path, evidence)
        candidate = replace(candidate, recovery_id=recovery_id)
    write_journal(journal_path, candidate)
    return candidate


def apply_commit_outcome(
    journal: Journal,
    outcome: dict,
    note: str,
    journal_path: str | Path,
    recovery_path: str | Path,
    published: bool,
    target: str,
    evidence: RecoveryEvidence | None = None,
) -> tuple[Journal, bool]:
    status = outcome.get("status")
    code = normalize_pgcode(outcome.get("code", "P0001"))
    target_path = Path(target) if target else Path("")
    if status == "COMMITTED":
        updated = replace(journal, phase="S0.5", commit_status="COMMITTED", failed_phase="")
        write_journal(journal_path, updated)
        if evidence is not None:
            rebind_recovery_evidence(
                recovery_path, evidence, updated, published, target_path,
                note + " committed",
            )
        return updated, False
    if status == "UNKNOWN":
        updated = replace(
            journal,
            phase="S6",
            commit_status="UNKNOWN",
            failed_phase="COMMIT_RESULT_UNKNOWN",
        )
        if evidence is not None:
            rebind_recovery_evidence(
                recovery_path, evidence, updated, published, target_path,
                "commit result unknown",
                failed_phase="COMMIT_RESULT_UNKNOWN",
                code=code,
            )
        updated = enter_recovery(
            journal_path, recovery_path, updated,
            "COMMIT_RESULT_UNKNOWN", code, published, target, note,
        )
        return updated, True
    if status == "FAILED":
        updated = replace(
            journal,
            phase="S6",
            commit_status="FAILED",
            failed_phase="COMMIT_PENDING",
        )
        if evidence is not None:
            rebind_recovery_evidence(
                recovery_path, evidence, updated, published, target_path,
                "commit failed",
                failed_phase="COMMIT_PENDING",
                code=code,
            )
        updated = enter_recovery(
            journal_path, recovery_path, updated,
            "COMMIT_PENDING", code, published, target, note,
        )
        return updated, True
    fail("P0001")
    raise AssertionError("unreachable")


def update_ledger_binding(journal_path: str | Path, journal: Journal, ledger: AuthLedger) -> Journal:
    updated = replace(journal, auth_ledger_sha256=ledger.digest())
    write_journal(journal_path, updated)
    return updated


def cmd_rotate(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if not args.candidate_ref:
        fail("P0001")
    tmp_dir = Path(args.tmp_dir)
    target_dir = Path(args.target_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    target_dir.mkdir(parents=True, exist_ok=True)
    journal_path = Path(args.journal_path)
    op = None
    journal = None
    ledger = None
    tmp_path = None
    target = None
    receipt_path = None
    evidence: RecoveryEvidence | None = None
    published = False
    recovery_attempted = False
    phase = "S0"

    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            phase = "LOCK_ACQUIRED"
            generation, base_op, role_oid = read_baseline_after_lock(session, l2_conn)
            phase = "BASELINE_PINNED"
            op = uuid.uuid4().hex
            target = publish_target_path(target_dir, op)
            receipt_path = publish_receipt_path(target_dir, op)
            precheck_nonce = AuthLedger.new_nonce()
            t08_nonce = AuthLedger.new_nonce()
            ledger_path = auth_ledger_path(target_dir, op)
            ledger = AuthLedger(ledger_path, op)
            tmp_name = "gcos_credgen_" + op + ".tmp"
            journal = build_journal(
                op, generation, base_op, "S0.3", tmp_name, GCOS_LOCK_DB, role_oid,
                auth_ledger_path=str(ledger_path),
                auth_ledger_sha256=ledger.digest(),
                auth_precheck_nonce=precheck_nonce,
                auth_t08_nonce=t08_nonce,
            )
            write_journal(journal_path, journal)
            tmp_path = stage_candidate(tmp_dir, op, args.candidate_ref)
            phase = "COMMIT_PENDING"
            journal = replace(journal, phase="S0.4", commit_status="COMMITTING")
            write_journal(journal_path, journal)
            outcome = commit_generation(l2_conn, op, journal.expected_generation)
            journal, recovery_attempted = apply_commit_outcome(
                journal, outcome,
                "target_generation=" + str(journal.expected_generation),
                journal_path, args.recovery_path, published, "",
            )
            if recovery_attempted:
                fail(outcome.get("code", "P0001"))
            phase = "JOURNAL_COMMITTED"
            precheck = auth_precheck(
                adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, ledger, precheck_nonce
            )
            journal = update_ledger_binding(journal_path, journal, ledger)
            ledger.assert_precheck_once(precheck_nonce)
            session.assert_held()
            phase = "PUBLISH_INTENT"
            journal, evidence = prepare_publish_intent(
                journal_path, journal, tmp_path, target, evidence,
                args.recovery_path, "rotate",
            )
            session.assert_held()
            candidate_sha256 = file_sha256(tmp_path)
            validate_publish_intent(journal, op, target, tmp_path, candidate_sha256)
            phase = "PUBLISH"
            target = publish_candidate(tmp_path, target.parent, op)
            published = True
            session.assert_held()
            phase = "PUBLISH_RECEIPT"
            journal, evidence = finalize_publish(
                journal_path, journal, target, evidence,
                args.recovery_path, receipt_path, "rotate",
            )
            phase = "T08"
            ledger.record_t08_attempt_once(t08_nonce)
            journal = update_ledger_binding(journal_path, journal, ledger)
            t08 = run_t08(args.host, args.port, args.role, target, ledger_path, t08_nonce, op)
            journal = update_ledger_binding(journal_path, journal, ledger)
            ledger.assert_exactly(precheck_nonce, t08_nonce)
            return {"op": op, "generation": generation, "precheck": precheck, "t08": t08, "target": str(target)}
        except BaseException as exc:
            code = safe_error_code(exc)
            published = target.is_file() if target is not None else False
            if journal_path.is_file():
                try:
                    journal = read_journal(journal_path)
                except FencingError:
                    pass
            if journal is not None and not recovery_attempted:
                recovery_attempted = True
                if not published and tmp_path is not None and tmp_path.exists():
                    try:
                        safe_delete_tmp(tmp_path, journal, journal.op_db)
                    except FencingError:
                        pass
                enter_recovery(
                    journal_path, args.recovery_path, journal, phase, code,
                    published, str(target) if target else "",
                )
            raise
        finally:
            if session.held and not session.released:
                session.release()


def cmd_resume(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if not args.op:
        fail("P0001")
    validate_op(args.op)
    tmp_dir = Path(args.tmp_dir)
    target_dir = Path(args.target_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    target_dir.mkdir(parents=True, exist_ok=True)
    journal_path = Path(args.journal_path)
    if not journal_path.is_file():
        fail("P0001")
    journal = read_journal(journal_path)
    if journal.op != args.op:
        fail("P0001")
    tmp_path = tmp_dir / ("gcos_credgen_" + args.op + ".tmp")
    target = target_dir / ("src5_" + args.op + ".cred")
    receipt_path = publish_receipt_path(target_dir, args.op)
    receipt_exists = receipt_path.is_file()
    ledger_path = validate_auth_ledger_path(journal, target_dir, args.op)
    evidence: RecoveryEvidence | None = None
    if Path(args.recovery_path).is_file():
        evidence = read_recovery_evidence(args.recovery_path)
    published = target.exists()
    if published and journal.publish_state == "NONE" and not receipt_exists:
        fail("P0001")
    if journal.publish_state != "NONE" and evidence is None:
        fail("P0001")
    if journal.phase == "S6" and evidence is None:
        fail("P0001")
    if evidence is None and journal.commit_status in ("UNKNOWN", "FAILED"):
        fail("P0001")
    if evidence is not None:
        # 重建前必须先实际读取并验证 Receipt 与 Target 的硬证据。
        # 合法落后态只有在这些证据全部通过时才被允许进入重建分支。
        receipt_match = False
        if receipt_exists:
            try:
                receipt_obj = read_publish_receipt(receipt_path)
                validate_publish_receipt_binding(receipt_obj, journal, target, evidence)
                receipt_match = True
            except FencingError:
                receipt_match = False
        target_match = bool(
            published and target.is_file() and file_sha256(target) == journal.target_sha256
        )
        validate_recovery_evidence(
            journal, evidence, target, published, receipt_exists,
            receipt_match, target_match,
        )
    elif published:
        fail("P0001")
    ledger = AuthLedger.open_existing(ledger_path, args.op)
    ledger.assert_digest(journal.auth_ledger_sha256)
    precheck_nonce = journal.auth_precheck_nonce
    t08_nonce = journal.auth_t08_nonce
    validate_nonce(precheck_nonce)
    validate_nonce(t08_nonce)
    phase = "S6_RESUME_CHECK" if journal.phase == "S6" else "RESUME_CHECK"
    recovery_attempted = False
    precheck_result = None

    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen-resume")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            phase = "LOCK_ACQUIRED"
            session.assert_held()
            db_state = l2_conn.read_db_state()
            if not isinstance(db_state, dict):
                fail("P0001")
            db_op = db_state.get("op_db")
            db_generation = db_state.get("generation")
            db_role_oid = db_state.get("role_oid")
            if db_role_oid != journal.role_oid:
                fail("P0001")
            committed_db = (
                db_op == journal.op
                and db_generation == journal.expected_generation
            )
            uncommitted_db = (
                db_op == journal.base_op
                and db_generation == journal.generation
            )
            if committed_db == uncommitted_db:
                fail("P0001")
            if committed_db:
                if journal.commit_status not in (COMMIT_RECOVERY_STATES + ("COMMITTING",)):
                    fail("P0001")
                five_way_equal(args.op, journal, tmp_path, db_op, db_generation, db_role_oid)
                if journal.commit_status == "COMMITTING":
                    converged = replace(
                        journal, phase="S0.5", commit_status="COMMITTED", failed_phase=""
                    )
                    write_journal(journal_path, converged)
                    if evidence is not None:
                        evidence = rebind_recovery_evidence(
                            args.recovery_path, evidence, converged, published, target,
                            "resume committed convergence",
                        )
                    journal = converged
            else:
                if journal.commit_status == "COMMITTED":
                    fail("P0001")
                if journal.commit_status not in ("NOT_STARTED", "COMMITTING", "FAILED", "UNKNOWN"):
                    fail("P0001")
                four_way_equal(args.op, journal, tmp_path, db_op, db_generation, db_role_oid)
                phase = "COMMIT_PENDING"
                if not (journal.commit_status in COMMIT_RECOVERY_STATES and evidence is not None):
                    journal = replace(journal, phase="S0.4", commit_status="COMMITTING")
                    write_journal(journal_path, journal)
                    if evidence is not None:
                        evidence = rebind_recovery_evidence(
                            args.recovery_path, evidence, journal, published, target,
                            "resume commit pending",
                        )
                outcome = commit_generation(l2_conn, args.op, journal.expected_generation)
                journal, recovery_attempted = apply_commit_outcome(
                    journal, outcome, "resume target_generation=" + str(journal.expected_generation),
                    journal_path, args.recovery_path, published, str(target) if published else "",
                    evidence=evidence,
                )
                if recovery_attempted:
                    fail(outcome.get("code", "P0001"))
                committed_state = l2_conn.read_db_state()
                if not isinstance(committed_state, dict):
                    fail("P0001")
                five_way_equal(
                    args.op, journal, tmp_path,
                    committed_state.get("op_db"),
                    committed_state.get("generation"),
                    committed_state.get("role_oid"),
                )
            ledger.assert_digest(journal.auth_ledger_sha256)
            if ledger.t08_state() == "NO_PRECHECK":
                if published:
                    fail("P0001")
                phase = "RESUME_PRECHECK"
                precheck_result = auth_precheck(
                    adapter, args.host, args.port, args.role, args.candidate_ref,
                    l2_conn, ledger, precheck_nonce,
                )
                journal = update_ledger_binding(journal_path, journal, ledger)
                if evidence is not None:
                    evidence = rebind_recovery_evidence(
                        args.recovery_path, evidence, journal, published, target,
                        "resume precheck",
                    )
            else:
                ledger.assert_precheck_once(precheck_nonce)
                precheck_result = {
                    "auth_ok": True,
                    "pgcode": "00000",
                    "current_user": args.role,
                    "transaction_read_only": True,
                }
            session.assert_held()
            phase = "PUBLISH_RECOVERY"
            journal, evidence, target = recover_publish_state(
                journal_path, journal, tmp_path, target, evidence,
                args.recovery_path, receipt_path, "resume",
            )
            published = target.is_file()
            if not published:
                fail("08006")
            # 最终一致性复核（保持 A-21：Journal/Evidence 只读一次）：
            # 验证 recover_publish_state 返回的、已由 write_journal /
            # write_recovery_evidence_atomic 原子持久化的对象间一致性，
            # 不再次调用 read_journal/read_recovery_evidence。
            if journal.publish_state != "PUBLISHED" or journal.phase != "S0.7":
                fail("P0001")
            if evidence is None:
                fail("P0001")
            if evidence.publish_state != "PUBLISHED" or evidence.published is not True:
                fail("P0001")
            if evidence.op != journal.op:
                fail("P0001")
            if evidence.recovery_id != journal.recovery_id:
                fail("P0001")
            if evidence.journal_sha256 != journal_binding_digest(journal):
                fail("P0001")
            if evidence.target_sha256 != journal.target_sha256:
                fail("P0001")
            if file_sha256(target) != journal.target_sha256:
                fail("P0001")
            session.assert_held()
            phase = "T08"
            t08_state = ledger.t08_state()
            if t08_state in ("NO_PRECHECK", "ATTEMPTED"):
                fail("P0001")
            if precheck_result is None:
                fail("P0001")
            if t08_state == "SUCCEEDED":
                ledger.assert_exactly(precheck_nonce, t08_nonce)
            else:
                ledger.record_t08_attempt_once(t08_nonce)
                journal = update_ledger_binding(journal_path, journal, ledger)
                if evidence is not None:
                    evidence = rebind_recovery_evidence(
                        args.recovery_path, evidence, journal, published, target, "resume t08 attempt"
                    )
                t08 = run_t08(
                    args.host, args.port, args.role, target, ledger_path, t08_nonce, args.op
                )
                journal = update_ledger_binding(journal_path, journal, ledger)
                ledger.assert_exactly(precheck_nonce, t08_nonce)
                if evidence is not None:
                    evidence = rebind_recovery_evidence(
                        args.recovery_path, evidence, journal, published, target, "resume t08 success"
                    )
                return {
                    "op": args.op,
                    "generation": journal.generation,
                    "precheck": precheck_result,
                    "t08": t08,
                    "target": str(target),
                }
            return {
                "op": args.op,
                "generation": journal.generation,
                "precheck": precheck_result,
                "t08": {"auth_ok": True, "pgcode": "00000", "current_user": args.role, "transaction_read_only": True},
                "target": str(target),
            }
        except BaseException as exc:
            code = safe_error_code(exc)
            published = target.is_file() if target is not None else False
            if journal_path.is_file():
                try:
                    journal = read_journal(journal_path)
                except FencingError:
                    pass
            if journal is not None and not recovery_attempted:
                recovery_attempted = True
                enter_recovery(
                    journal_path, args.recovery_path, journal, phase, code,
                    published, str(target) if target else "",
                )
            raise
        finally:
            if session.held and not session.released:
                session.release()


def build_parser() -> argparse.ArgumentParser:
    parser = SafeArgumentParser(prog="credgen")
    sub = parser.add_subparsers(dest="command", required=True, parser_class=SafeArgumentParser)
    common = SafeArgumentParser(add_help=False)
    common.add_argument("--host", required=True)
    common.add_argument("--port", required=True, type=int)
    common.add_argument("--role", required=True)
    common.add_argument("--tmp-dir", required=True)
    common.add_argument("--target-dir", required=True)
    common.add_argument("--journal-path", required=True)
    common.add_argument("--candidate-ref", required=True)
    common.add_argument("--recovery-path", required=True)
    common.add_argument("--timeout", type=float, default=5.0)
    sub.add_parser("rotate", parents=[common])
    resume = sub.add_parser("resume", parents=[common])
    resume.add_argument("--op", required=True)
    return parser


def main(argv: list[str] | None = None, adapter=None) -> int:
    global TEST_ADAPTER_ENABLED
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        validate_cli_no_override(argv)
        args = build_parser().parse_args(argv)
        if adapter is None:
            adapter = load_adapter()
            TEST_ADAPTER_ENABLED = False
        else:
            TEST_ADAPTER_ENABLED = True
        if args.command == "rotate":
            result = cmd_rotate(args, adapter)
        elif args.command == "resume":
            result = cmd_resume(args, adapter)
        else:
            fail("P0001")
        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
        return 0
    except FencingError as exc:
        emit_safe_pgcode(exc.pgcode)
        return 6
    except BaseException as exc:
        emit_safe_pgcode(safe_error_code(exc))
        return 6


if __name__ == "__main__":
    sys.exit(main())
