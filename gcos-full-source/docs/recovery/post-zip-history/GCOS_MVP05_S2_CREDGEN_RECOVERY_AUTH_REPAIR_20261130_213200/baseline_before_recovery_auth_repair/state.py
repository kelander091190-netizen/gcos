"""credgen 状态机、恢复门禁与安全原语。

本模块只实现本地状态与安全约束；不包含数据库连接、口令生成或实际认证。
"""

from __future__ import annotations

import re
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path


GCOS_LOCK_DB = "gcos_mvp05_s2_test"
OP_RE = re.compile(r"[0-9a-f]{32}")
SQLSTATE_RE = re.compile(r"^[0-9A-Z]{5}$")
NONCE_RE = re.compile(r"^[0-9a-f]{32}$")
PHASES = ("S0", "S0.3", "S0.5", "S1", "S2", "S3", "S4", "S5", "S6")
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

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Journal":
        try:
            return cls(
                op=data["op"],
                generation=int(data["generation"]),
                base_op=data["base_op"],
                phase=data["phase"],
                tmp_name=data["tmp_name"],
                op_db=data["op_db"],
                role_oid=int(data["role_oid"]),
                expected_generation=int(data["expected_generation"]),
                commit_status=data.get("commit_status", "NOT_STARTED"),
                failed_phase=data.get("failed_phase", ""),
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")


@dataclass(frozen=True)
class RecoveryEvidence:
    op: str
    failed_phase: str
    code: str
    published: bool
    target: str
    note: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "RecoveryEvidence":
        try:
            return cls(
                op=data["op"],
                failed_phase=data["failed_phase"],
                code=normalize_pgcode(data["code"]),
                published=bool(data["published"]),
                target=data.get("target", ""),
                note=data.get("note", ""),
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")


def write_recovery_evidence(path: str | Path, evidence: RecoveryEvidence) -> None:
    target = Path(path)
    with target.open("x", encoding="utf-8") as handle:
        handle.write(json_dumps(evidence.to_dict()) + "\n")


def read_recovery_evidence(path: str | Path) -> RecoveryEvidence:
    return RecoveryEvidence.from_dict(json_loads(Path(path).read_text(encoding="utf-8")))


def json_dumps(value: dict) -> str:
    import json
    return json.dumps(value, sort_keys=True)


def json_loads(value: str) -> dict:
    import json
    result = json.loads(value)
    if not isinstance(result, dict):
        fail(SAFE_FALLBACK_PGCODE)
    return result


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
) -> Journal:
    validate_op(op)
    validate_op(base_op)
    if phase not in PHASES:
        fail(SAFE_FALLBACK_PGCODE)
    if op_db != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    if commit_status not in ("NOT_STARTED", "COMMITTED", "UNKNOWN"):
        fail(SAFE_FALLBACK_PGCODE)
    if parse_op_from_name(tmp_name) != op:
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
    )


class AuthLedger:
    """强制认证账本：发布前必须恰好 precheck 一次、t08 一次且顺序正确。"""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        if self.path.exists():
            fail(SAFE_FALLBACK_PGCODE)
        self.path.write_text("", encoding="utf-8")

    @classmethod
    def open_existing(cls, path: str | Path) -> "AuthLedger":
        obj = cls.__new__(cls)
        obj.path = Path(path)
        if not obj.path.is_file():
            fail(SAFE_FALLBACK_PGCODE)
        return obj

    def record(self, kind: str, nonce: str) -> None:
        if kind not in ("precheck", "t08"):
            fail(SAFE_FALLBACK_PGCODE)
        validate_nonce(nonce)
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(kind + " " + nonce + "\n")

    def _lines(self) -> list[str]:
        return [line.strip() for line in self.path.read_text(encoding="utf-8").splitlines() if line.strip()]

    def assert_precheck_once(self, precheck_nonce: str) -> bool:
        validate_nonce(precheck_nonce)
        if self._lines() != ["precheck " + precheck_nonce]:
            fail(SAFE_FALLBACK_PGCODE)
        return True

    def pending_precheck_nonce(self) -> str:
        lines = self._lines()
        if len(lines) != 1:
            fail(SAFE_FALLBACK_PGCODE)
        parts = lines[0].split(" ")
        if len(parts) != 2 or parts[0] != "precheck":
            fail(SAFE_FALLBACK_PGCODE)
        validate_nonce(parts[1])
        return parts[1]

    def record_t08_once(self, nonce: str) -> str:
        precheck_nonce = self.pending_precheck_nonce()
        self.record("t08", nonce)
        self.assert_exactly(precheck_nonce, nonce)
        return precheck_nonce

    def assert_exactly(self, precheck_nonce: str, t08_nonce: str) -> bool:
        validate_nonce(precheck_nonce)
        validate_nonce(t08_nonce)
        expected = ["precheck " + precheck_nonce, "t08 " + t08_nonce]
        if self._lines() != expected:
            fail(SAFE_FALLBACK_PGCODE)
        return True
