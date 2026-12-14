#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Offline state model and registry reader for the successor Migration Ledger."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SUCCESSOR_SQL = ROOT / "infrastructure/db/postgres_migration_ledger_control_v2.sql"
LEGACY_SQL = ROOT / "infrastructure/db/postgres_migration_ledger_control.sql"

SHA_RE = re.compile(r"^[0-9a-f]{64}$")
ROW_RE = re.compile(
    r"^\s+\('([^']+)', '([^']+)', '(UP|DOWN)', '([^']+)', '([0-9a-f]{64})', (\d+)\),?$",
    re.MULTILINE,
)


class LedgerError(RuntimeError):
    pass


@dataclass(frozen=True)
class RegistryRow:
    migration_key: str
    migration_id: str
    direction: str
    file_rel: str
    expected_sha256: str
    step_order: int

    def as_dict(self) -> dict[str, object]:
        return {
            "migration_key": self.migration_key,
            "migration_id": self.migration_id,
            "direction": self.direction,
            "file_rel": self.file_rel,
            "expected_sha256": self.expected_sha256,
            "step_order": self.step_order,
        }


@dataclass(frozen=True)
class CurrentRow:
    direction: str
    generation: int
    file_sha256: str


@dataclass
class Attempt:
    attempt_id: int
    migration_id: str
    direction: str
    generation: int
    file_sha256: str
    status: str = "ATTEMPTING"
    transaction_result: str = "UNKNOWN"
    evidence_ref: str | None = None
    resolution_evidence_ref: str | None = None
    evidence_sha256: str | None = None

    def as_dict(self) -> dict[str, object]:
        return {
            "attempt_id": self.attempt_id,
            "migration_id": self.migration_id,
            "direction": self.direction,
            "generation": self.generation,
            "file_sha256": self.file_sha256,
            "attempt_status": self.status,
            "transaction_result": self.transaction_result,
            "evidence_ref": self.evidence_ref,
            "resolution_evidence_ref": self.resolution_evidence_ref,
            "evidence_sha256": self.evidence_sha256,
        }


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Registry:
    def __init__(
        self,
        rows: list[RegistryRow],
        root: Path = ROOT,
        validate_sha: bool = True,
    ):
        self.rows = rows
        self.root = root
        # Callers that perform their own full audit (e.g. the verifier) set this
        # to False so a single SHA mismatch is reported as a real FAIL with a
        # per-file diff instead of aborting registry construction early.
        self.validate_sha = validate_sha
        self.by_key = {row.migration_key: row for row in rows}
        self._validate()

    @classmethod
    def from_successor_sql(
        cls,
        path: Path = SUCCESSOR_SQL,
        root: Path = ROOT,
        validate_sha: bool = True,
    ) -> "Registry":
        text = path.read_text(encoding="utf-8")
        match = re.search(
            r"FROM \(VALUES\s*\n(.*?)\n\s*\) AS v\(",
            text,
            re.DOTALL,
        )
        if not match:
            raise LedgerError("SUCCESSOR_SEED_NOT_FOUND")
        rows: list[RegistryRow] = []
        for line in match.group(1).splitlines():
            row_match = ROW_RE.match(line)
            if row_match:
                key, mid, direction, rel, digest, step = row_match.groups()
                rows.append(RegistryRow(key, mid, direction, rel, digest, int(step)))
        # Row count is no longer pinned to a literal 48. Structural invariants
        # (UP count == DOWN count, contiguous per-direction step_order) are
        # enforced in _validate(), so ledger growth stays verifiable instead of
        # being rejected outright. This does NOT weaken SHA validation.
        up_count = sum(1 for row in rows if row.direction == "UP")
        down_count = sum(1 for row in rows if row.direction == "DOWN")
        if up_count == 0 or up_count != down_count:
            raise LedgerError(
                f"REGISTRY_ROW_COUNT_INVALID: rows={len(rows)} up={up_count} down={down_count}"
            )
        return cls(rows, root, validate_sha=validate_sha)

    def _validate(self) -> None:
        if not self.rows:
            raise LedgerError("REGISTRY_ROWS_EMPTY")
        if len(self.by_key) != len(self.rows):
            raise LedgerError("REGISTRY_KEY_NOT_UNIQUE")
        n = sum(1 for row in self.rows if row.direction == "UP")
        for direction in ("UP", "DOWN"):
            steps = sorted(row.step_order for row in self.rows if row.direction == direction)
            if steps != list(range(1, n + 1)):
                raise LedgerError(f"STEP_ORDER_INVALID: {direction} expected=1..{n} got={steps}")
        up_order = [row.migration_id for row in self.ordered("UP")]
        down_order = [row.migration_id for row in self.ordered("DOWN")]
        if down_order != list(reversed(up_order)):
            raise LedgerError("DOWN_NOT_EXACT_REVERSE_OF_UP")
        for row in self.rows:
            if not SHA_RE.match(row.expected_sha256):
                raise LedgerError(f"SHA_INVALID: {row.migration_key}")
            path = self.root / row.file_rel
            if not path.exists():
                raise LedgerError(f"FILE_MISSING: {row.file_rel}")
            if self.validate_sha and sha256_file(path) != row.expected_sha256:
                raise LedgerError(f"FILE_SHA_MISMATCH: {row.file_rel}")

    def ordered(self, direction: str) -> list[RegistryRow]:
        if direction not in {"UP", "DOWN"}:
            raise LedgerError("DIRECTION_INVALID")
        return sorted(
            (row for row in self.rows if row.direction == direction),
            key=lambda row: row.step_order,
        )

    def get(self, migration_id: str, direction: str) -> RegistryRow:
        key = f"{migration_id}:{direction}"
        row = self.by_key.get(key)
        if row is None:
            raise LedgerError(f"MIGRATION_NOT_REGISTERED: {key}")
        return row


