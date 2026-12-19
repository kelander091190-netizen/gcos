"""credgen 状态机、恢复门禁与安全原语。

本模块只实现本地状态与安全约束；不包含数据库连接、口令生成或实际认证。
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import os
import re
import sys
import uuid
from dataclasses import asdict, dataclass, replace
from pathlib import Path


GCOS_LOCK_DB = "gcos_mvp05_s2_test"
OP_RE = re.compile(r"[0-9a-f]{32}")
SQLSTATE_RE = re.compile(r"^[0-9A-Z]{5}$")
NONCE_RE = re.compile(r"^[0-9a-f]{32}$")
HASH_RE = re.compile(r"^[0-9a-f]{64}$")
PHASES = (
    "S0", "S0.3", "S0.4", "S0.5", "S0.6", "S0.7",
    "S1", "S2", "S3", "S4", "S5", "S6",
)
COMMIT_STATUSES = ("NOT_STARTED", "COMMITTING", "COMMITTED", "FAILED", "UNKNOWN")
COMMIT_RECOVERY_STATES = ("COMMITTED", "FAILED", "UNKNOWN")
PUBLISH_STATES = ("NONE", "PUBLISH_INTENT", "PUBLISH_RECEIPT", "PUBLISHED")
SAFE_FALLBACK_PGCODE = "P0001"


def normalize_pgcode(code: object) -> str:
    if isinstance(code, str) and SQLSTATE_RE.fullmatch(code):
        return code
    return SAFE_FALLBACK_PGCODE


class FencingError(Exception):
    """只携带白名单 SQLSTATE 的安全异常。"""

    def __init__(self, pgcode: object = None) -> None:
        self.pgcode = normalize_pgcode(pgcode)
        super().__init__(self.pgcode)

    def safe_output(self) -> str:
        return self.pgcode


def fail(pgcode: object = None) -> None:
    raise FencingError(pgcode)


def safe_error_code(exc: BaseException) -> str:
    return normalize_pgcode(getattr(exc, "pgcode", None))


def emit_safe_pgcode(code: object, stream=None) -> None:
    target = stream if stream is not None else sys.stderr
    target.write(normalize_pgcode(code) + "\n")


def json_dumps(value: dict) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def json_loads(value: str) -> dict:
    result = json.loads(value)
    if not isinstance(result, dict):
        fail(SAFE_FALLBACK_PGCODE)
    return result


def canonical_digest(value: dict) -> str:
    return hashlib.sha256(json_dumps(value).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class Journal:
    op: str
    generation: int
    base_op: str
    phase: str
    tmp_name: str
    op_db: str
    role_oid: int
    expected_generation: int
    commit_status: str = "NOT_STARTED"
    failed_phase: str = ""
    auth_ledger_path: str = ""
    auth_ledger_sha256: str = ""
    auth_precheck_nonce: str = ""
    auth_t08_nonce: str = ""
    recovery_id: str = ""
    target_path: str = ""
    target_name: str = ""
    target_sha256: str = ""
    publish_nonce: str = ""
    publish_state: str = "NONE"
    publish_receipt_path: str = ""
    publish_receipt_sha256: str = ""
    publish_intent_sha256: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Journal":
        try:
            commit_status = data.get("commit_status", "NOT_STARTED")
            if commit_status not in COMMIT_STATUSES:
                fail(SAFE_FALLBACK_PGCODE)
            phase = data["phase"]
            if phase not in PHASES:
                fail(SAFE_FALLBACK_PGCODE)
            obj = cls(
                op=data["op"],
                generation=int(data["generation"]),
                base_op=data["base_op"],
                phase=phase,
                tmp_name=data["tmp_name"],
                op_db=data["op_db"],
                role_oid=int(data["role_oid"]),
                expected_generation=int(data["expected_generation"]),
                commit_status=commit_status,
                failed_phase=data.get("failed_phase", ""),
                auth_ledger_path=data.get("auth_ledger_path", ""),
                auth_ledger_sha256=data.get("auth_ledger_sha256", ""),
                auth_precheck_nonce=data.get("auth_precheck_nonce", ""),
                auth_t08_nonce=data.get("auth_t08_nonce", ""),
                recovery_id=data.get("recovery_id", ""),
                target_path=data.get("target_path", ""),
                target_name=data.get("target_name", ""),
                target_sha256=data.get("target_sha256", ""),
                publish_nonce=data.get("publish_nonce", ""),
                publish_state=data.get("publish_state", "NONE"),
                publish_receipt_path=data.get("publish_receipt_path", ""),
                publish_receipt_sha256=data.get("publish_receipt_sha256", ""),
                publish_intent_sha256=data.get("publish_intent_sha256", ""),
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")
        validate_op(obj.op)
        validate_op(obj.base_op)
        if obj.op_db != GCOS_LOCK_DB:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_state not in PUBLISH_STATES:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.target_name:
            if parse_op_from_name(obj.target_name) != obj.op:
                fail(SAFE_FALLBACK_PGCODE)
        if obj.target_path and Path(obj.target_path).name != obj.target_name:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.target_sha256 and HASH_RE.fullmatch(obj.target_sha256) is None:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_nonce:
            validate_nonce(obj.publish_nonce)
        for field in ("publish_receipt_sha256", "publish_intent_sha256"):
            value = getattr(obj, field)
            if value and HASH_RE.fullmatch(value) is None:
                fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_state != "NONE":
            if not obj.target_path or not obj.target_name or not obj.target_sha256 or not obj.publish_nonce:
                fail(SAFE_FALLBACK_PGCODE)
            validate_nonce(obj.recovery_id)
        return obj


@dataclass(frozen=True)
class RecoveryEvidence:
    op: str
    failed_phase: str
    code: str
    published: bool
    target: str
    note: str = ""
    journal_sha256: str = ""
    recovery_id: str = ""
    content_sha256: str = ""
    publish_state: str = "NONE"
    target_sha256: str = ""
    publish_nonce: str = ""
    publish_receipt_path: str = ""
    publish_receipt_sha256: str = ""
    publish_intent_sha256: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "RecoveryEvidence":
        try:
            obj = cls(
                op=data["op"],
                failed_phase=data["failed_phase"],
                code=normalize_pgcode(data["code"]),
                published=bool(data["published"]),
                target=data.get("target", ""),
                note=data.get("note", ""),
                journal_sha256=data["journal_sha256"],
                recovery_id=data["recovery_id"],
                content_sha256=data["content_sha256"],
                publish_state=data.get("publish_state", "NONE"),
                target_sha256=data.get("target_sha256", ""),
                publish_nonce=data.get("publish_nonce", ""),
                publish_receipt_path=data.get("publish_receipt_path", ""),
                publish_receipt_sha256=data.get("publish_receipt_sha256", ""),
                publish_intent_sha256=data.get("publish_intent_sha256", ""),
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")
        validate_op(obj.op)
        if HASH_RE.fullmatch(obj.journal_sha256) is None:
            fail(SAFE_FALLBACK_PGCODE)
        if HASH_RE.fullmatch(obj.content_sha256) is None:
            fail(SAFE_FALLBACK_PGCODE)
        if NONCE_RE.fullmatch(obj.recovery_id) is None:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_state not in PUBLISH_STATES:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.target_sha256 and HASH_RE.fullmatch(obj.target_sha256) is None:
            fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_nonce:
            validate_nonce(obj.publish_nonce)
        for field in ("publish_receipt_sha256", "publish_intent_sha256"):
            value = getattr(obj, field)
            if value and HASH_RE.fullmatch(value) is None:
                fail(SAFE_FALLBACK_PGCODE)
        if obj.publish_state != "NONE":
            if not obj.target_sha256 or not obj.publish_nonce:
                fail(SAFE_FALLBACK_PGCODE)
            if Path(obj.target).name and parse_op_from_name(Path(obj.target).name) != obj.op:
                fail(SAFE_FALLBACK_PGCODE)
            if obj.publish_state == "PUBLISHED" and not obj.published:
                # 合法待重建态（A-P4-02）：Journal 已持久化 S0.7/PUBLISHED，
                # Evidence 尚未重绑定完成时，published=false 是合法硬崩溃现场。
                # 必须携带完整 PIR 绑定字段；缺任一字段仍 Fail-Closed。
                # 数据自校验（content_sha256）与身份绑定校验在下方照常执行。
                if not obj.publish_intent_sha256 or not obj.publish_receipt_sha256:
                    fail(SAFE_FALLBACK_PGCODE)
            if obj.publish_state in ("PUBLISH_INTENT", "PUBLISH_RECEIPT") and obj.published:
                fail(SAFE_FALLBACK_PGCODE)
        if evidence_binding_digest(obj) != obj.content_sha256:
            fail(SAFE_FALLBACK_PGCODE)
        return obj


@dataclass(frozen=True)
class PublishReceipt:
    op: str
    target: str
    target_sha256: str
    publish_nonce: str
    journal_sha256: str
    recovery_id: str
    content_sha256: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "PublishReceipt":
        try:
            obj = cls(
                op=data["op"],
                target=data["target"],
                target_sha256=data["target_sha256"],
                publish_nonce=data["publish_nonce"],
                journal_sha256=data["journal_sha256"],
                recovery_id=data["recovery_id"],
                content_sha256=data["content_sha256"],
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")
        validate_op(obj.op)
        if parse_op_from_name(Path(obj.target).name) != obj.op:
            fail(SAFE_FALLBACK_PGCODE)
        for field in ("target_sha256", "journal_sha256", "content_sha256"):
            if HASH_RE.fullmatch(getattr(obj, field)) is None:
                fail(SAFE_FALLBACK_PGCODE)
        validate_nonce(obj.publish_nonce)
        validate_nonce(obj.recovery_id)
        if receipt_binding_digest(obj) != obj.content_sha256:
            fail(SAFE_FALLBACK_PGCODE)
        return obj


def receipt_binding_digest(receipt: PublishReceipt) -> str:
    data = receipt.to_dict()
    data.pop("content_sha256", None)
    return canonical_digest(data)


def make_publish_receipt(
    op: str,
    target: str | Path,
    target_sha256: str,
    publish_nonce: str,
    journal_sha256: str,
    recovery_id: str,
) -> PublishReceipt:
    receipt = PublishReceipt(
        op=op,
        target=str(target),
        target_sha256=target_sha256,
        publish_nonce=publish_nonce,
        journal_sha256=journal_sha256,
        recovery_id=recovery_id,
    )
    return PublishReceipt(
        **dict(receipt.to_dict(), content_sha256=receipt_binding_digest(receipt))
    )


def publish_receipt_path(target_dir: str | Path, op: str) -> Path:
    validate_op(op)
    return Path(target_dir) / ("gcos_publish_" + op + ".receipt")


def publish_target_path(target_dir: str | Path, op: str) -> Path:
    validate_op(op)
    return Path(target_dir) / ("src5_" + op + ".cred")


def file_sha256(path: str | Path) -> str:
    source = Path(path)
    if not source.is_file():
        fail(SAFE_FALLBACK_PGCODE)
    digest = hashlib.sha256()
    with source.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_publish_receipt(path: str | Path, receipt: PublishReceipt) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(target.name + ".tmp")
    if temp.exists():
        fail(SAFE_FALLBACK_PGCODE)
    with temp.open("x", encoding="utf-8") as handle:
        handle.write(json_dumps(receipt.to_dict()) + "\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp, target)


def read_publish_receipt(path: str | Path) -> PublishReceipt:
    source = Path(path)
    if not source.is_file():
        fail(SAFE_FALLBACK_PGCODE)
    return PublishReceipt.from_dict(json_loads(source.read_text(encoding="utf-8")))


def validate_publish_intent(
    journal: Journal,
    op: str,
    target: str | Path,
    tmp_path: str | Path | None = None,
    candidate_sha256: str | None = None,
) -> None:
    validate_op(op)
    if journal.op != op or journal.publish_state != "PUBLISH_INTENT":
        fail(SAFE_FALLBACK_PGCODE)
    target_path = Path(target)
    if Path(journal.target_path) != target_path or journal.target_name != target_path.name:
        fail(SAFE_FALLBACK_PGCODE)
    if parse_op_from_name(target_path.name) != op:
        fail(SAFE_FALLBACK_PGCODE)
    if HASH_RE.fullmatch(journal.target_sha256) is None:
        fail(SAFE_FALLBACK_PGCODE)
    validate_nonce(journal.publish_nonce)
    validate_nonce(journal.recovery_id)
    if tmp_path is not None:
        if Path(tmp_path).name != journal.tmp_name:
            fail(SAFE_FALLBACK_PGCODE)
        if parse_op_from_name(Path(tmp_path).name) != op:
            fail(SAFE_FALLBACK_PGCODE)
    if candidate_sha256 is not None and candidate_sha256 != journal.target_sha256:
        fail(SAFE_FALLBACK_PGCODE)


def validate_publish_receipt_binding(
    receipt: PublishReceipt,
    journal: Journal,
    target: str | Path,
    evidence: RecoveryEvidence,
) -> None:
    if receipt.op != journal.op or receipt.op != evidence.op:
        fail(SAFE_FALLBACK_PGCODE)
    if Path(receipt.target) != Path(target) or Path(evidence.target) != Path(target):
        fail(SAFE_FALLBACK_PGCODE)
    if not (
        receipt.target_sha256 == journal.target_sha256 == evidence.target_sha256
    ):
        fail(SAFE_FALLBACK_PGCODE)
    if not (
        receipt.publish_nonce == journal.publish_nonce == evidence.publish_nonce
    ):
        fail(SAFE_FALLBACK_PGCODE)
    if not (
        receipt.recovery_id == journal.recovery_id == evidence.recovery_id
    ):
        fail(SAFE_FALLBACK_PGCODE)
    if receipt.journal_sha256 != journal.publish_intent_sha256:
        fail(SAFE_FALLBACK_PGCODE)
    if receipt.journal_sha256 != evidence.publish_intent_sha256:
        fail(SAFE_FALLBACK_PGCODE)
    if journal.publish_receipt_sha256 and receipt.content_sha256 != journal.publish_receipt_sha256:
        fail(SAFE_FALLBACK_PGCODE)
    if evidence.publish_receipt_sha256 and receipt.content_sha256 != evidence.publish_receipt_sha256:
        fail(SAFE_FALLBACK_PGCODE)


def journal_binding_digest(journal: Journal) -> str:
    data = journal.to_dict()
    data.pop("recovery_id", None)
    return canonical_digest(data)


def publish_intent_digest(journal: Journal) -> str:
    data = journal.to_dict()
    for field in ("publish_intent_sha256", "publish_receipt_path", "publish_receipt_sha256"):
        data.pop(field, None)
    return canonical_digest(data)


def rebuild_intent_journal(journal: Journal) -> Journal:
    """从 PUBLISHED Journal 确定性重建其 PUBLISH_INTENT 前驱（A-P4-01）。

    只允许 phase=S0.7、publish_state=PUBLISHED 的 Journal 参与重建；
    任何其它状态或缺少 intent 绑定字段时 Fail-Closed。
    重建结果用于验证落后 Evidence 的 journal_sha256，而不是放宽校验。
    """
    if journal.publish_state != "PUBLISHED" or journal.phase != "S0.7":
        fail(SAFE_FALLBACK_PGCODE)
    if not journal.publish_intent_sha256 or not journal.target_sha256:
        fail(SAFE_FALLBACK_PGCODE)
    if HASH_RE.fullmatch(journal.publish_intent_sha256) is None:
        fail(SAFE_FALLBACK_PGCODE)
    if HASH_RE.fullmatch(journal.publish_receipt_sha256 or "") is None:
        fail(SAFE_FALLBACK_PGCODE)
    return replace(
        journal,
        phase="S0.6",
        publish_state="PUBLISH_INTENT",
        publish_receipt_path="",
        publish_receipt_sha256="",
    )


def evidence_binding_digest(evidence: RecoveryEvidence) -> str:
    data = evidence.to_dict()
    data.pop("content_sha256", None)
    return canonical_digest(data)


def make_recovery_evidence(
    op: str,
    failed_phase: str,
    code: object,
    published: bool,
    target: str,
    journal_digest: str,
    recovery_id: str,
    note: str = "",
    publish_state: str = "NONE",
    target_sha256: str = "",
    publish_nonce: str = "",
    publish_receipt_path: str = "",
    publish_receipt_sha256: str = "",
    publish_intent_sha256: str = "",
) -> RecoveryEvidence:
    evidence = RecoveryEvidence(
        op=op,
        failed_phase=failed_phase,
        code=normalize_pgcode(code),
        published=bool(published),
        target=target,
        note=note,
        journal_sha256=journal_digest,
        recovery_id=recovery_id,
        publish_state=publish_state,
        target_sha256=target_sha256,
        publish_nonce=publish_nonce,
        publish_receipt_path=publish_receipt_path,
        publish_receipt_sha256=publish_receipt_sha256,
        publish_intent_sha256=publish_intent_sha256,
    )
    return RecoveryEvidence(
        **dict(evidence.to_dict(), content_sha256=evidence_binding_digest(evidence))
    )


def write_recovery_evidence(path: str | Path, evidence: RecoveryEvidence) -> None:
    target = Path(path)
    if target.exists():
        fail(SAFE_FALLBACK_PGCODE)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("x", encoding="utf-8") as handle:
        handle.write(json_dumps(evidence.to_dict()) + "\n")
        handle.flush()


def write_recovery_evidence_atomic(path: str | Path, evidence: RecoveryEvidence) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(target.name + ".rebind")
    if temp.exists():
        fail(SAFE_FALLBACK_PGCODE)
    with temp.open("x", encoding="utf-8") as handle:
        handle.write(json_dumps(evidence.to_dict()) + "\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp, target)


def read_recovery_evidence(path: str | Path) -> RecoveryEvidence:
    if not Path(path).is_file():
        fail(SAFE_FALLBACK_PGCODE)
    return RecoveryEvidence.from_dict(json_loads(Path(path).read_text(encoding="utf-8")))


def validate_op(op: object) -> None:
    if not isinstance(op, str) or OP_RE.fullmatch(op) is None:
        fail(SAFE_FALLBACK_PGCODE)


def validate_nonce(nonce: object) -> None:
    if not isinstance(nonce, str) or NONCE_RE.fullmatch(nonce) is None:
        fail(SAFE_FALLBACK_PGCODE)


def parse_op_from_name(name: str) -> str:
    if not isinstance(name, str):
        fail(SAFE_FALLBACK_PGCODE)
    match = OP_RE.search(name)
    if match is None:
        fail(SAFE_FALLBACK_PGCODE)
    return match.group(0)


def check_phase_transition(current: str, target: str) -> str:
    if current not in PHASES or target not in PHASES:
        fail(SAFE_FALLBACK_PGCODE)
    if current == "S6":
        fail(SAFE_FALLBACK_PGCODE)
    return target


def assert_no_auto_resume(journal_exists: bool, requested_op: str | None) -> None:
    if journal_exists and not requested_op:
        fail(SAFE_FALLBACK_PGCODE)


def five_way_equal(
    requested_op: str,
    journal: Journal,
    tmp_path: str | Path,
    db_op: str,
    db_generation: int,
    db_role_oid: int,
) -> bool:
    validate_op(requested_op)
    if journal.op_db != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    if requested_op != journal.op:
        fail(SAFE_FALLBACK_PGCODE)
    tmp_name = Path(tmp_path).name
    if tmp_name != journal.tmp_name:
        fail(SAFE_FALLBACK_PGCODE)
    if parse_op_from_name(tmp_name) != journal.op:
        fail(SAFE_FALLBACK_PGCODE)
    if db_op != journal.op:
        fail(SAFE_FALLBACK_PGCODE)
    if db_generation != journal.expected_generation:
        fail(SAFE_FALLBACK_PGCODE)
    if db_generation != journal.generation + 1:
        fail(SAFE_FALLBACK_PGCODE)
    if db_role_oid != journal.role_oid:
        fail(SAFE_FALLBACK_PGCODE)
    return True


def four_way_equal(
    requested_op: str,
    journal: Journal,
    tmp_path: str | Path,
    db_op: str,
    db_generation: int,
    db_role_oid: int,
) -> bool:
    """校验尚未提交时的 base_op/J/role_oid，不要求数据库已达目标状态。"""
    validate_op(requested_op)
    if journal.op_db != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    if requested_op != journal.op:
        fail(SAFE_FALLBACK_PGCODE)
    tmp_name = Path(tmp_path).name
    if tmp_name != journal.tmp_name:
        fail(SAFE_FALLBACK_PGCODE)
    if parse_op_from_name(tmp_name) != journal.op:
        fail(SAFE_FALLBACK_PGCODE)
    if db_op != journal.base_op:
        fail(SAFE_FALLBACK_PGCODE)
    if db_generation != journal.generation:
        fail(SAFE_FALLBACK_PGCODE)
    if db_role_oid != journal.role_oid:
        fail(SAFE_FALLBACK_PGCODE)
    return True


def safe_delete_tmp(tmp_path: str | Path, journal: Journal, db_op: str) -> None:
    path = Path(tmp_path)
    tmp_op = parse_op_from_name(path.name)
    if tmp_op != journal.op or tmp_op != db_op or journal.op_db != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    if path.exists():
        path.unlink()


def build_journal(
    op: str,
    generation: int,
    base_op: str,
    phase: str,
    tmp_name: str,
    op_db: str,
    role_oid: int,
    commit_status: str = "NOT_STARTED",
    auth_ledger_path: str = "",
    auth_ledger_sha256: str = "",
    auth_precheck_nonce: str = "",
    auth_t08_nonce: str = "",
    *,
    recovery_id: str = "",
    target_path: str = "",
    target_name: str = "",
    target_sha256: str = "",
    publish_nonce: str = "",
    publish_state: str = "NONE",
    publish_receipt_path: str = "",
    publish_receipt_sha256: str = "",
    publish_intent_sha256: str = "",
) -> Journal:
    validate_op(op)
    validate_op(base_op)
    if phase not in PHASES:
        fail(SAFE_FALLBACK_PGCODE)
    if op_db != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    if commit_status not in COMMIT_STATUSES:
        fail(SAFE_FALLBACK_PGCODE)
    if parse_op_from_name(tmp_name) != op:
        fail(SAFE_FALLBACK_PGCODE)
    if auth_ledger_path:
        Path(auth_ledger_path)
    if auth_ledger_sha256 and HASH_RE.fullmatch(auth_ledger_sha256) is None:
        fail(SAFE_FALLBACK_PGCODE)
    if auth_precheck_nonce:
        validate_nonce(auth_precheck_nonce)
    if auth_t08_nonce:
        validate_nonce(auth_t08_nonce)
    if publish_state not in PUBLISH_STATES:
        fail(SAFE_FALLBACK_PGCODE)
    if target_name and parse_op_from_name(target_name) != op:
        fail(SAFE_FALLBACK_PGCODE)
    if target_path and Path(target_path).name != target_name:
        fail(SAFE_FALLBACK_PGCODE)
    if target_sha256 and HASH_RE.fullmatch(target_sha256) is None:
        fail(SAFE_FALLBACK_PGCODE)
    if publish_nonce:
        validate_nonce(publish_nonce)
    if recovery_id:
        validate_nonce(recovery_id)
    for value in (publish_receipt_sha256, publish_intent_sha256):
        if value and HASH_RE.fullmatch(value) is None:
            fail(SAFE_FALLBACK_PGCODE)
    return Journal(
        op=op,
        generation=generation,
        base_op=base_op,
        phase=phase,
        tmp_name=tmp_name,
        op_db=op_db,
        role_oid=role_oid,
        expected_generation=generation + 1,
        commit_status=commit_status,
        auth_ledger_path=auth_ledger_path,
        auth_ledger_sha256=auth_ledger_sha256,
        auth_precheck_nonce=auth_precheck_nonce,
        auth_t08_nonce=auth_t08_nonce,
        recovery_id=recovery_id,
        target_path=target_path,
        target_name=target_name,
        target_sha256=target_sha256,
        publish_nonce=publish_nonce,
        publish_state=publish_state,
        publish_receipt_path=publish_receipt_path,
        publish_receipt_sha256=publish_receipt_sha256,
        publish_intent_sha256=publish_intent_sha256,
    )


class WindowsNamedMutex:
    """可重入的 Windows 命名互斥体；等待有界，取不到立即失败。"""

    def __init__(self, name: str) -> None:
        if not isinstance(name, str) or not name:
            fail(SAFE_FALLBACK_PGCODE)
        self.name = name
        self.handle = None
        self.acquired = False

    def __enter__(self) -> "WindowsNamedMutex":
        if os_name() != "nt":
            fail(SAFE_FALLBACK_PGCODE)
        kernel32 = ctypes.windll.kernel32
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
        kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel32.ReleaseMutex.argtypes = [ctypes.c_void_p]
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        self.handle = kernel32.CreateMutexW(None, False, self.name)
        if not self.handle:
            fail(SAFE_FALLBACK_PGCODE)
        wait = kernel32.WaitForSingleObject(self.handle, 0)
        if wait not in (0, 0x80):
            kernel32.CloseHandle(self.handle)
            self.handle = None
            fail("55P03")
        self.acquired = True
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if self.acquired and self.handle:
            ctypes.windll.kernel32.ReleaseMutex(self.handle)
            ctypes.windll.kernel32.CloseHandle(self.handle)
            self.handle = None
            self.acquired = False


def os_name() -> str:
    import os
    return os.name


class AuthLedger:
    """认证账本：按 op 绑定，全生命周期 precheck 与 T-08 各恰好一次。"""

    KINDS = ("precheck", "t08_attempt", "t08_success")

    def __init__(self, path: str | Path, op: str) -> None:
        validate_op(op)
        self.path = Path(path)
        self.op = op
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._mutex():
            if self.path.exists():
                fail(SAFE_FALLBACK_PGCODE)
            self.path.write_text("", encoding="utf-8")

    @classmethod
    def open_existing(cls, path: str | Path, op: str) -> "AuthLedger":
        validate_op(op)
        obj = cls.__new__(cls)
        obj.path = Path(path)
        obj.op = op
        if not obj.path.is_file():
            fail(SAFE_FALLBACK_PGCODE)
        obj._lines_unlocked()
        return obj

    def _mutex(self) -> WindowsNamedMutex:
        return WindowsNamedMutex("Local\\GCOS_credgen_auth_" + self.op)

    def _lines_unlocked(self) -> list[tuple[str, str, str]]:
        text = self.path.read_text(encoding="utf-8")
        result = []
        for line in text.splitlines():
            if not line:
                continue
            parts = line.split(" ")
            if len(parts) != 3:
                fail(SAFE_FALLBACK_PGCODE)
            kind, op, nonce = parts
            if kind not in self.KINDS:
                fail(SAFE_FALLBACK_PGCODE)
            if op != self.op:
                fail(SAFE_FALLBACK_PGCODE)
            validate_nonce(nonce)
            result.append((kind, op, nonce))
        return result

    def _read(self) -> list[tuple[str, str, str]]:
        with self._mutex():
            return self._lines_unlocked()

    def _append_unlocked(self, kind: str, nonce: str) -> None:
        if kind not in self.KINDS:
            fail(SAFE_FALLBACK_PGCODE)
        validate_nonce(nonce)
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(kind + " " + self.op + " " + nonce + "\n")
            handle.flush()

    def digest(self) -> str:
        with self._mutex():
            return hashlib.sha256(self.path.read_bytes()).hexdigest()

    def assert_digest(self, expected: str) -> None:
        if HASH_RE.fullmatch(expected) is None or self.digest() != expected:
            fail(SAFE_FALLBACK_PGCODE)

    def record_precheck_once(self, nonce: str) -> None:
        validate_nonce(nonce)
        with self._mutex():
            if self._lines_unlocked():
                fail(SAFE_FALLBACK_PGCODE)
            self._append_unlocked("precheck", nonce)

    def pending_precheck_nonce(self) -> str:
        lines = self._read()
        if len(lines) != 1 or lines[0][0] != "precheck":
            fail(SAFE_FALLBACK_PGCODE)
        return lines[0][2]

    def require_precheck(self) -> str:
        lines = self._read()
        if not lines or lines[0][0] != "precheck":
            fail(SAFE_FALLBACK_PGCODE)
        return lines[0][2]

    def assert_precheck_once(self, precheck_nonce: str) -> bool:
        validate_nonce(precheck_nonce)
        lines = self._read()
        if lines != [("precheck", self.op, precheck_nonce)]:
            fail(SAFE_FALLBACK_PGCODE)
        return True

    def record_t08_attempt_once(self, nonce: str) -> str:
        validate_nonce(nonce)
        with self._mutex():
            lines = self._lines_unlocked()
            if lines != [("precheck", self.op, self.pending_precheck_nonce())]:
                fail(SAFE_FALLBACK_PGCODE)
            self._append_unlocked("t08_attempt", nonce)

    def record_t08_success_once(self, nonce: str) -> None:
        validate_nonce(nonce)
        with self._mutex():
            lines = self._lines_unlocked()
            if len(lines) != 2:
                fail(SAFE_FALLBACK_PGCODE)
            precheck_nonce = lines[0][2]
            expected = [
                ("precheck", self.op, precheck_nonce),
                ("t08_attempt", self.op, nonce),
            ]
            if lines != expected:
                fail(SAFE_FALLBACK_PGCODE)
            self._append_unlocked("t08_success", nonce)

    def assert_exactly(self, precheck_nonce: str, t08_nonce: str) -> bool:
        validate_nonce(precheck_nonce)
        validate_nonce(t08_nonce)
        lines = self._read()
        expected = [
            ("precheck", self.op, precheck_nonce),
            ("t08_attempt", self.op, t08_nonce),
            ("t08_success", self.op, t08_nonce),
        ]
        if lines != expected:
            fail(SAFE_FALLBACK_PGCODE)
        return True

    def t08_state(self) -> str:
        lines = self._read()
        kinds = [line[0] for line in lines]
        if not kinds:
            return "NO_PRECHECK"
        if kinds == ["precheck"]:
            return "NOT_ATTEMPTED"
        if kinds == ["precheck", "t08_attempt"]:
            return "ATTEMPTED"
        if kinds == ["precheck", "t08_attempt", "t08_success"]:
            return "SUCCEEDED"
        fail(SAFE_FALLBACK_PGCODE)
        raise AssertionError("unreachable")

    @staticmethod
    def new_nonce() -> str:
        return uuid.uuid4().hex
