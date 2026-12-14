"""credgen 状态机与恢复门禁（离线实现）。

本模块只实现 D-22 人工恢复、五项一致性、临时文件归属与秘密安全错误输出。
不包含任何数据库连接、密码生成或凭证发布行为。
"""

from __future__ import annotations

import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path


OP_RE = re.compile(r"[0-9a-f]{32}")
PHASES = ("S0", "S0.5", "S1", "S2", "S3", "S4", "S5", "S6")
SAFE_FALLBACK_PGCODE = "P0001"


class FencingError(Exception):
    """只携带 SQLSTATE 的安全异常。

    禁止在消息中放入对象表示、堆栈、DSN、口令或 verifier。
    """

    def __init__(self, pgcode: str | None = None) -> None:
        self.pgcode = pgcode or SAFE_FALLBACK_PGCODE
        super().__init__(self.pgcode)

    def safe_output(self) -> str:
        return self.pgcode


def fail(pgcode: str | None = None) -> None:
    raise FencingError(pgcode)


def safe_error_code(exc: BaseException) -> str:
    code = getattr(exc, "pgcode", None)
    if isinstance(code, str) and code:
        return code
    return SAFE_FALLBACK_PGCODE


def emit_safe_pgcode(code: str, stream=None) -> None:
    target = stream if stream is not None else sys.stderr
    if not isinstance(code, str) or not code:
        code = SAFE_FALLBACK_PGCODE
    target.write(code + "\n")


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
            )
        except (KeyError, TypeError, ValueError):
            fail(SAFE_FALLBACK_PGCODE)
            raise AssertionError("unreachable")


def validate_op(op: str) -> None:
    if not isinstance(op, str) or OP_RE.fullmatch(op) is None:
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
    """D-22 / C-6-2 五项全等。

    1) --op == journal.op
    2) journal.op == .tmp 文件名中的 op
    3) --op == DB op_db
    4) DB generation == journal.expected_generation == journal.generation + 1
    5) DB role OID == 原操作记录 role_oid
    """

    validate_op(requested_op)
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
    """只删除归属可证且属于当前 op 的 .tmp；其余一律 S6。"""

    path = Path(tmp_path)
    tmp_op = parse_op_from_name(path.name)
    if tmp_op != journal.op or tmp_op != db_op:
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
) -> Journal:
    validate_op(op)
    validate_op(base_op)
    if phase not in PHASES:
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
    )