def audit_registry_file_sha(
    registry: Registry,
    root: Path | None = None,
) -> tuple[bool, list[str], int]:
    """Recompute SHA-256 for EVERY registered file and compare to the ledger.

    Deliberately does not short-circuit on the first mismatch: the caller gets
    a complete diff (expected vs actual) for reporting. Returns
    (all_match, mismatch_details, checked_count). A file that cannot be read is
    treated as a mismatch so no row is silently skipped.
    """
    base = registry.root if root is None else root
    mismatches: list[str] = []
    checked = 0
    for row in registry.rows:
        path = base / row.file_rel
        try:
            actual = sha256_file(path)
        except OSError as exc:
            mismatches.append(f"{row.migration_key}: unreadable {row.file_rel} ({exc})")
            continue
        checked += 1
        if actual != row.expected_sha256:
            mismatches.append(
                f"{row.migration_key} file={row.file_rel} "
                f"expected={row.expected_sha256} actual={actual}"
            )
    all_match = not mismatches and checked == len(registry.rows)
    return all_match, mismatches, checked


class LedgerState:
    def __init__(self, registry: Registry):
        self.registry = registry
        self.current: dict[str, CurrentRow] = {}
        self.history: set[tuple[str, str, int, str]] = set()
        self.attempts: dict[int, Attempt] = {}
        self._next_attempt_id = 1

    def _assert_no_global_unknown(self) -> None:
        if any(a.status == "UNKNOWN" for a in self.attempts.values()):
            raise LedgerError("MIGRATION_UNKNOWN_GLOBAL_BLOCK")

    def _target_generation(self, migration_id: str) -> int:
        current = self.current.get(migration_id)
        return 1 if current is None else current.generation + 1

    def _transition_allowed(self, migration_id: str, direction: str, generation: int) -> None:
        current = self.current.get(migration_id)
        if current is None:
            if direction != "UP":
                raise LedgerError(f"MIGRATION_DOWN_PRECONDITION_FAILED: {migration_id}")
            if generation != 1:
                raise LedgerError(f"MIGRATION_GENERATION_INVALID: {migration_id}")
            return
        if current.direction == direction:
            raise LedgerError(f"MIGRATION_SAME_DIRECTION_REPLAY: {migration_id}:{direction}")
        if direction == "DOWN" and current.direction != "UP":
            raise LedgerError(f"MIGRATION_DOWN_PRECONDITION_FAILED: {migration_id}")
        if generation != current.generation + 1:
            raise LedgerError(f"MIGRATION_GENERATION_STALE: {migration_id}")

    def begin(
        self,
        migration_id: str,
        direction: str,
        file_sha256: str,
        evidence_ref: str | None = None,
    ) -> int:
        self._assert_no_global_unknown()
        row = self.registry.get(migration_id, direction)
        if file_sha256 != row.expected_sha256:
            raise LedgerError(f"MIGRATION_SHA_MISMATCH: {row.migration_key}")
        generation = self._target_generation(migration_id)
        self._transition_allowed(migration_id, direction, generation)
        if any(
            a.migration_id == migration_id
            and a.direction == direction
            and a.generation == generation
            and a.status == "ATTEMPTING"
            for a in self.attempts.values()
        ):
            raise LedgerError(f"MIGRATION_ATTEMPT_ALREADY_OPEN: {row.migration_key}")
        attempt_id = self._next_attempt_id
        self._next_attempt_id += 1
        self.attempts[attempt_id] = Attempt(
            attempt_id=attempt_id,
            migration_id=migration_id,
            direction=direction,
            generation=generation,
            file_sha256=file_sha256,
            evidence_ref=evidence_ref,
        )
        return attempt_id

    def assert_allowed(self, attempt_id: int, file_sha256: str) -> None:
        self._assert_no_global_unknown()
        attempt = self.attempts.get(attempt_id)
        if attempt is None or attempt.status != "ATTEMPTING":
            raise LedgerError(f"MIGRATION_ATTEMPT_NOT_OPEN: {attempt_id}")
        if attempt.file_sha256 != file_sha256:
            raise LedgerError(f"MIGRATION_ATTEMPT_SHA_MISMATCH: {attempt_id}")
        row = self.registry.get(attempt.migration_id, attempt.direction)
        if file_sha256 != row.expected_sha256:
            raise LedgerError(f"MIGRATION_SHA_MISMATCH: {row.migration_key}")
        self._transition_allowed(attempt.migration_id, attempt.direction, attempt.generation)

    def mark_applied(self, attempt_id: int, file_sha256: str, evidence_ref: str | None = None) -> None:
        self.assert_allowed(attempt_id, file_sha256)
        attempt = self.attempts[attempt_id]
        key = (attempt.migration_id, attempt.direction, attempt.generation, file_sha256)
        if key in self.history:
            raise LedgerError(f"MIGRATION_HISTORY_DUPLICATE: {key}")
        self.history.add(key)
        self.current[attempt.migration_id] = CurrentRow(
            direction=attempt.direction,
            generation=attempt.generation,
            file_sha256=file_sha256,
        )
        if evidence_ref:
            attempt.evidence_ref = evidence_ref

    def finish(
        self,
        attempt_id: int,
        outcome: str,
        sqlstate: str | None = None,
        error_message: str | None = None,
        evidence_ref: str | None = None,
    ) -> None:
        if outcome not in {"SUCCEEDED", "FAILED", "UNKNOWN"}:
            raise LedgerError("MIGRATION_OUTCOME_INVALID")
        attempt = self.attempts.get(attempt_id)
        if attempt is None or attempt.status != "ATTEMPTING":
            raise LedgerError(f"MIGRATION_ATTEMPT_NOT_OPEN: {attempt_id}")
        applied = (
            attempt.migration_id,
            attempt.direction,
            attempt.generation,
            attempt.file_sha256,
        ) in self.history
        if outcome == "SUCCEEDED" and not applied:
            raise LedgerError("MIGRATION_OUTCOME_INCONSISTENT: success without APPLIED row")
        if outcome == "FAILED" and applied:
            raise LedgerError("MIGRATION_OUTCOME_INCONSISTENT: failure with APPLIED row")
        attempt.status = outcome
        attempt.transaction_result = {
            "SUCCEEDED": "COMMITTED",
            "FAILED": "ROLLED_BACK",
            "UNKNOWN": "UNKNOWN",
        }[outcome]
        if evidence_ref:
            attempt.evidence_ref = evidence_ref

    def resolve(
        self,
        attempt_id: int,
        resolved_status: str,
        resolution_evidence: str,
        evidence_sha256: str,
    ) -> None:
        if resolved_status not in {"SUCCEEDED", "FAILED"}:
            raise LedgerError("MIGRATION_RESOLUTION_INVALID")
        if not resolution_evidence or len(resolution_evidence.strip()) < 8:
            raise LedgerError("MIGRATION_RESOLUTION_EVIDENCE_REQUIRED")
        if not SHA_RE.match(evidence_sha256 or ""):
            raise LedgerError("MIGRATION_RESOLUTION_EVIDENCE_SHA_INVALID")
        attempt = self.attempts.get(attempt_id)
        if attempt is None or attempt.status != "UNKNOWN":
            raise LedgerError(f"MIGRATION_ATTEMPT_NOT_UNKNOWN: {attempt_id}")
        applied = (
            attempt.migration_id,
            attempt.direction,
            attempt.generation,
            attempt.file_sha256,
        ) in self.history
        if resolved_status == "SUCCEEDED" and not applied:
            raise LedgerError("MIGRATION_RESOLUTION_INCONSISTENT")
        if resolved_status == "FAILED" and applied:
            raise LedgerError("MIGRATION_RESOLUTION_INCONSISTENT")
        attempt.status = resolved_status
        attempt.transaction_result = "COMMITTED" if resolved_status == "SUCCEEDED" else "ROLLED_BACK"
        attempt.resolution_evidence_ref = resolution_evidence
        attempt.evidence_sha256 = evidence_sha256

    def import_legacy_applied(self, rows: list[dict[str, str]], evidence_ref: str) -> int:
        if not evidence_ref or len(evidence_ref.strip()) < 8:
            raise LedgerError("MIGRATION_LEGACY_IMPORT_EVIDENCE_REQUIRED")
        imported = 0
        for row in rows:
            if row["direction"] != "UP":
                raise LedgerError("MIGRATION_LEGACY_DOWN_STATE_UNEXPECTED")
            mid = row["migration_id"]
            if mid in self.current:
                raise LedgerError(f"MIGRATION_LEGACY_STATE_CONFLICT: {mid}")
            expected = self.registry.get(mid, "UP").expected_sha256
            if row["file_sha256"] != expected:
                raise LedgerError(f"MIGRATION_LEGACY_SHA_CONFLICT: {mid}")
            self.current[mid] = CurrentRow("UP", 1, expected)
            self.history.add((mid, "UP", 1, expected))
            imported += 1
        return imported

    def snapshot(self) -> dict[str, object]:
        return {
            "current": {
                mid: {
                    "direction": row.direction,
                    "generation": row.generation,
                    "file_sha256": row.file_sha256,
                }
                for mid, row in sorted(self.current.items())
            },
            "history_count": len(self.history),
            "attempts": [a.as_dict() for a in self.attempts.values()],
        }


def apply_direction(
    state: LedgerState,
    direction: str,
    evidence_prefix: str,
    only: list[str] | None = None,
) -> list[str]:
    applied: list[str] = []
    for row in state.registry.ordered(direction):
        if only is not None and row.migration_id not in only:
            continue
        evidence = f"{evidence_prefix}:{row.migration_id}:{direction}"
        attempt_id = state.begin(row.migration_id, direction, row.expected_sha256, evidence)
        state.assert_allowed(attempt_id, row.expected_sha256)
        state.mark_applied(attempt_id, row.expected_sha256, evidence)
        state.finish(attempt_id, "SUCCEEDED", evidence_ref=evidence)
        applied.append(row.migration_key)
    return applied
